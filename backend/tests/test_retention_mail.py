"""Opt-in mail sequence: scoped consent, claims, dry-run and a fake provider."""

import asyncio
import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.api.routes import leads as leads_routes
from src.api.routes import mail as mail_routes
from src.api.routes import users
from src.core.auth import get_current_user
from src.core.config import settings
from src.core.database import Base, get_db
from src.models.lead import Lead
from src.models.mail_delivery import MailDelivery
from src.models.mail_subscription import MailSubscription
from src.models.practice_activity import PracticeActivity
from src.models.user import User
from src.repositories.lead_repository import create_lead, unsubscribe_lead
from src.schemas.lead import LeadCreate
from src.services.mail_sequence import (
    FrozenClock,
    claim_delivery,
    deliver_claimed,
    plan_due_messages,
    process_address,
    reconcile_uncertain,
)
from src.services.mailer import FakeMailer, sequence_enabled

PREFS = "/users/me/mail-preferences"
UNSUB = "/mail/unsubscribe"


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(
        engine,
        tables=[
            User.__table__,
            Lead.__table__,
            MailSubscription.__table__,
            MailDelivery.__table__,
            PracticeActivity.__table__,
        ],
    )
    session = sessionmaker(bind=engine)()
    yield session
    session.close()
    engine.dispose()


@pytest.fixture
def app(db):
    application = FastAPI()
    application.include_router(users.router)
    application.include_router(leads_routes.router)
    application.include_router(mail_routes.router)
    application.dependency_overrides[get_db] = lambda: db
    return application


def add_user(db, email="learner@example.com", verified=True):
    user = User(
        id=uuid4(),
        firebase_uid=uuid4().hex,
        email=email,
        email_verified=verified,
    )
    db.add(user)
    db.commit()
    return user


def sign_in(app, user):
    app.dependency_overrides[get_current_user] = lambda: user


def call(app, method, path, **kwargs):
    async def _run():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.request(method, path, **kwargs)

    return asyncio.run(_run())


def add_practice(db, user, when, local_date):
    db.add(
        PracticeActivity(
            id=uuid4(),
            user_id=user.id,
            activity_id=uuid4().hex,
            version=1,
            kind="drill",
            outcome="graded",
            occurred_at=when,
            time_zone="America/New_York",
            is_time_zone_fallback=False,
            local_date=local_date,
        )
    )
    db.commit()


def test_sequence_stays_disabled_by_default():
    assert getattr(settings, "MAIL_SEQUENCE_ENABLED", False) is False
    assert sequence_enabled() is False


def test_account_alone_grants_no_mail_permission(app, db):
    user = add_user(db)
    sign_in(app, user)
    response = call(app, "GET", PREFS)
    assert response.status_code == 200
    body = response.json()
    assert body["welcome"] is False
    assert body["reminder"] is False
    assert body["recap"] is False
    assert body["unsubscribed"] is False
    assert body["consent_version"] is None
    assert db.query(MailSubscription).count() == 0


def test_opt_in_records_scope_version_time_and_source(app, db):
    user = add_user(db)
    sign_in(app, user)
    saved = call(
        app,
        "PUT",
        PREFS,
        json={
            "welcome": True,
            "reminder": False,
            "recap": True,
            "source": "settings",
            "time_zone": "America/New_York",
        },
    )
    assert saved.status_code == 200
    body = saved.json()
    assert body["welcome"] is True
    assert body["reminder"] is False
    assert body["recap"] is True
    assert body["consent_version"] == "mail-v1"
    assert body["consent_source"] == "settings"
    assert body["consent_at"]
    row = db.query(MailSubscription).one()
    assert row.email == "learner@example.com"
    assert row.scope_reminder is False


def test_old_lead_is_not_enrolled_in_the_sequence(db):
    lead, created = create_lead(db, LeadCreate(email="old@example.com", consent=True))
    assert created is True
    assert lead.unsubscribe_token
    assert db.query(MailSubscription).filter(MailSubscription.email == "old@example.com").first() is None
    clock = FrozenClock(datetime(2026, 6, 10, 16, tzinfo=timezone.utc))
    mailer = FakeMailer()
    planned = plan_due_messages(db, clock=clock, mailer=mailer, dry_run=True)
    assert planned == []
    assert mailer.sent == []


