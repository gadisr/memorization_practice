"""Six teaching-hypothesis skill checks. Missing coverage stays unknown."""

from typing import Any, Dict, List


LETTER_ANSWERS = 48
LETTER_ACCURACY = 95
LETTER_DISTINCT = 20
TRACE_WINDOW = 5
TRACE_CORRECT = 3
MEMO_PAIRS = 6


def _sticker_id(colors: List[str]) -> str:
    return "|".join(color.lower() for color in colors)


def _last_answers(sessions: List[dict], drill_type: str, limit: int) -> List[dict]:
    ordered = sorted(
        [session for session in sessions if session.get("drill_type") == drill_type and not session.get("is_correction")],
        key=lambda session: (session.get("session_date") or session.get("date") or "", session.get("id") or ""),
        reverse=True,
    )
    answers: List[dict] = []
    for session in ordered:
        attempts = list(session.get("attempts") or [])
        for attempt in reversed(attempts):
            answers.append(
                {
                    "correct": bool(attempt.get("isCorrect") or attempt.get("is_correct")),
                    "sticker": _sticker_id(attempt.get("pieceColors") or attempt.get("piece_colors") or []),
                }
            )
            if len(answers) >= limit:
                return answers
    return answers


def _letters(sessions: List[dict]) -> dict:
    edges = _last_answers(sessions, "EDGE_NOTATION_DRILL", LETTER_ANSWERS)
    corners = _last_answers(sessions, "CORNER_NOTATION_DRILL", LETTER_ANSWERS)
    edge_distinct = len({answer["sticker"] for answer in edges})
    corner_distinct = len({answer["sticker"] for answer in corners})
    covered = (
        len(edges) >= LETTER_ANSWERS
        and len(corners) >= LETTER_ANSWERS
        and edge_distinct >= LETTER_DISTINCT
        and corner_distinct >= LETTER_DISTINCT
    )
    edge_accuracy = (sum(1 for answer in edges if answer["correct"]) / len(edges) * 100) if edges else 0
    corner_accuracy = (sum(1 for answer in corners if answer["correct"]) / len(corners) * 100) if corners else 0
    met = covered and edge_accuracy >= LETTER_ACCURACY and corner_accuracy >= LETTER_ACCURACY
    return {
        "id": "letters",
        "status": "unknown" if not covered else "met" if met else "unmet",
        "next_step": "Review misses and uncovered stickers",
    }


def _tracing(skill_id: str, drill_type: str, results: List[dict], next_step: str) -> dict:
    recent = sorted(
        [row for row in results if row.get("drill_type") == drill_type and not row.get("is_correction")],
        key=lambda row: (row.get("occurred_at") or "", row.get("id") or ""),
        reverse=True,
    )[:TRACE_WINDOW]
    distinct = {row.get("scramble") for row in recent if row.get("is_correct")}
    met = len(distinct) >= TRACE_CORRECT
    covered = len(recent) >= TRACE_CORRECT
    return {
        "id": skill_id,
        "status": "met" if met else "unknown" if not covered else "unmet",
        "next_step": next_step,
    }


def _memorization(sessions: List[dict]) -> dict:
    recalls = [
        session
        for session in sessions
        if session.get("drill_type") in {"FLASH_PAIRS", "EDGE_MEMORIZATION", "CORNER_MEMORIZATION"}
        and int(session.get("pair_count") or session.get("pairCount") or 0) >= MEMO_PAIRS
    ]
    met = any(float(session.get("recall_accuracy") or session.get("recallAccuracy") or 0) >= 100 for session in recalls)
    return {
        "id": "memorization",
        "status": "unknown" if not recalls else "met" if met else "unmet",
        "next_step": "Rehearse smaller groups in Lesson 5",
    }


def _confirmed(evidence: List[dict], kind: str) -> bool:
    return any(row.get("kind") == kind and row.get("confirmed") for row in evidence)


def evaluate_skill_checks(payload: Dict[str, Any]) -> List[dict]:
    """Return the six checks from sessions, traces and self-confirmed work."""
    notation = payload.get("notation_sessions") or []
    sessions = payload.get("sessions") or []
    traces = payload.get("tracing_results") or []
    evidence = payload.get("skill_evidence") or []
    execution_met = _confirmed(evidence, "execution-edges") and _confirmed(evidence, "execution-corners")
    parity_met = (
        _confirmed(evidence, "parity-odd")
        and _confirmed(evidence, "parity-even")
        and _confirmed(evidence, "parity-practice")
    )
    execution_any = _confirmed(evidence, "execution-edges") or _confirmed(evidence, "execution-corners")
    parity_any = any(_confirmed(evidence, kind) for kind in ("parity-odd", "parity-even", "parity-practice"))
    return [
        _letters(notation),
        _tracing("edge-tracing", "EDGE_TRACING_DRILL", traces, "Repeat Lesson 3 with a fresh scramble"),
        _tracing("corner-tracing", "CORNER_TRACING_DRILL", traces, "Repeat Lesson 4 with a fresh scramble"),
        _memorization(sessions),
        {
            "id": "execution",
            "status": "met" if execution_met else "unknown" if not execution_any else "unmet",
            "next_step": "Repeat the worked examples in Lessons 6–7",
        },
        {
            "id": "parity",
            "status": "met" if parity_met else "unknown" if not parity_any else "unmet",
            "next_step": "Try Lesson 8’s examples",
        },
    ]
