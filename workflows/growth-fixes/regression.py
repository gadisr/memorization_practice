"""Independent checks against reporting functions in the retention workspace."""
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path.cwd()))
from src.services import growth_report as report


def owner(variant, hours):
    person = report._Owner("guest")
    for kind, hour in zip(("visit", "home_exposure", "drill_start", "first_answer", "graded_practice"), hours):
        ts = datetime(2026, 12, 20, hour, tzinfo=timezone.utc)
        person.events.append(SimpleNamespace(kind=kind, occurred_at=ts, local_date=ts.date(),
            entry_source="home", variant=variant if kind == "home_exposure" else None,
            attempt_id=None if kind in ("visit","home_exposure") else "attempt",
            drill_type="EDGE_NOTATION_DRILL", outcome="graded" if kind=="graded_practice" else None))
    return person


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


if sys.argv[1] == "order":
    for hours, expected in [([1,2,3,4,5],1), ([4,4,3,2,1],0), ([1,2,4,3,5],0), ([1,2,3,5,4],0)]:
        o = owner("control", hours)
        o.events.reverse()
        f = report._build_funnel([o], [o])
        check(f["steps"]["completion"]["learners"] == expected, f"incorrect ordered completion for {hours}: {f}")
        t = report._timing([o], as_of=date(2026,12,25))
        median = t["time_to_first_answer_seconds"]["median"]
        check(median is None or median >= 0, "negative time")
        if hours[0] > hours[-1]:
            check(t["completion_within_24h"]["numerator"] == 0, "pre-visit grade counted")
elif sys.argv[1] == "variants":
    people = [owner("control",[1,2,3]), owner("treatment",[1,2,3,4,5]),owner("control",[1,2])]
    split = report._splits(people,people)["home_variant"]
    for arm, expected in [("control",[2,2,1,0]), ("treatment",[1,1,1,1])]:
        actual = [split[arm][k] for k in ("exposure","visit","start","completion")]
        check(actual == expected, f"{arm}: {actual} != {expected}")
else:
    raise ValueError("unknown regression")
print("Independent regression passed",sys.argv[1])
