"""Stats repository for calculating user and population statistics."""

from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import Dict, List, Optional, Set, Tuple, Union
from datetime import datetime, timezone
from uuid import UUID
from ..models.practice_activity import PracticeActivity
from ..models.session import Session as SessionModel, NotationSession
from ..services.local_dates import RecordedPractice, calculate_streak, resolve_time_zone

# Corrections and lessons are recorded too, but are not practice days
PRACTICE_KINDS = ("drill", "solve")

# Smaller notation sets run without a visible clock
FULL_NOTATION_SIZE = 24


def _has_comparable_speed(session: Union[SessionModel, NotationSession]) -> bool:
    """Untimed sets and short notation sets say nothing about speed. Corrections are never stored."""
    is_short = isinstance(session, NotationSession) and session.total_pieces < FULL_NOTATION_SIZE
    return session.average_time > 0 and not is_short


def _get_practice(db: Session, user_id: UUID) -> Tuple[Set[str], List[RecordedPractice]]:
    """Return the IDs and recorded dates of this learner's practice."""
    rows = db.query(
        PracticeActivity.activity_id, PracticeActivity.local_date, PracticeActivity.occurred_at
    ).filter(
        PracticeActivity.user_id == user_id,
        PracticeActivity.kind.in_(PRACTICE_KINDS),
        PracticeActivity.withdrawn.is_(False),
    ).all()
    return {row.activity_id for row in rows}, [RecordedPractice(row.local_date, row.occurred_at) for row in rows]


def get_user_stats(
    db: Session,
    user_id: UUID,
    time_zone: Optional[str] = None,
    now: Optional[datetime] = None,
) -> Dict:
    """Calculate user-specific statistics. Streaks use dates in time_zone, or UTC if it is unusable."""
    # Get all sessions for user
    sessions = db.query(SessionModel).filter(
        SessionModel.user_id == user_id,
        SessionModel.discarded_at.is_(None),
    ).all()
    
    notation_sessions = db.query(NotationSession).filter(
        NotationSession.user_id == user_id,
        NotationSession.discarded_at.is_(None),
    ).all()
    
    total_sessions = len(sessions) + len(notation_sessions)
    total_pairs = sum(s.pair_count for s in sessions)
    
    # Calculate averages
    if sessions:
        avg_accuracy = float(sum(s.recall_accuracy for s in sessions) / len(sessions))
        best_accuracy = float(max(s.recall_accuracy for s in sessions))
        
        # Best quality (vividness or flow)
        quality_scores = [
            s.vividness or s.flow 
            for s in sessions 
            if s.vividness is not None or s.flow is not None
        ]
        best_quality = int(max(quality_scores)) if quality_scores else 0
    else:
        avg_accuracy = 0.0
        best_accuracy = 0.0
        best_quality = 0

    speeds = [float(s.average_time) for s in sessions if _has_comparable_speed(s)]
    avg_speed = sum(speeds) / len(speeds) if speeds else 0.0
    best_speed = min(speeds, default=0.0)
    
    # Add notation session accuracy
    if notation_sessions:
        notation_avg_accuracy = sum(s.accuracy for s in notation_sessions) / len(notation_sessions)
        if total_sessions > 0:
            avg_accuracy = (avg_accuracy * len(sessions) + float(notation_avg_accuracy) * len(notation_sessions)) / total_sessions
        best_accuracy = max(best_accuracy, float(max(s.accuracy for s in notation_sessions)))
    
    # Calculate streak from recorded dates. Sessions without one use their start in the given zone.
    zone = resolve_time_zone(time_zone)
    recorded_ids, recorded = _get_practice(db, user_id)
    streak = calculate_streak(
        [s.session_date for s in [*sessions, *notation_sessions] if s.client_session_id not in recorded_ids],
        now=now or datetime.now(timezone.utc),
        zone=zone,
        recorded=recorded,
    )
    
    # Calculate drill-specific stats
    drill_stats = _calculate_drill_stats(sessions, notation_sessions)
    
    return {
        "total_sessions": total_sessions,
        "total_pairs": total_pairs,
        "avg_accuracy": round(avg_accuracy, 2),
        "avg_speed": round(avg_speed, 3),
        "best_accuracy": round(best_accuracy, 2),
        "best_speed": round(best_speed, 3),
        "best_quality": best_quality,
        "current_streak": streak.current_streak,
        "best_streak": streak.best_streak,
        "streak_timezone": zone.key,
        "last_session_date": streak.last_session_date.isoformat() if streak.last_session_date else None,
        "days_since_last_session": streak.days_since_last_session,
        "drill_stats": drill_stats
    }


