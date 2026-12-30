"""Sequence templates with allowlisted https links."""

from html import escape
from typing import Optional
from urllib.parse import quote

SAFE_ORIGIN = "https://blindfoldcubing.com"
LESSON_PATHS = {
    1: "/intro.html",
    2: "/lettering-system.html",
    3: "/guides/tracing-edges.html",
    4: "/guides/tracing-corners.html",
    5: "/guides/improve-visualization-memory.html",
    6: "/guides/solving-edges.html",
    7: "/guides/solving-corners.html",
    8: "/guides/parity.html",
    9: "/guides/first-blind-solve.html",
    10: "/guides/practice-and-troubleshooting.html",
}


def speffz_sheet_url() -> str:
    return f"{SAFE_ORIGIN}/guides/speffz-notation.html"


def lesson_url(lesson: int) -> str:
    path = LESSON_PATHS.get(lesson, LESSON_PATHS[1])
    return f"{SAFE_ORIGIN}{path}"


def unsubscribe_url(token: str) -> str:
    return f"{SAFE_ORIGIN}/unsubscribe.html?token={quote(token, safe='')}"


def mail_headers(token: str) -> dict[str, str]:
    url = unsubscribe_url(token)
    return {
        "List-Unsubscribe": f"<{url}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }


def _footer(token: str) -> str:
    return f'<p><a href="{unsubscribe_url(token)}">Unsubscribe</a></p>'


def render_welcome(*, token: str, next_lesson: Optional[int], personalize: bool) -> dict:
    lesson = next_lesson if personalize and next_lesson else 1
    if personalize and next_lesson and next_lesson != 1:
        lesson_line = f'<p>Continue with <a href="{lesson_url(lesson)}">Lesson {lesson}</a>.</p>'
    else:
        lesson_line = f'<p>Start with <a href="{lesson_url(1)}">Lesson 1</a> when you are ready.</p>'
    html = (
        "<p>Here is your printable Speffz sheet and a short next step.</p>"
        f'<p><a href="{speffz_sheet_url()}">Print the Speffz sheet</a></p>'
        f"{lesson_line}"
        f"{_footer(token)}"
    )
    return {
        "subject": "Welcome: Speffz sheet and a next practice step",
        "html": html,
        "headers": mail_headers(token),
    }


def render_reminder(*, token: str, due_count: int, due_label: Optional[str]) -> dict:
    if due_count > 0 and due_label:
        due = f"<p>Due work: {escape(due_label)}.</p>"
    else:
        due = "<p>A short practice set is ready when you are ready.</p>"
    html = (
        "<p>It has been a couple of days since your last graded practice.</p>"
        f"{due}"
        f'<p><a href="{SAFE_ORIGIN}/drill">Open the trainer</a></p>'
        f"{_footer(token)}"
    )
    return {"subject": "A short practice reminder", "html": html, "headers": mail_headers(token)}


def render_recap(*, token: str, learning_days: int, comparable_gain: Optional[str]) -> dict:
    if learning_days <= 0:
        return {"subject": "", "html": "", "headers": mail_headers(token)}
    gain = f"<p>{escape(comparable_gain)}</p>" if comparable_gain else ""
    html = (
        f"<p>This week you had {int(learning_days)} learning days.</p>"
        f"{gain}"
        f"{_footer(token)}"
    )
    return {"subject": "Your weekly practice recap", "html": html, "headers": mail_headers(token)}
