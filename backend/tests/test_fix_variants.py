"""First eligible home-exposure attribution for home-variant splits."""

import json
import os
import subprocess
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.core.database import Base
from src.models.measurement_event import MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut
from src.models.practice_activity import PracticeActivity
from src.models.session import NotationSession, Session as SessionModel
from src.models.user import User
from src.services.growth_report import _Owner, _splits
from src.services.local_dates import resolve_time_zone, to_local_date
from src.services.retention_report import build_retention_report

AS_OF = date(2026, 12, 28)
COHORT_FROM = date(2026, 12, 21)
COHORT_TO = date(2026, 12, 28)
BACKEND = Path(__file__).resolve().parents[1]


@compiles(JSONB, "sqlite")
def _jsonb_as_json(_type, _compiler, **_kwargs):
    return "JSON"


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    models = (
        User, SessionModel, NotationSession, PracticeActivity,
        MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut,
    )
    Base.metadata.create_all(engine, tables=[model.__table__ for model in models])
    session = sessionmaker(bind=engine)()
    yield session
    session.close()
    engine.dispose()


def add_user(db, **overrides):
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com", **overrides)
    db.add(user)
    db.commit()
    return user


def add_event(db, learner_key, event, *, user_id=None, source="guest"):
    occurred = datetime.fromisoformat(event["occurred_at"].replace("Z", "+00:00"))
    zone = resolve_time_zone(event.get("time_zone", "UTC"))
    row = MeasurementEvent(
        event_id=event["event_id"],
        version=1,
        kind=event["kind"],
        learner_key=learner_key,
        user_id=user_id,
        occurred_at=occurred,
        time_zone=zone.key,
        is_time_zone_fallback=bool(event.get("is_time_zone_fallback", False)),
        local_date=to_local_date(occurred, zone),
        source_category=source,
        activity_id=event.get("activity_id"),
        drill_type=event.get("drill_type"),
        outcome=event.get("outcome"),
        entry_source=event.get("entry_source"),
        attempt_id=event.get("attempt_id"),
        variant=event.get("variant"),
    )
    db.add(row)
    db.commit()
    return row


def growth(db, **overrides):
    payload = build_retention_report(
        db,
        as_of=overrides.get("as_of", AS_OF),
        cohort_from=overrides.get("cohort_from", COHORT_FROM),
        cohort_to=overrides.get("cohort_to", COHORT_TO),
    )
    return payload["growth"]


def seed(db, learner_key, events, *, reverse=False, source="guest", user_id=None):
    rows = list(reversed(events)) if reverse else list(events)
    for event in rows:
        add_event(db, learner_key, event, user_id=user_id, source=source)


def visit(prefix, occurred="2026-12-21T12:00:00Z", **overrides):
    return {
        "event_id": f"{prefix}_visit",
        "kind": "visit",
        "occurred_at": occurred,
        "time_zone": "UTC",
        "entry_source": overrides.pop("entry_source", "home"),
        **overrides,
    }


def exposure(prefix, variant, occurred="2026-12-21T12:00:10Z", **overrides):
    return {
        "event_id": overrides.pop("event_id", f"{prefix}_expose"),
        "kind": "home_exposure",
        "occurred_at": occurred,
        "time_zone": "UTC",
        "variant": variant,
        "entry_source": "home",
        **overrides,
    }


def attempt_flow(prefix, attempt_id, start, answer=None, grade=None, **overrides):
    zone = overrides.get("time_zone", "UTC")
    drill = overrides.get("drill_type", "EDGE_NOTATION_DRILL")
    outcome = overrides.get("outcome", "graded")
    rows = [
        {
            "event_id": f"{prefix}_start",
            "kind": "drill_start",
            "occurred_at": start,
            "time_zone": zone,
            "drill_type": drill,
            "attempt_id": attempt_id,
            "entry_source": overrides.get("entry_source", "home"),
        }
    ]
    if answer:
        rows.append({
            "event_id": f"{prefix}_answer",
            "kind": "first_answer",
            "occurred_at": answer,
            "time_zone": zone,
            "drill_type": drill,
            "attempt_id": attempt_id,
        })
    if grade:
        rows.append({
            "event_id": f"{prefix}_grade",
            "kind": "graded_practice",
            "occurred_at": grade,
            "time_zone": zone,
            "drill_type": drill,
            "outcome": outcome,
            "activity_id": f"{prefix}_act",
            "attempt_id": attempt_id,
        })
    return rows


def arm(report, name):
    split = report["splits"]["home_variant"]
    assert name in split, split
    return split[name]