def _calculate_drill_stats(sessions: List[SessionModel], notation_sessions: List[NotationSession]) -> List[Dict]:
    """Calculate statistics per drill type."""
    drill_stats_map: Dict[str, Dict] = {}
    
    # Process regular sessions
    for session in sessions:
        drill_type = session.drill_type
        if drill_type not in drill_stats_map:
            drill_stats_map[drill_type] = {
                "drill_type": drill_type,
                "session_count": 0,
                "best_accuracy": 0.0,
                "best_speed": 0.0,
                "avg_accuracy": 0.0,
                "avg_speed": 0.0,
                "accuracies": [],
                "speeds": []
            }
        
        stats = drill_stats_map[drill_type]
        stats["session_count"] += 1
        stats["accuracies"].append(float(session.recall_accuracy))
        if _has_comparable_speed(session):
            stats["speeds"].append(float(session.average_time))
        stats["best_accuracy"] = max(stats["best_accuracy"], float(session.recall_accuracy))
    
    # Process notation sessions
    for session in notation_sessions:
        drill_type = session.drill_type
        if drill_type not in drill_stats_map:
            drill_stats_map[drill_type] = {
                "drill_type": drill_type,
                "session_count": 0,
                "best_accuracy": 0.0,
                "best_speed": 0.0,
                "avg_accuracy": 0.0,
                "avg_speed": 0.0,
                "accuracies": [],
                "speeds": []
            }
        
        stats = drill_stats_map[drill_type]
        stats["session_count"] += 1
        stats["accuracies"].append(float(session.accuracy))
        if _has_comparable_speed(session):
            stats["speeds"].append(float(session.average_time))
        stats["best_accuracy"] = max(stats["best_accuracy"], float(session.accuracy))
    
    # Calculate averages
    result = []
    for drill_type, stats in drill_stats_map.items():
        if stats["accuracies"]:
            stats["avg_accuracy"] = round(sum(stats["accuracies"]) / len(stats["accuracies"]), 2)
        if stats["speeds"]:
            stats["avg_speed"] = round(sum(stats["speeds"]) / len(stats["speeds"]), 3)
            stats["best_speed"] = min(stats["speeds"])
        
        result.append({
            "drill_type": drill_type,
            "session_count": stats["session_count"],
            "best_accuracy": round(stats["best_accuracy"], 2),
            "best_speed": round(stats["best_speed"], 3),
            "avg_accuracy": stats["avg_accuracy"],
            "avg_speed": stats["avg_speed"]
        })
    
    return result


def get_population_stats(db: Session) -> Dict:
    """Return the number of saved sessions, with every comparison withheld.

    Averages, percentiles, benchmarks and popularity mixed drills and let one account dominate.
    Their fields stay in the response, empty, so existing clients keep working and show no claim.
    """
    completed_session_count = sum(
        db.query(func.count(model.id)).filter(model.discarded_at.is_(None)).scalar()
        for model in (SessionModel, NotationSession)
    )
    return {
        "avg_accuracy": 0.0,
        "avg_speed": 0.0,
        "avg_quality": 0.0,
        "percentiles": {},
        "improvement_benchmarks": [],
        "drill_popularity": {},
        "comparison_status": "unavailable",
        "completed_session_count": completed_session_count,
    }
