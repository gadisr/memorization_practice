# Retention UX follow-up release evidence

This note maps the follow-up plan to tests, schema, observed automated results, remaining manual checks and rollback. It is review evidence. A coding campaign does not authorize deployment, production mail, a live Firebase check, or a physical-cube confirmation.

The original nine-stage retention implementation and the later CORS origin restore stay in this checkout. Head is revision `016`. Follow-up revisions `015` and `016` are additive on the original `014` boundary.

The original acceptance record in `docs/retention-release.md` describes the previous implementation only. Those earlier counts are not evidence that this follow-up passed.

## Requirement map

| Follow-up | Requirement | Automated evidence |
| --- | --- | --- |
| §1 | Optional feedback on every graded family, including tracing history without a new session | `src/tests/retention-ux-feedback.test.ts`, `backend/tests/test_retention_ux_feedback.py`, `tests/e2e/retention-ux-feedback.spec.ts`, `tests/e2e/retention-ux-acceptance.spec.ts` |
| §2 | Blindfold Solve Practice at `/drill?activity=blindfold-solve`; homepage has no logging form | `src/tests/retention-ux-physical-solve.test.ts`, `backend/tests/test_retention_ux_physical_solve.py`, `tests/e2e/retention-ux-physical-solve.spec.ts`, relocated `tests/e2e/retention-attempts.spec.ts` and `tests/e2e/retention-acceptance.spec.ts` |
| §3 | Guest weekly visibility: hidden, first-day, then calendar after two learning dates | `src/tests/retention-ux-guest-weekly.test.ts`, `backend/tests/test_retention_ux_guest_weekly.py`, `tests/e2e/retention-ux-guest-weekly.spec.ts`, relocated calendar cases in `tests/e2e/retention-habits.spec.ts` |
| §4 | Combined guest journey, original surfaces still work, 014 migration round-trip | `tests/e2e/retention-ux-acceptance.spec.ts` with `tests/e2e/fake-account.ts`; `backend/tests/test_alembic_retention.py` |
| §4 | New TypeScript suites registered in `npm test` | `package.json` scripts `test:retention-ux-feedback`, `test:retention-ux-physical-solve`, `test:retention-ux-guest-weekly` |

Guest course import remains an explicit Import / Keep separate choice. Drill sessions move on confirmed sign-in. Local-date semantics, optional feedback, idempotent retries, corrections, deletion, legacy notes and independent grading stay on the original stores.

## Deliberate test replacements

These assertion changes keep the original behavior checks and add coverage at the new entry point.

| File | Previous assumption | Replacement |
| --- | --- | --- |
| `tests/e2e/retention-attempts.spec.ts` | The logging form lived on the homepage | Homepage has no `#log-attempt-btn`. The same guided miss, recovery, first-solve, edit, delete and account-switch checks run from `/drill?activity=blindfold-solve`. |
| `tests/e2e/retention-acceptance.spec.ts` | Combined journey logged from home | Same outcome, recovery, success, correction and switch path, reached through the activity. Extra checks keep the homepage form absent. |
| `tests/e2e/retention-habits.spec.ts` | One saved set was enough to inspect calendar markers | Calendar marker, year-boundary and DST cases first establish two distinct learning dates. A first saved set now asserts the compact first-day card and no registration invitation. |
| `tests/e2e/learning-path.spec.ts` | After one lesson set the earned banner was visible | One graded set still records the session. The banner stays hidden until the earned policy is met. Login remains available. |
| `tests/e2e/onboarding-polish.spec.ts` | Stats banner copy after one seeded set | A second seeded learning date unlocks the earned invitation. Dismissal still hides the banner. |
| `tests/e2e/signed-in-practice.spec.ts` | Stats `.registration-signup-btn` opened sign-in | After one set the stats banner stays hidden. The navigation Login button still opens Sign In. |
| `public/index.html` / feedback suites | Duplicate `#notes-input` and `#notation-notes-input` | Those inputs are gone. The shared optional form is the note surface. History still shows legacy session notes. |
| `tests/e2e/retention-ux-acceptance.spec.ts` | Direct `GET /tutorials` showed `#tutorials-screen` | `/tutorials` still serves the static course index. The SPA guides screen is reached from in-app Tutorials navigation, matching `tutorial.spec.ts`. Lesson 1 still opens from that course path. |
| `tests/e2e/retention-ux-acceptance.spec.ts` | After deleting the corrected success, History had no unsuccessful attempt | The combined journey still has the earlier miss. Delete removes the corrected row and leaves that miss, then account switch hides it from the next learner. |

## Schema

From `backend/`:

```sh
poetry run alembic upgrade head
poetry run alembic current
```

Head is `016`. The follow-up chain is `014` mail sequence → `015` `drill_feedback` → `016` nullable `memo_seconds`, `execution_seconds` and `comment` on `solve_attempts`.

`015` creates the owner-scoped feedback table. Existing session and notation notes stay on the original rows. `016` leaves old attempts readable with null metadata. Downgrade of `016` drops the three columns. Downgrade of `015` drops `drill_feedback` and keeps `014` tables.

SQLite coverage in `backend/tests/test_alembic_retention.py` still runs the original 007 → head round trip. Two new cases start at the `014` boundary: a fresh copy, and an upgraded copy seeded with 014 notes, attempts, measurements, goals and the learner row. Both downgrade to `014` and re-upgrade, asserting the prior rows survive and old attempts keep null timing fields.

PostgreSQL cases for the same 014 journeys are guarded by `TEST_DATABASE_URL`. They were skipped in this implement visit.

## Observed results