def helper_owner(variant, hours):
    person = _Owner("guest")
    kinds = ("visit", "home_exposure", "drill_start", "first_answer", "graded_practice")
    for kind, hour in zip(kinds, hours):
        ts = datetime(2026, 12, 20, hour, tzinfo=timezone.utc)
        person.events.append(
            SimpleNamespace(
                kind=kind,
                occurred_at=ts,
                local_date=ts.date(),
                entry_source="home",
                variant=variant if kind == "home_exposure" else None,
                attempt_id=None if kind in ("visit", "home_exposure") else "attempt",
                drill_type="EDGE_NOTATION_DRILL",
                outcome="graded" if kind == "graded_practice" else None,
                event_id=f"{kind}_{hour}",
            )
        )
    return person


def test_helper_splits_count_unique_arm_steps_for_regression_people():
    people = [
        helper_owner("control", [1, 2, 3]),
        helper_owner("treatment", [1, 2, 3, 4, 5]),
        helper_owner("control", [1, 2]),
    ]
    split = _splits(people, people)["home_variant"]
    for name, expected in [("control", [2, 2, 1, 0]), ("treatment", [1, 1, 1, 1])]:
        actual = [split[name][key] for key in ("exposure", "visit", "start", "completion")]
        assert actual == expected, (name, actual, expected)
    assert split["control"]["first_answer"] == 0
    assert split["treatment"]["first_answer"] == 1


def test_both_arms_zero_conversions_and_global_counts_stay_intact(db):
    seed(db, "ctrlconv01", [
        visit("ctrlconv01"),
        exposure("ctrlconv01", "control"),
        *attempt_flow("ctrlconv01", "att_cc0001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z"),
    ])
    seed(db, "treatzero1", [
        visit("treatzero1"),
        exposure("treatzero1", "treatment"),
        *attempt_flow("treatzero1", "att_tz0001", "2026-12-21T12:05:00Z"),
    ])
    seed(db, "catalog001", [
        visit("catalog001", entry_source="catalog"),
        *attempt_flow("catalog001", "att_cat001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z", entry_source="catalog"),
    ])
    report = growth(db)
    control = arm(report, "control")
    treatment = arm(report, "treatment")
    assert control["exposure"] == 1
    assert control["visit"] == 1
    assert control["start"] == 1
    assert control["first_answer"] == 1
    assert control["completion"] == 1
    assert treatment["exposure"] == 1
    assert treatment["visit"] == 1
    assert treatment["start"] == 1
    assert treatment["first_answer"] == 0
    assert treatment["completion"] == 0
    assert treatment["completion_within_24h"]["numerator"] == 0
    assert treatment["completion_within_24h"]["denominator"] == 1
    assert treatment["completion_within_24h"]["share"] == 0.0
    assert report["funnel"]["steps"]["visit"]["learners"] == 3
    assert report["funnel"]["steps"]["completion"]["learners"] == 2
    assert "catalog" not in report["splits"]["home_variant"]


def test_duplicate_exposure_and_crossover_attribute_once(db):
    seed(db, "dupcross01", [
        visit("dupcross01"),
        exposure("dupcross01", "control"),
        exposure("dupcross01", "control", occurred="2026-12-21T12:00:20Z", event_id="dupcross01_expose2"),
        exposure("dupcross01", "treatment", occurred="2026-12-21T13:00:00Z", event_id="dupcross01_expose3"),
        *attempt_flow("dupcross01", "att_dc0001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z"),
    ], reverse=True)
    report = growth(db)
    assert arm(report, "control")["exposure"] == 1
    assert arm(report, "control")["completion"] == 1
    assert "treatment" not in report["splits"]["home_variant"]
    assert report["funnel"]["steps"]["visit"]["learners"] == 1


def test_exposure_after_earlier_completion_does_not_credit_that_attempt(db):
    seed(db, "lateexpose", [
        visit("lateexpose"),
        *attempt_flow("lateexpose", "att_le0001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z"),
        exposure("lateexpose", "treatment", occurred="2026-12-21T12:30:00Z"),
    ])
    report = growth(db)
    treatment = arm(report, "treatment")
    assert treatment["exposure"] == 1
    assert treatment["visit"] == 1
    assert treatment["start"] == 0
    assert treatment["first_answer"] == 0
    assert treatment["completion"] == 0
    assert treatment["completion_within_24h"]["numerator"] == 0
    assert report["funnel"]["steps"]["completion"]["learners"] == 1


