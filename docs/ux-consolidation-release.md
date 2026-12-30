# UX consolidation release evidence

This note records the consolidated guest and signed-in training journey. It is review evidence. A coding campaign does not authorize deployment, production mail, live Firebase sign-in, a live Tally submission, native share, or a physical cube check.

The work sits on the current retention checkout with feedback sharing and Algorithms installed, including local untracked files. Alembic head is `017`.

## Behavior changes

Each training screen keeps one visually dominant action. Home uses the same compact card for every visitor. A fresh guest sees the free course heading, **Start the course**, and a quiet **Try today’s drill**. A returning learner sees **Today’s practice**, the current recommendation, weekly progress when it exists, and a collapsed course map. Coaching preference and challenge management stay off the primary home action.

Practice starts stay honest. Returning **Start daily drill** begins the recommended exercise in one activation. Daily drill preview, catalog setup, shared links, reload and back do not start timers or Bluetooth on a plain visit. Algorithms, Letter Execution and Blind Sequence keep one setup screen. Connect becomes **Start practice** after a successful mock or real connection.

Active practice hides the resource footer and keeps counter, Cancel, question, target, hint, input and Submit together. Zoom and vertical scroll stay available. Chrome returns on completion, cancel, back and route exit.

Graded results show one compact summary, save status, **Continue**, **Practice again**, a quiet **Share** trigger, collapsed review, and a collapsed private note. Continue never saves again. Practice again starts a new eligible session. Success toasts no longer cover the result after an automatic save; the on-screen status is the confirmation.

History, the daily plan, weekly training and coach explanations use the same owner-scoped evidence. A first saved set is a learning day. Stale “No practice history yet” copy is refreshed after real practice.

## Save and undo semantics by family

| Family | When it saves | Status labels | Continue | Undo |
| --- | --- | --- | --- | --- |
| Edge and corner notation, including short sets and review | Immediately after grading, once, with a stable client ID | Saving, Saved on this device, Saved, Pending sync, Save failed | Lesson flow, daily plan, or History | 15 minutes, confirmation, this result only |
| Flash Pairs and memorization | After learner recall and a quality rating. Empty recall is not invented | Same labels on the rating result | History or plan | Same window and confirmation |
| Tracing | After a graded sequence. No extra session row is required | Same labels | History or plan | Same window. Tracing discard is owner-scoped |
| Algorithms, Letter Execution, Blind Sequence | After a graded smart-cube session | Same labels | History or plan | Same window. Mock Bluetooth is enough for automated checks |
| Correction and practice-only retries | Original eligibility is preserved. Unsaved retries say they are not saved | Practice-only copy | Original flow | Corrections stay ineligible for undo |
| Aborted or ungraded work | Not saved | — | — | — |

Undo asks **Undo save? Only this result will be removed.** It removes that session and its derived review, feedback and completion contribution, then recomputes from surviving evidence. Other practice on the same day stays. A discarded client ID cannot be restored by retry or delayed sync. Remote failure keeps the result on screen and offers retry. Existing sessions and another owner’s rows stay untouched.

## Data compatibility

Revision `017` adds nullable `discarded_at` on `sessions`, `notation_sessions` and `tracing_results`. Older rows remain readable with a null value. Lists and stats hide discarded rows. Repeating DELETE is idempotent. Cross-owner delete returns 403.

Guest progress stays on this device until a confirmed sign-in import or keep-separate choice. Account switch does not attach pending writes to the next learner.

From `backend/`:

```sh
poetry run alembic upgrade head
poetry run alembic current
```

SQLite coverage includes `backend/tests/test_ux_results.py` and the `007` → `017` round trip in `backend/tests/test_alembic_retention.py`. PostgreSQL cases stay behind `TEST_DATABASE_URL` on a disposable database.

## Staging compatibility

No infrastructure was changed. Local compose still serves the frontend with `API_BASE_URL: /api/v1`. Nginx still proxies `/api/` to the backend. `ALLOWED_ORIGINS` remains an environment setting. The image default `https://blindfoldcubing.com/api/v1` can still be overridden by compose, which is the staging-compatible path. Direct SPA routes `/`, `/drill`, `/stats`, `/tutorials` and `/settings` stay in `serve.py`.

## Tests