These commands completed successfully in this checkout on 29 December 2026:

- `npm run build`
- `node dist/tests/retention-trust.test.js`
- `node dist/tests/retention-activity.test.js`
- `node dist/tests/retention-metrics.test.js`
- `node dist/tests/retention-review.test.js`
- `node dist/tests/retention-attempts.test.js`
- `node dist/tests/retention-coach.test.js`
- `node dist/tests/retention-habits.test.js`
- `node dist/tests/retention-mail.test.js`
- `node dist/tests/retention-ux-feedback.test.js` — 10 passed
- `node dist/tests/retention-ux-physical-solve.test.js` — 8 passed
- `node dist/tests/retention-ux-guest-weekly.test.js`
- `backend` pytest for the full suite **without** `TEST_DATABASE_URL`: **201 passed**, **11 skipped**

The 11 skips are the PostgreSQL-only cases:

- `tests/test_alembic_attribution.py:20`
- `tests/test_alembic_leads.py:24`
- `tests/test_alembic_retention.py:361`
- `tests/test_alembic_retention.py:381`
- `tests/test_alembic_retention.py:402`
- `tests/test_alembic_retention.py:423`
- `tests/test_retention_coach.py:283`
- `tests/test_retention_habits.py:226`
- `tests/test_retention_mail.py:424`
- `tests/test_retention_ux_guest_weekly.py:210`
- `tests/test_retention_ux_physical_solve.py:306`

That skip is expected outside the final gate. It is not evidence that the Postgres round trip passed.

API origins remain `https://blindfoldcubing.com`, `https://www.blindfoldcubing.com`, `http://localhost:8000` and `http://localhost:3000`. The original verifier `workflows/retention/verify.mjs` was not modified.

### Browser and full gates not executed here

`python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/retention-ux-acceptance.spec.ts` could not bind a loopback port in this implement sandbox (`PermissionError: Operation not permitted`). No Playwright result was recorded for:

- `tests/e2e/retention-ux-acceptance.spec.ts`
- the prior follow-up journeys
- `tests/e2e/retention-acceptance.spec.ts`
- `tests/e2e/retention-attempts.spec.ts`
- `tests/e2e/retention-habits.spec.ts`
- the original full Chromium suite

`node workflows/retention-followup/verify.mjs acceptance` and `node workflows/retention/verify.mjs acceptance` were not run in this visit. Do not treat this note as a passed acceptance gate.

The combined browser file is present and uses `fake-account.ts`. It covers a new guest through grade and optional reflection, first-day visibility, a second local date with review, the earned calendar and registration invitation, import, keep-separate, the physical-solve activity, a miss and corrective plan, success, correction, delete, history and account switch. Companion cases cover 360px, desktop, keyboard, offline reload, duplicate save, course, the nine drills, smart-cube opt-in, statistics, mail preference and opt-out, the coaching switch, and later tracing-feedback edit from History.

### Repair after the first acceptance verify

The independent follow-up gate later ran the original acceptance verifier. Chromium failed two cases in `tests/e2e/retention-ux-acceptance.spec.ts`:

- `course, nine drills, smart-cube opt-in, stats, mail preferences and the coaching switch still work` expected `#tutorials-screen` after `page.goto('/tutorials')`. Direct `/tutorials` serves the static course index, as `tutorial.spec.ts` already requires.
- `a new guest can grade, reflect, earn weekly visibility, import, recover a solve miss, correct history and switch accounts` deleted the corrected success, then expected History to contain no unsuccessful attempt. The earlier miss with comment `lost the story` remains after that delete.

Those assertions were corrected to the existing course and journal contracts. This repair visit still could not bind the isolated browser helper (`PermissionError: Operation not permitted` on `127.0.0.1`). The repaired Playwright cases have not been re-executed here. Do not treat this note as a passed acceptance gate.

## Tracing history integration

Tracing grades auto-save without creating a session. History now lists those graded traces on `/stats`, including tracing-only learners, so optional feedback can be edited later without inventing a session. The result id is the practice activity id used when the form is first mounted. Notes stay text-rendered.

## Remaining manual checks

Keep these separate from the automated results above.

- Keyboard and 360 px / desktop journeys on a real browser, including reduced motion and long labels.
- Offline reload after the service worker has installed.
- Ordinary-cube confirmation on Lessons 6–8 and a real timed or untimed blind attempt.
- Live Firebase sign-in against a non-production project, still without production credentials.
- Observation of a mature baseline cohort before expanding coaching. Use the internal report.
- Confirm `MAIL_SEQUENCE_ENABLED` is unset or `false`. Dry-run only.
- Confirm `COACHING_ENABLED` can hide new surfaces without deleting stored plans or history.
- Run the independent acceptance gate, including disposable PostgreSQL and the full browser suite, before release.

## Rollback

Export any new tables you need before downgrading. Follow-up schema reversal, from `backend/`:

```sh
poetry run alembic downgrade 014
```

That drops `drill_feedback` and the three attempt metadata columns. Existing 014 notes, attempts, measurements, goals, users and mail tables remain. Re-upgrade with `poetry run alembic upgrade head`.

A full retention reversal still uses:

```sh
poetry run alembic downgrade 007
```

That drops tables from `016` through `008` and removes added columns. Leads, users, sessions and course progress remain.

A surface-only rollback does not need a schema downgrade:

- `COACHING_ENABLED=false` hides plans and checks.
- Unset or `false` `MAIL_SEQUENCE_ENABLED` stops sequence delivery.
- Learners can keep using the existing course, dashboard and manual drills if a new store is unavailable.

Pending retries after logout must not attach to the next account.