def test_old_unsubscribe_token_still_suppresses(app, db):
    lead, _ = create_lead(db, LeadCreate(email="old@example.com", consent=True))
    token = lead.unsubscribe_token
    result = call(app, "GET", f"/leads/unsubscribe?token={token}")
    assert result.status_code == 200
    db.refresh(lead)
    assert lead.unsubscribed_at is not None
    again = unsubscribe_lead(db, token)
    assert again is not None
    user = add_user(db, email="old@example.com")
    sign_in(app, user)
    prefs = call(app, "GET", PREFS).json()
    assert prefs["unsubscribed"] is True
    opted = call(
        app,
        "PUT",
        PREFS,
        json={"welcome": True, "reminder": True, "recap": True, "source": "login"},
    )
    assert opted.status_code == 200
    assert opted.json()["unsubscribed"] is True
    assert opted.json()["welcome"] is False


def test_login_does_not_reverse_unsubscribe_or_widen_lead_consent(app, db):
    create_lead(db, LeadCreate(email="keep@example.com", consent=True))
    user = add_user(db, email="keep@example.com")
    sign_in(app, user)
    body = call(app, "GET", PREFS).json()
    assert body["welcome"] is False
    assert body["reminder"] is False
    assert body["recap"] is False
    assert body["consent_version"] is None


def test_unverified_address_gets_no_personalized_mail(db):
    user = add_user(db, verified=False)
    from src.repositories.mail_repository import save_preferences

    save_preferences(
        db,
        user,
        welcome=True,
        reminder=True,
        recap=True,
        source="settings",
        time_zone="UTC",
        now=datetime(2026, 6, 10, 16, tzinfo=timezone.utc),
    )
    add_practice(db, user, datetime(2026, 6, 8, 12, tzinfo=timezone.utc), datetime(2026, 6, 8).date())
    mailer = FakeMailer()
    clock = FrozenClock(datetime(2026, 6, 10, 16, tzinfo=timezone.utc))
    result = process_address(db, "learner@example.com", clock=clock, mailer=mailer, dry_run=False)
    assert result["sent"] == []
    assert mailer.sent == []
    assert result["withheld"] in {"unverified", "personalized"}


def test_changed_address_does_not_carry_consent(app, db):
    user = add_user(db, email="first@example.com")
    sign_in(app, user)
    call(
        app,
        "PUT",
        PREFS,
        json={"welcome": True, "reminder": True, "recap": True, "source": "settings", "time_zone": "UTC"},
    )
    user.email = "second@example.com"
    db.commit()
    body = call(app, "GET", PREFS).json()
    assert body["welcome"] is False
    assert body["email"] == "second@example.com"
    old = db.query(MailSubscription).filter(MailSubscription.email == "first@example.com").one()
    assert old.scope_welcome is True
    mailer = FakeMailer()
    clock = FrozenClock(datetime(2026, 6, 10, 16, tzinfo=timezone.utc))
    first = process_address(db, "first@example.com", clock=clock, mailer=mailer, dry_run=False)
    second = process_address(db, "second@example.com", clock=clock, mailer=mailer, dry_run=False)
    assert first["sent"] == []
    assert second["sent"] == []
    assert mailer.sent == []


def test_unsubscribe_between_claim_and_delivery_blocks_send(db):
    user = add_user(db)
    from src.repositories.mail_repository import save_preferences, unsubscribe_email

    save_preferences(
        db, user, welcome=True, reminder=False, recap=False, source="registration",
        time_zone="UTC", now=datetime(2026, 6, 10, 12, tzinfo=timezone.utc),
    )
    clock = FrozenClock(datetime(2026, 6, 10, 16, tzinfo=timezone.utc))
    claim = claim_delivery(db, "learner@example.com", "welcome", "once", clock=clock)
    assert claim is not None
    assert claim.status == "pending"
    unsubscribe_email(db, "learner@example.com", clock.now())
    mailer = FakeMailer()
    outcome = deliver_claimed(db, claim.id, clock=clock, mailer=mailer)
    assert outcome["status"] == "cancelled"
    assert mailer.sent == []