def test_invalid_event_order_ignores_previsit_exposure_and_preexposure_start(db):
    seed(db, "badorder01", [
        exposure("badorder01", "treatment", occurred="2026-12-21T11:00:00Z"),
        visit("badorder01", "2026-12-21T12:00:00Z"),
        *attempt_flow("badorder01", "att_bo0001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z"),
        exposure("badorder01", "control", occurred="2026-12-21T12:20:00Z", event_id="badorder01_later"),
    ])
    report = growth(db)
    assert "treatment" not in report["splits"]["home_variant"]
    control = arm(report, "control")
    assert control["exposure"] == 1
    assert control["visit"] == 1
    assert control["start"] == 0
    assert control["completion"] == 0
    assert report["funnel"]["steps"]["start"]["learners"] == 1


def test_no_exposure_and_catalog_only_visitors_are_not_inferred(db):
    seed(db, "noexpose01", [visit("noexpose01"), *attempt_flow("noexpose01", "att_ne0001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z")])
    seed(db, "catalog002", [visit("catalog002", entry_source="catalog")])
    report = growth(db)
    assert report["splits"]["home_variant"] == {}
    assert report["funnel"]["steps"]["visit"]["learners"] == 2
    assert report["funnel"]["steps"]["completion"]["learners"] == 1


def test_pending_windows_and_null_rate_when_empty(db):
    seed(db, "pending001", [
        visit("pending001", "2026-12-28T12:00:00Z"),
        exposure("pending001", "control", occurred="2026-12-28T12:00:10Z"),
        *attempt_flow("pending001", "att_pd0001", "2026-12-28T12:05:00Z", "2026-12-28T12:08:00Z", "2026-12-28T12:10:00Z"),
    ])
    report = growth(db)
    metric = arm(report, "control")["completion_within_24h"]
    assert metric["numerator"] == 0
    assert metric["denominator"] == 0
    assert metric["pending"] == 1
    assert metric["share"] is None
    empty = growth(db, cohort_from=date(2026, 1, 1), cohort_to=date(2026, 1, 2))
    assert empty["splits"]["home_variant"] == {}
    assert empty["funnel"]["steps"]["visit"]["learners"] == 0


def test_visit_before_exposure_still_counts_for_the_arm(db):
    seed(db, "earlyvisit", [
        visit("earlyvisit", entry_source="catalog"),
        exposure("earlyvisit", "control", occurred="2026-12-21T12:40:00Z"),
        *attempt_flow("earlyvisit", "att_ev0001", "2026-12-21T12:45:00Z", "2026-12-21T12:48:00Z", "2026-12-21T12:50:00Z"),
    ])
    report = growth(db)
    control = arm(report, "control")
    assert control["visit"] == 1
    assert control["exposure"] == 1
    assert control["start"] == 1
    assert control["completion"] == 1
    assert report["splits"]["entry"]["catalog"]["visit"] == 1


def test_repeat_owner_and_changed_owner_do_not_double_attribute(db):
    first = add_user(db)
    second = add_user(db)
    first_key = f"acct_{first.id.hex[:24]}"
    second_key = f"acct_{second.id.hex[:24]}"
    seed(db, first_key, [
        visit("ownerone01"),
        exposure("ownerone01", "treatment"),
        *attempt_flow("ownerone01", "att_ow0001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z"),
        visit("ownerone01", occurred="2026-12-22T12:00:00Z", event_id="ownerone01_visit2"),
        exposure("ownerone01", "control", occurred="2026-12-22T12:00:10Z", event_id="ownerone01_revisit"),
    ], source="account", user_id=first.id)
    seed(db, second_key, [
        visit("ownertwo01"),
        exposure("ownertwo01", "control"),
    ], source="account", user_id=second.id)
    report = growth(db)
    assert arm(report, "treatment")["exposure"] == 1
    assert arm(report, "treatment")["completion"] == 1
    assert arm(report, "control")["exposure"] == 1
    assert report["funnel"]["steps"]["visit"]["learners"] == 2


def test_guest_bind_keeps_first_exposure_and_unbound_guest_stays_separate(db):
    user = add_user(db)
    add_event(db, "guestbind01", visit("guestbind01"))
    add_event(db, "guestbind01", exposure("guestbind01", "treatment"))
    for event in attempt_flow("guestbind01", "att_gb0001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z"):
        add_event(db, "guestbind01", event)
    add_event(db, "gueststay01", visit("gueststay01"))
    add_event(db, "gueststay01", exposure("gueststay01", "control"))
    unbound = growth(db)
    assert arm(unbound, "treatment")["exposure"] == 1
    assert arm(unbound, "control")["exposure"] == 1
    db.add(MeasurementGuestBinding(guest_key="guestbind01", user_id=user.id))
    db.query(MeasurementEvent).filter(MeasurementEvent.learner_key == "guestbind01").update({"user_id": user.id})
    db.commit()
    bound = growth(db)
    assert arm(bound, "treatment")["exposure"] == 1
    assert arm(bound, "treatment")["completion"] == 1
    assert arm(bound, "control")["exposure"] == 1
    assert bound["funnel"]["steps"]["visit"]["learners"] == 2


