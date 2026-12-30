"""Snapshot one daily plan per learner and date. Completed steps stay immutable."""

from copy import deepcopy
from typing import Any, Dict, Optional


def snapshot_plan(incoming: Dict[str, Any], existing: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Keep the first snapshot for a date. Later writes may only advance step progress."""
    if existing is None:
        return deepcopy(incoming)
    kept = deepcopy(existing)
    incoming_steps = {step.get("id"): step for step in incoming.get("steps") or []}
    steps = []
    for step in kept.get("steps") or []:
        current = deepcopy(step)
        if current.get("status") == "completed":
            steps.append(current)
            continue
        update = incoming_steps.get(current.get("id"))
        if update and update.get("status") == "completed":
            current["status"] = "completed"
            if update.get("activity_id"):
                current["activity_id"] = update["activity_id"]
        elif update and update.get("status") == "skipped" and current.get("status") == "pending":
            current["status"] = "skipped"
        steps.append(current)
    kept["steps"] = steps
    return kept