def test_day_boundaries_for_reminder_and_sunday_recap(db):
    user = add_user(db)
    from src.repositories.mail_repository import save_preferences

    save_preferences(
        db, user, welcome=False, reminder=True, recap=True, source="settings",
        time_zone="America/New_York", now=datetime(2026, 6, 1, 12, tzinfo=timezone.utc),
    )
    practiced = datetime(2026, 6, 8, 16, tzinfo=timezone.utc)
    add_practice(db, user, practiced, practiced.date())
    mailer = FakeMailer()

    too_soon = FrozenClock(practiced + timedelta(hours=47))
    assert process_address(db, user.email, clock=too_soon, mailer=mailer, dry_run=True)["planned"] == []

    night = FrozenClock(datetime(2026, 6, 10, 7, tzinfo=timezone.utc))  # 03:00 New York
    assert process_address(db, user.email, clock=night, mailer=mailer, dry_run=True)["planned"] == []

    in_window = FrozenClock(practiced + timedelta(hours=50))
    planned = process_address(db, user.email, clock=in_window, mailer=mailer, dry_run=True)["planned"]
    assert planned == ["reminder"]

    stale = FrozenClock(practiced + timedelta(hours=73))
    assert "reminder" not in process_address(db, user.email, clock=stale, mailer=mailer, dry_run=True)["planned"]

    sunday = FrozenClock(datetime(2026, 6, 14, 22, tzinfo=timezone.utc))
    recap = process_address(db, user.email, clock=sunday, mailer=mailer, dry_run=True)["planned"]
    assert recap == ["recap"]
    saturday = FrozenClock(datetime(2026, 6, 13, 22, tzinfo=timezone.utc))
    assert process_address(db, user.email, clock=saturday, mailer=mailer, dry_run=True)["planned"] != ["recap"]


def test_rolling_cap_and_priority(db):
    user = add_user(db)
    from src.repositories.mail_repository import save_preferences

    now = datetime(2026, 6, 14, 22, tzinfo=timezone.utc)
    save_preferences(
        db, user, welcome=True, reminder=True, recap=True, source="settings",
        time_zone="America/New_York", now=now - timedelta(days=10),
    )
    add_practice(db, user, datetime(2026, 6, 12, 16, tzinfo=timezone.utc), datetime(2026, 6, 12).date())
    mailer = FakeMailer()
    clock = FrozenClock(now)
    first = process_address(db, user.email, clock=clock, mailer=mailer, dry_run=False)
    assert first["sent"] == ["welcome"]
    second = process_address(db, user.email, clock=clock, mailer=mailer, dry_run=False)
    assert second["sent"] == ["recap"]
    third = process_address(db, user.email, clock=clock, mailer=mailer, dry_run=False)
    assert third["sent"] == []
    assert len(mailer.sent) == 2
    for message in mailer.sent:
        assert "https://blindfoldcubing.com/unsubscribe.html?token=" in message["html"]
        assert message["headers"]["List-Unsubscribe"]


def test_ambiguous_timeout_is_not_retried_as_success(db):
    user = add_user(db)
    from src.repositories.mail_repository import save_preferences

    save_preferences(
        db, user, welcome=True, reminder=False, recap=False, source="settings",
        time_zone="UTC", now=datetime(2026, 6, 10, 12, tzinfo=timezone.utc),
    )
    clock = FrozenClock(datetime(2026, 6, 10, 16, tzinfo=timezone.utc))
    mailer = FakeMailer(fail_mode="timeout")
    result = process_address(db, user.email, clock=clock, mailer=mailer, dry_run=False)
    assert result["sent"] == []
    row = db.query(MailDelivery).one()
    assert row.status == "uncertain"
    retry = process_address(db, user.email, clock=clock, mailer=FakeMailer(), dry_run=False)
    assert retry["sent"] == []
    reconciled = reconcile_uncertain(db, row.id, provider_accepted=False, clock=clock)
    assert reconciled.status == "failed"