`tests/e2e/ux-acceptance.spec.ts` covers the guest and synthetic signed-in journeys, direct visits, hard reload, keyboard traversal, focus restoration, the responsive menu, mock Bluetooth, geometry, contrast, touch targets and accessible names. When `UX_CAPTURE_DIR` is set it writes the 16 viewport captures named `VIEW-WIDTH.png`. When the variable is absent it still runs the assertions and skips artifact writes.

Observed on 30 December 2026:

- `npm test` — passed, including `test:ux-home` through `test:ux-progress`
- Backend pytest without `TEST_DATABASE_URL`: **206 passed**, **11 skipped**
- `backend/tests/test_ux_results.py` and `backend/tests/test_alembic_retention.py` remain part of that SQLite suite. PostgreSQL cases stay skipped without `TEST_DATABASE_URL`.

The 11 skips are the existing PostgreSQL-only cases. They are not evidence that the Postgres round trip passed.

The independent verify gate ran `python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/ux-acceptance.spec.ts` and recorded these Playwright failures:

- Algorithms setup at 360 × 760: **Connect cube** bottom was about 764 px, past the 760 px viewport.
- After keyboard **Start the course**, home correctly switched to returning mode, so `#home-start-cta` was hidden on the later desktop check.
- Fresh-home **Start the course** measured 43.99998 px tall at 1440 × 900 against the 44 px touch-target floor.

This repair visit compacted the Algorithms ready screen, collapsed the empty cube notice, raised primary actions to a 48 px minimum, and updated the desktop journey to assert the returning primary after course start, then a fresh-home primary after clearing storage. The same isolated helper still cannot bind a loopback port in this sandbox (`PermissionError: Operation not permitted`). Chromium still exits with `SIGSEGV`. No Playwright result and no viewport PNG was recorded in this repair visit. Do not treat this note as a passed browser acceptance gate.

The review fixture in `backend/tests/test_retention_review.py` now creates `notation_sessions` because sticker-review writes check discarded notation IDs.

## Screenshot locations and inspection

The independent acceptance gate creates a fresh directory under `.attractor/ux-captures/run-*` and asks `ux-acceptance.spec.ts` for:

- `new-home-360.png`, `return-home-360.png`, `daily-360.png`, `algorithm-360.png`, `active-360.png`, `result-360.png`, `share-360.png`, `history-360.png`
- the same eight views at `1440`

`.attractor/` stays out of Git. The verify run created `.attractor/ux-captures/run-pElk2B` and wrote three 360 × 760 files before Algorithms setup failed: `new-home-360.png`, `return-home-360.png` and `daily-360.png`. Those three were inspected here. Fresh home shows the course heading, **Start the course**, quiet **Try today’s drill**, and the course map. Returning home shows **Today’s practice**, **Start daily drill**, **View daily plan**, first-learning-day progress and a collapsed course map. Daily preview shows one **Start** action above the resource footer. The remaining thirteen captures, including `algorithm-360.png`, were not written because **Connect cube** sat just below the 360 × 760 viewport with the footer visible. The ready setup is now compact for that measured action. Result screens keep **Continue** near the summary. Dialog width no longer uses `100vw`. This repair visit could not recapture after the layout change.

## Outstanding device checks

Keep these separate from the automated results above. Emulation is not a physical phone, Bluetooth radio, native share sheet, or live form.

- Keyboard, 320 px, 360 × 760, 390 × 844, small landscape and desktop journeys on a real browser
- VoiceOver or TalkBack names and focus order
- iOS Safari and Android Chrome share, copy and download fallbacks
- Physical GoCube or GAN connection, reconnect and cancel
- Live Firebase sign-in against a non-production project
- Owner-published Tally form, still without sending a campaign submission
- Offline reload after the service worker has installed
- Disposable PostgreSQL migration round trip

## Rollout

Do not deploy from this campaign. After review, an operator can rebuild the frontend and backend, run `alembic upgrade head`, and confirm `COACHING_ENABLED` and empty `TALLY_FORM_ID` defaults. Leave mail sequence off unless a separate mail review says otherwise.

## Safe rollback

A surface-only rollback does not need a schema downgrade. Restore the previous home, result and share presentation if needed. Learners can keep using the course and drills.

Schema reversal, from `backend/`:

```sh
poetry run alembic downgrade 016
```

That drops the three `discarded_at` columns. Existing sessions, notation rows and tracing results remain. A full retention reversal still uses `poetry run alembic downgrade 007`.

Pending retries after logout must not attach to the next account. Discarded IDs stay discarded for as long as the tombstone columns exist.