def test_opted_out_guest_is_excluded_from_variant_splits(db):
    seed(db, "optedvar01", [
        visit("optedvar01"),
        exposure("optedvar01", "treatment"),
        *attempt_flow("optedvar01", "att_op0001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z"),
    ])
    db.add(MeasurementOptOut(learner_key="optedvar01"))
    db.commit()
    report = growth(db)
    assert report["splits"]["home_variant"] == {}
    assert report["funnel"]["steps"]["visit"]["learners"] == 0
    assert report["coverage"]["opted_out"] >= 1


def test_mature_24h_uses_exposure_not_visit_and_excludes_late_completion(db):
    seed(db, "lategrade1", [
        visit("lategrade1", "2026-12-21T12:00:00Z"),
        exposure("lategrade1", "control", occurred="2026-12-21T20:00:00Z"),
        *attempt_flow(
            "lategrade1",
            "att_lg0001",
            "2026-12-22T20:00:01Z",
            "2026-12-22T20:05:00Z",
            "2026-12-22T20:10:00Z",
        ),
    ])
    report = growth(db)
    metric = arm(report, "control")["completion_within_24h"]
    assert metric["numerator"] == 0
    assert metric["denominator"] == 1
    assert metric["pending"] == 0
    assert arm(report, "control")["completion"] == 1


def test_cli_prints_hand_calculated_variant_splits(tmp_path):
    url = f"sqlite:///{tmp_path / 'variants.db'}"
    engine = create_engine(url)
    models = (
        User, SessionModel, NotationSession, PracticeActivity,
        MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut,
    )
    Base.metadata.create_all(engine, tables=[model.__table__ for model in models])
    session = sessionmaker(bind=engine)()
    seed(session, "cli_ctrl01", [
        visit("cli_ctrl01"),
        exposure("cli_ctrl01", "control"),
        *attempt_flow("cli_ctrl01", "att_clic01", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z"),
    ])
    seed(session, "cli_ctrl02", [
        visit("cli_ctrl02"),
        exposure("cli_ctrl02", "control"),
    ])
    seed(session, "cli_treat1", [
        visit("cli_treat1"),
        exposure("cli_treat1", "treatment"),
        *attempt_flow("cli_treat1", "att_clit01", "2026-12-21T12:05:00Z"),
    ])
    seed(session, "cli_none01", [
        visit("cli_none01", entry_source="catalog"),
        *attempt_flow("cli_none01", "att_clin01", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z", entry_source="catalog"),
    ])
    session.close()
    result = subprocess.run(
        [
            sys.executable, "-m", "scripts.retention_report",
            "--as-of", "2026-12-28",
            "--cohort-from", "2026-12-21",
            "--cohort-to", "2026-12-28",
        ],
        cwd=BACKEND,
        capture_output=True,
        text=True,
        check=False,
        env={**os.environ, "DATABASE_URL": url, "FIREBASE_PROJECT_ID": "test"},
    )
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)
    growth_payload = payload["growth"]
    control = growth_payload["splits"]["home_variant"]["control"]
    treatment = growth_payload["splits"]["home_variant"]["treatment"]
    assert [control[key] for key in ("exposure", "visit", "start", "first_answer", "completion")] == [2, 2, 1, 1, 1]
    assert [treatment[key] for key in ("exposure", "visit", "start", "first_answer", "completion")] == [1, 1, 1, 0, 0]
    assert control["completion_within_24h"] == {
        "numerator": 1, "denominator": 2, "share": 0.5, "pending": 0,
    }
    assert treatment["completion_within_24h"] == {
        "numerator": 0, "denominator": 1, "share": 0.0, "pending": 0,
    }
    assert growth_payload["funnel"]["steps"]["visit"]["learners"] == 4
    assert growth_payload["funnel"]["steps"]["completion"]["learners"] == 2
    dumped = json.dumps(payload)
    assert "@example.com" not in dumped
    assert "cli_ctrl01" not in dumped
    engine.dispose()
