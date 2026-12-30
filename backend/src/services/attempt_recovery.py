"""Lesson 10 recovery hypotheses for a logged attempt. Causes stay possible, not certain."""

from typing import Optional

SYMPTOMS = {
    "lost-memo": {
        "hypothesis": "The story was too long, not vivid enough, or not rehearsed.",
        "next_action": "Rehearse a shorter story, then a short recall set.",
        "links": [
            {"href": "/guides/improve-visualization-memory.html", "label": "Lesson 5: memorization"},
            {"href": "/drill?drill=FLASH_PAIRS", "label": "Short recall set"},
        ],
    },
    "lost-trace": {
        "hypothesis": "A letter was missed, the scheme slipped, or the trace started from the wrong sticker.",
        "next_action": "Replay the trace on paper and compare cycle breaks.",
        "links": [
            {"href": "/guides/tracing-edges.html", "label": "Lesson 3: tracing edges"},
            {"href": "/guides/tracing-corners.html", "label": "Lesson 4: tracing corners"},
        ],
    },
    "flipped-or-twisted": {
        "hypothesis": "A flipped edge or twisted corner was missed, or a cycle closed on the wrong sticker.",
        "next_action": "Check sticker orientation and cycle closure in the matching trace lesson.",
        "links": [
            {"href": "/guides/tracing-edges.html", "label": "Lesson 3: tracing edges"},
            {"href": "/guides/tracing-corners.html", "label": "Lesson 4: tracing corners"},
        ],
    },
    "parity-swap": {
        "hypothesis": "Parity was forgotten or not needed, or a target was skipped or repeated.",
        "next_action": "Check parity, skipped or repeated targets, then try the odd/even exercise.",
        "links": [{"href": "/guides/parity.html", "label": "Lesson 8: parity"}],
    },
    "cube-scrambled": {
        "hypothesis": "A setup was not undone, an algorithm slipped, or orientation was lost.",
        "next_action": "Rehearse setup, swap and undo from a written memo with eyes open.",
        "links": [
            {"href": "/guides/solving-edges.html", "label": "Lesson 6: executing edges"},
            {"href": "/guides/solving-corners.html", "label": "Lesson 7: executing corners"},
        ],
    },
    "unsure": {
        "hypothesis": "The leftover pieces do not yet name a single cause.",
        "next_action": "Repeat the same scramble eyes open and use the Lesson 10 troubleshooting table.",
        "links": [
            {"href": "/guides/practice-and-troubleshooting.html", "label": "Lesson 10: troubleshooting"},
            {"href": "/guides/first-blind-solve.html", "label": "Lesson 9: first blind solve"},
        ],
    },
}


def recovery_for(mode: str, outcome: str, symptom: Optional[str]) -> Optional[dict]:
    """Return the next exercise for a miss. A solved attempt needs none."""
    if outcome == "solved":
        return None
    chosen = symptom if symptom in SYMPTOMS else "unsure"
    offer = SYMPTOMS[chosen]
    return {
        "symptom": chosen,
        "hypothesis": offer["hypothesis"],
        "next_action": offer["next_action"],
        "links": offer["links"],
        "mode": mode,
    }
