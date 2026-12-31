"""Eligibility, atomic claims, caps and delivery for the optional sequence."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional, Protocol
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.mail_delivery import MailDelivery
from ..models.practice_activity import PracticeActivity
from ..repositories import mail_repository
from ..services.local_dates import resolve_time_zone
from ..services.mail_templates import render_recap, render_reminder, render_welcome
from ..services.mailer import sequence_enabled as mailer_sequence_enabled
from ..services.weekly_practice import learning_dates, monday_of

DAYTIME_START_HOUR = 8
DAYTIME_END_HOUR = 20
RECAP_HOUR = 18
REMINDER_MIN_HOURS = 48
REMINDER_MAX_HOURS = 72
REMINDER_COOLDOWN_DAYS = 14
INACTIVE_STOP_DAYS = 30
ROLLING_CAP = 2
ROLLING_DAYS = 7
COUNTED_STATUSES = {"pending", "sent", "uncertain"}
PRIORITY = ("welcome", "recap", "reminder")


class Clock(Protocol):
    def now(self) -> datetime:
        ...


@dataclass(frozen=True)
class FrozenClock:
    instant: datetime

    def now(self) -> datetime:
        if self.instant.tzinfo is None:
            return self.instant.replace(tzinfo=timezone.utc)
        return self.instant


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(timezone.utc)


def sequence_enabled() -> bool:
    return mailer_sequence_enabled()


def _aware(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _local(instant: datetime, zone_name: Optional[str]):
    zone = resolve_time_zone(zone_name)
    return _aware(instant).astimezone(zone)


def is_local_daytime(instant: datetime, zone_name: Optional[str]) -> bool:
    hour = _local(instant, zone_name).hour
    return DAYTIME_START_HOUR <= hour < DAYTIME_END_HOUR


def is_sunday_recap_hour(instant: datetime, zone_name: Optional[str]) -> bool:
    local = _local(instant, zone_name)
    return local.weekday() == 6 and local.hour == RECAP_HOUR


def _practice_rows(db: Session, user_id: UUID) -> list[PracticeActivity]:
    return (
        db.query(PracticeActivity)
        .filter(PracticeActivity.user_id == user_id, PracticeActivity.withdrawn.is_(False))
        .all()
    )


def _last_practice_at(rows: list[PracticeActivity]) -> Optional[datetime]:
    times = [
        _aware(row.occurred_at)
        for row in rows
        if row.kind in {"drill", "solve"} and row.outcome != "discarded"
    ]
    return max(times) if times else None


def _owner_state(db: Session, email: str) -> dict:
    users = mail_repository.users_for_email(db, email)
    subscription = mail_repository.get_subscription(db, email)
    ambiguous = bool(subscription and subscription.ambiguous) or len(users) > 1
    user = users[0] if len(users) == 1 else None
    verified = bool(user and getattr(user, "email_verified", False) and mail_repository.normalize_email(user.email) == mail_repository.normalize_email(email))
    return {"users": users, "user": user, "ambiguous": ambiguous, "verified": verified}


def _welcome_already_sent(db: Session, email: str, subscription) -> bool:
    if subscription.welcome_sent_at is not None:
        return True
    lead = mail_repository.lead_for_email(db, email)
    if lead is not None:
        return True
    prior = (
        db.query(MailDelivery)
        .filter(
            MailDelivery.email == mail_repository.normalize_email(email),
            MailDelivery.message_kind == "welcome",
            MailDelivery.status.in_(("pending", "sent", "uncertain")),
        )
        .first()
    )
    return prior is not None


def _recent_count(db: Session, email: str, now: datetime) -> int:
    since = now - timedelta(days=ROLLING_DAYS)
    return (
        db.query(MailDelivery)
        .filter(
            MailDelivery.email == mail_repository.normalize_email(email),
            MailDelivery.claimed_at >= since,
            MailDelivery.status.in_(tuple(COUNTED_STATUSES)),
        )
        .count()
    )


def _last_kind_at(db: Session, email: str, kind: str) -> Optional[datetime]:
    row = (
        db.query(MailDelivery)
        .filter(
            MailDelivery.email == mail_repository.normalize_email(email),
            MailDelivery.message_kind == kind,
            MailDelivery.status.in_(("pending", "sent", "uncertain")),
        )
        .order_by(MailDelivery.claimed_at.desc())
        .first()
    )
    return _aware(row.claimed_at) if row is not None else None


def eligible_messages(db: Session, email: str, clock: Clock) -> tuple[list[str], Optional[str]]:
    """Return eligible kinds and a withhold reason when personal mail cannot go out."""
    now = clock.now()
    subscription = mail_repository.get_subscription(db, email)
    lead = mail_repository.lead_for_email(db, email)
    if subscription is None:
        return [], "unsubscribed" if lead is not None and lead.unsubscribed_at else "no-permission"
    if subscription.unsubscribed_at is not None or (lead is not None and lead.unsubscribed_at is not None):
        return [], "unsubscribed"

    owner = _owner_state(db, email)
    zone = subscription.time_zone or "UTC"
    kinds: list[str] = []

    user = owner["user"]
    personal_ok = owner["verified"] and not owner["ambiguous"] and user is not None
    withhold = None
    if user is None:
        return [], "changed-address"
    if not owner["verified"]:
        return [], "unverified"
    if owner["ambiguous"]:
        withhold = "ambiguous"

    if subscription.scope_welcome and not _welcome_already_sent(db, email, subscription):
        kinds.append("welcome")

    if personal_ok:
        rows = _practice_rows(db, user.id)
        last_practice = _last_practice_at(rows)
        inactive_too_long = last_practice is not None and (now - last_practice) > timedelta(days=INACTIVE_STOP_DAYS)
        if last_practice is None:
            inactive_too_long = False

        if subscription.scope_reminder and last_practice is not None and not inactive_too_long:
            hours = (now - last_practice).total_seconds() / 3600
            last_reminder = _last_kind_at(db, email, "reminder")
            cooled = last_reminder is None or (now - last_reminder) >= timedelta(days=REMINDER_COOLDOWN_DAYS)
            if (
                REMINDER_MIN_HOURS <= hours <= REMINDER_MAX_HOURS
                and is_local_daytime(now, zone)
                and cooled
            ):
                kinds.append("reminder")

        if subscription.scope_recap and is_sunday_recap_hour(now, zone) and not inactive_too_long:
            local_today = _local(now, zone).date()
            week_start = monday_of(local_today)
            activities = [
                {"kind": row.kind, "outcome": row.outcome, "local_date": row.local_date, "lesson": row.lesson}
                for row in rows
            ]
            learned = [day for day in learning_dates(activities, [], []) if week_start <= day <= local_today]
            already = (
                db.query(MailDelivery)
                .filter(
                    MailDelivery.subscription_id == subscription.id,
                    MailDelivery.message_kind == "recap",
                    MailDelivery.eligibility_window == week_start.isoformat(),
                    MailDelivery.status.in_(("pending", "sent", "uncertain")),
                )
                .first()
            )
            if learned and already is None:
                kinds.append("recap")

    if not personal_ok:
        kinds = [kind for kind in kinds if kind == "welcome"]

    if _recent_count(db, email, now) >= ROLLING_CAP:
        return [], withhold or "capped"

    ordered = [kind for kind in PRIORITY if kind in kinds]
    return ordered, withhold


def _window_for(db: Session, email: str, kind: str, clock: Clock) -> str:
    subscription = mail_repository.get_subscription(db, email)
    zone = (subscription.time_zone if subscription else None) or "UTC"
    if kind == "welcome":
        return "once"
    if kind == "recap":
        return monday_of(_local(clock.now(), zone).date()).isoformat()
    owner = _owner_state(db, email)
    if owner["user"] is None:
        return clock.now().date().isoformat()
    last = _last_practice_at(_practice_rows(db, owner["user"].id))
    return (last.date().isoformat() if last else clock.now().date().isoformat())


def claim_delivery(db: Session, email: str, kind: str, window: str, clock: Clock) -> Optional[MailDelivery]:
    """Insert one pending claim. A concurrent loser receives None."""
    subscription = mail_repository.lock_subscription(db, email)
    if subscription is None:
        subscription = mail_repository.ensure_subscription(db, email)
        subscription = mail_repository.lock_subscription(db, email)
    if subscription is None:
        return None
    now = clock.now()
    delivery = MailDelivery(
        subscription_id=subscription.id,
        email=subscription.email,
        message_kind=kind,
        eligibility_window=window,
        status="pending",
        idempotency_key=f"{subscription.id}:{kind}:{window}",
        claimed_at=now,
    )
    db.add(delivery)
    try:
        db.commit()
        db.refresh(delivery)
        return delivery
    except IntegrityError:
        db.rollback()
        return None


def _build_message(db: Session, email: str, kind: str, clock: Clock) -> Optional[dict]:
    subscription = mail_repository.get_subscription(db, email)
    if subscription is None:
        return None
    owner = _owner_state(db, email)
    personalize = owner["verified"] and not owner["ambiguous"] and owner["user"] is not None
    token = subscription.unsubscribe_token
    if kind == "welcome":
        next_lesson = None
        if personalize:
            lessons = [
                row.lesson
                for row in _practice_rows(db, owner["user"].id)
                if row.kind == "lesson" and row.lesson
            ]
            next_lesson = (max(lessons) + 1) if lessons else 1
            if next_lesson > 10:
                next_lesson = 10
        return render_welcome(token=token, next_lesson=next_lesson, personalize=personalize)
    if not personalize:
        return None
    user = owner["user"]
    rows = _practice_rows(db, user.id)
    if kind == "reminder":
        return render_reminder(token=token, due_count=0, due_label=None)
    local_today = _local(clock.now(), subscription.time_zone).date()
    activities = [
        {"kind": row.kind, "outcome": row.outcome, "local_date": row.local_date, "lesson": row.lesson}
        for row in rows
    ]
    week_start = monday_of(local_today)
    learned = [day for day in learning_dates(activities, [], []) if week_start <= day <= local_today]
    return render_recap(token=token, learning_days=len(learned), comparable_gain=None)


def deliver_claimed(db: Session, delivery_id: UUID, clock: Clock, mailer) -> dict:
    """Recheck permission immediately before handing the message to the provider."""
    delivery = db.query(MailDelivery).filter(MailDelivery.id == delivery_id).first()
    if delivery is None:
        return {"status": "missing"}
    subscription = mail_repository.get_subscription(db, delivery.email)
    lead = mail_repository.lead_for_email(db, delivery.email)
    suppressed = (
        subscription is None
        or subscription.unsubscribed_at is not None
        or (lead is not None and lead.unsubscribed_at is not None)
        or (delivery.message_kind == "welcome" and subscription is not None and not subscription.scope_welcome)
        or (delivery.message_kind == "reminder" and subscription is not None and not subscription.scope_reminder)
        or (delivery.message_kind == "recap" and subscription is not None and not subscription.scope_recap)
    )
    if suppressed:
        delivery.status = "cancelled"
        delivery.finished_at = clock.now()
        db.commit()
        return {"status": "cancelled"}

    rendered = _build_message(db, delivery.email, delivery.message_kind, clock)
    if rendered is None or not rendered.get("html"):
        delivery.status = "cancelled"
        delivery.finished_at = clock.now()
        db.commit()
        return {"status": "cancelled"}

    delivery.subject = rendered["subject"]
    delivery.html = rendered["html"]
    try:
        accepted = mailer.send_sequence(
            email=delivery.email,
            subject=rendered["subject"],
            html=rendered["html"],
            headers=rendered["headers"],
            idempotency_key=delivery.idempotency_key,
        )
    except Exception:
        delivery.status = "uncertain"
        delivery.finished_at = clock.now()
        db.commit()
        return {"status": "uncertain"}

    if accepted:
        delivery.status = "sent"
        delivery.finished_at = clock.now()
        if delivery.message_kind == "welcome" and subscription is not None:
            subscription.welcome_sent_at = clock.now()
        db.commit()
        return {"status": "sent"}

    delivery.status = "failed"
    delivery.finished_at = clock.now()
    db.commit()
    return {"status": "failed"}


def process_address(db: Session, email: str, clock: Clock, mailer, dry_run: bool = True) -> dict:
    """Plan or send at most one message for this address."""
    planned, withheld = eligible_messages(db, email, clock)
    result = {"planned": planned[:1], "sent": [], "withheld": withheld}
    if dry_run or not planned:
        if not planned and withheld:
            result["planned"] = []
        return result
    kind = planned[0]
    window = _window_for(db, email, kind, clock)
    claim = claim_delivery(db, email, kind, window, clock)
    if claim is None:
        result["planned"] = []
        return result
    outcome = deliver_claimed(db, claim.id, clock=clock, mailer=mailer)
    if outcome["status"] == "sent":
        result["sent"] = [kind]
    return result


def plan_due_messages(db: Session, clock: Clock, mailer, dry_run: bool = True) -> list[dict]:
    """Inspect every opted-in address. Dry-run never calls the provider."""
    from ..models.mail_subscription import MailSubscription

    planned = []
    for subscription in db.query(MailSubscription).all():
        item = process_address(db, subscription.email, clock=clock, mailer=mailer, dry_run=True)
        if item["planned"]:
            planned.append({"email": subscription.email, **item})
    if not dry_run and sequence_enabled():
        for item in planned:
            process_address(db, item["email"], clock=clock, mailer=mailer, dry_run=False)
    return planned


def reconcile_uncertain(db: Session, delivery_id: UUID, provider_accepted: Optional[bool], clock: Clock) -> MailDelivery:
    """Resolve an ambiguous provider result before any retry."""
    delivery = db.query(MailDelivery).filter(MailDelivery.id == delivery_id).one()
    if delivery.status != "uncertain":
        return delivery
    if provider_accepted is True:
        delivery.status = "sent"
    elif provider_accepted is False:
        delivery.status = "failed"
    delivery.finished_at = clock.now()
    db.commit()
    db.refresh(delivery)
    return delivery