def test_safe_links_and_one_off_lead_fulfillment_stay(db):
    mailer = FakeMailer()
    sent = mailer.send_lead_welcome("lead@example.com", "https://blindfoldcubing.com/unsubscribe.html?token=abc")
    assert sent is True
    assert mailer.lead_welcomes == ["lead@example.com"]
    user = add_user(db)
    from src.repositories.mail_repository import save_preferences

    save_preferences(
        db, user, welcome=True, reminder=False, recap=False, source="google",
        time_zone="UTC", now=datetime(2026, 6, 10, 12, tzinfo=timezone.utc),
    )
    process_address(
        db, user.email, clock=FrozenClock(datetime(2026, 6, 10, 16, tzinfo=timezone.utc)),
        mailer=mailer, dry_run=False,
    )
    html = mailer.sent[0]["html"]
    assert "javascript:" not in html
    assert "https://blindfoldcubing.com/" in html
    assert "http://" not in html.replace("https://", "")


def test_in_app_unsubscribe_covers_the_sequence(app, db):
    user = add_user(db)
    sign_in(app, user)
    call(
        app, "PUT", PREFS,
        json={"welcome": True, "reminder": True, "recap": True, "source": "settings", "time_zone": "UTC"},
    )
    gone = call(app, "POST", PREFS + "/unsubscribe")
    assert gone.status_code == 200
    assert gone.json()["unsubscribed"] is True
    token = db.query(MailSubscription).one().unsubscribe_token
    public = call(app, "GET", f"{UNSUB}?token={token}")
    assert public.status_code == 200


def test_shared_address_withholds_personal_content(db):
    first = add_user(db, email="shared@example.com")
    second = User(id=uuid4(), firebase_uid=uuid4().hex, email="other@example.com", email_verified=True)
    db.add(second)
    db.commit()
    from src.repositories.mail_repository import save_preferences

    save_preferences(
        db, first, welcome=True, reminder=True, recap=True, source="settings",
        time_zone="UTC", now=datetime(2026, 6, 1, tzinfo=timezone.utc),
    )
    # Force a second identity onto the same normalized address without going through unique user.email.
    row = db.query(MailSubscription).one()
    row.ambiguous = True
    db.commit()
    mailer = FakeMailer()
    result = process_address(
        db, "shared@example.com",
        clock=FrozenClock(datetime(2026, 6, 10, 16, tzinfo=timezone.utc)),
        mailer=mailer, dry_run=False,
    )
    assert result["sent"] == ["welcome"]
    assert "learning days" not in mailer.sent[0]["html"].lower()
    assert "Lesson 1" in mailer.sent[0]["html"] or "Speffz" in mailer.sent[0]["html"]


def test_dry_run_cli_uses_synthetic_recipients(tmp_path, monkeypatch):
    from scripts import retention_mail

    monkeypatch.chdir(tmp_path)
    output = retention_mail.main(["--dry-run", "--as-of", "2026-06-14T22:00:00Z", "--synthetic"])
    assert output == 0


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_concurrent_double_claim_on_postgres():
    url = os.environ["TEST_DATABASE_URL"]
    engine = create_engine(url)
    Base.metadata.create_all(
        engine,
        tables=[User.__table__, MailSubscription.__table__, MailDelivery.__table__],
    )
    Session = sessionmaker(bind=engine)
    setup = Session()
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com", email_verified=True)
    setup.add(user)
    setup.commit()
    from src.repositories.mail_repository import save_preferences

    save_preferences(
        setup, user, welcome=True, reminder=False, recap=False, source="settings",
        time_zone="UTC", now=datetime(2026, 6, 10, tzinfo=timezone.utc),
    )
    email = user.email
    setup.close()

    clock = FrozenClock(datetime(2026, 6, 10, 16, tzinfo=timezone.utc))
    results = []

    def worker():
        session = Session()
        try:
            results.append(claim_delivery(session, email, "welcome", "once", clock=clock))
        finally:
            session.close()

    import threading

    threads = [threading.Thread(target=worker), threading.Thread(target=worker)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    winners = [row for row in results if row is not None]
    assert len(winners) == 1
    check = Session()
    assert check.query(MailDelivery).filter(MailDelivery.email == email).count() == 1
    check.close()
    engine.dispose()
