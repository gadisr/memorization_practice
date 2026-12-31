"""Persistence for owner-scoped skill evidence."""

from typing import List, Sequence
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.skill_evidence import SkillEvidence
from ..schemas.skill_evidence import SkillEvidenceCreate
from ..services.local_dates import as_utc, is_known_time_zone, resolve_time_zone, to_local_date


def _to_values(evidence: SkillEvidenceCreate) -> dict:
    zone = resolve_time_zone(evidence.time_zone)
    return {
        "evidence_id": evidence.id,
        "kind": evidence.kind,
        "confirmed": evidence.confirmed,
        "scramble": evidence.scramble,
        "occurred_at": as_utc(evidence.occurred_at),
        "time_zone": zone.key,
        "is_time_zone_fallback": evidence.is_time_zone_fallback or not is_known_time_zone(evidence.time_zone),
        "local_date": to_local_date(evidence.occurred_at, zone),
        "guest_key": evidence.guest_key,
    }


def _to_dict(row: SkillEvidence) -> dict:
    return {
        "id": row.evidence_id,
        "kind": row.kind,
        "confirmed": row.confirmed,
        "scramble": row.scramble,
        "occurred_at": as_utc(row.occurred_at),
        "time_zone": row.time_zone,
        "is_time_zone_fallback": row.is_time_zone_fallback,
        "local_date": row.local_date,
    }


def record_evidence(db: Session, user_id: UUID, items: Sequence[SkillEvidenceCreate]) -> List[dict]:
    """Keep the first confirmation of each skill for this learner."""
    results = []
    for item in items:
        values = _to_values(item)
        row = (
            db.query(SkillEvidence)
            .filter(SkillEvidence.user_id == user_id, SkillEvidence.kind == item.kind)
            .first()
        )
        status = "stored"
        if row is None:
            row = SkillEvidence(user_id=user_id, **values)
            try:
                with db.begin_nested():
                    db.add(row)
                    db.flush()
            except IntegrityError:
                row = (
                    db.query(SkillEvidence)
                    .filter(SkillEvidence.user_id == user_id, SkillEvidence.kind == item.kind)
                    .first()
                )
                status = "duplicate" if row else "rejected"
        elif row.confirmed == item.confirmed and row.evidence_id == item.id:
            status = "duplicate"
        elif row.evidence_id == item.id:
            row.confirmed = item.confirmed
            status = "stored"
        else:
            status = "duplicate"
        results.append({"id": item.id, "status": status, "evidence": _to_dict(row) if row else None})
    db.commit()
    return results


def list_evidence(db: Session, user_id: UUID) -> List[dict]:
    rows = (
        db.query(SkillEvidence)
        .filter(SkillEvidence.user_id == user_id)
        .order_by(SkillEvidence.occurred_at.asc(), SkillEvidence.kind.asc())
    )
    return [_to_dict(row) for row in rows]
