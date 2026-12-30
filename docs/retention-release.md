# Retention release evidence

This note maps the retention plan to tests, operator commands, rollout and reversal. It is release evidence for review. A coding campaign does not authorize deployment, production mail, or a public learner report.

The acceptance run on 29 December 2026 passed before the CORS follow-up below. Repeat the gate with the follow-up applied before release.

## Requirement map

| Plan | Requirement | Automated evidence | Operator command |
| --- | --- | --- | --- |
| §1 | Local-date metrics, mature cohorts, first-week fixture 2/3, D1 1/3, four-day 1/3 | `src/tests/retention-metrics.test.ts`, `backend/tests/test_retention_metrics.py`, `src/tests/fixtures/three-learner-cohort.json`, `docs/retention-measurement.md` | `python -m scripts.retention_report --as-of YYYY-MM-DD --cohort-from YYYY-MM-DD --cohort-to YYYY-MM-DD` from `backend/` |
| §1 | Calendar dates, DST, gap streaks, comparable ranks | `src/tests/retention-trust.test.ts`, `backend/tests/test_retention_trust.py`, `src/tests/fixtures/local-date-streaks.json` | `npm run test:retention-trust` |
| §2 | Zero streak after a gap; suppressed population claims; first-solve milestone not inferred from Lesson 9 | trust and activity suites; `tests/e2e/retention-activity.spec.ts` | `python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/retention-activity.spec.ts` |
| §3 | Shared daily plan on home and `/drill`, skip, two-minute option, lesson deep link, validated counts | `src/tests/retention-coach.test.ts`, `backend/tests/test_retention_coach.py`, `tests/e2e/retention-coach.spec.ts` | `npm run test:retention-coach` |
| §3 / §5 | A newly logged miss becomes the next plan step without rewriting completed steps | `prioritizeLoggedFailure` in `src/services/daily-plan.ts`; coach unit coverage; `tests/e2e/retention-acceptance.spec.ts` | reload home after logging a miss |
| §4 | Oriented sticker identity, due dates, eight-sticker mixed set, same set on the same date | `src/tests/retention-review.test.ts`, `backend/tests/test_retention_review.py`, `tests/e2e/retention-review.spec.ts` | `npm run test:retention-review` |
| §5 | Journal, ordinary-cube evidence, recovery hypotheses, correctable success | `src/tests/retention-attempts.test.ts`, `backend/tests/test_retention_attempts.py`, `tests/e2e/retention-attempts.spec.ts` | `npm run test:retention-attempts` |
| §6 | Weekly Monday–Sunday markers, earned registration, private challenge | `src/tests/retention-habits.test.ts`, `backend/tests/test_retention_habits.py`, `tests/e2e/retention-habits.spec.ts` | `npm run test:retention-habits` |
| §6 | Unchecked mail scopes, dry-run templates, sequence stays off | `src/tests/retention-mail.test.ts`, `backend/tests/test_retention_mail.py`, `tests/e2e/retention-mail.spec.ts`, `docs/retention-mail.md` | `python -m scripts.retention_mail --dry-run --as-of 2026-06-14T22:00:00Z --synthetic` |
| §7 | Guest and account isolation, confirmed course import, additive migrations 008–014, preserved 007 data | activity/habits journeys; `backend/tests/test_alembic_retention.py`; `backend/tests/test_alembic_leads.py` | see Migration below |
| §7 | Keyboard, 360 px, desktop, offline reload, duplicate save/import/attempt | `tests/e2e/retention-acceptance.spec.ts` plus coach offline and viewport cases | `python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/retention-acceptance.spec.ts` |
| §8 | Combined journey: guest practice → next-day review → sign-in import → failed attempt → corrective step → independent success → corrected entry → account switch | `tests/e2e/retention-acceptance.spec.ts` with `tests/e2e/fake-account.ts` | same browser helper |

Guest course import remains an explicit Import / Keep separate choice. Drill sessions, sticker reviews, journal rows and daily plans move on confirmed sign-in migration. Lessons and the first-solve milestone wait for Import. Mail preferences stay unchecked unless the learner opts in.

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
- `backend` pytest for `test_alembic_retention.py`, `test_alembic_leads.py` and `test_retention_*.py` **without** `TEST_DATABASE_URL`

SQLite coverage in `test_alembic_retention.py` upgrades 007 → 014, asserts the new tables, keeps seeded sessions, undated lessons and leads, downgrades to 007, then upgrades again. A second SQLite case starts from a stamped 007 schema with no learner rows and reaches head. The leads test still addresses revision `007` and parent `006`.

PostgreSQL cases in those files were skipped because `TEST_DATABASE_URL` was unset. That skip is expected outside the final gate. It is not evidence that the Postgres round trip passed.

A later acceptance tool gate recorded **45 passed** on the retention journeys, including the repaired keyboard and duplicate-action cases. The full Playwright suite then recorded **147 passed**, **7 failed**, **1 flaky** and **2 skipped**:

- lesson pages posted `/measurement/events`, and the versioned-script test treated that local API failure as a failed request
- `/stats` no longer shows the earned registration banner after one guest set, so the old `.registration-signup-btn` was missing; Login/Sign Up remains available
- site-health treated CORS blocks from origin `http://127.0.0.1:<port>` to `http://localhost:8000` as unexpected console errors

The next run used the navigation sign-in button, allowed arbitrary loopback origins, ignored failed API requests in the script test and filtered CORS errors in site health. On 29 December 2026, campaign `c-b7f1c9dd-52cf-47fe-8cfe-b6aa0bfbcddc`, acceptance visit 3, exited 0. The gate ran `npm test`, recorded 180 backend passes with disposable PostgreSQL 15, 45 retention browser passes and 155 passes with two skips in the full browser suite. The full suite includes the retention cases.

### CORS follow-up

The follow-up restores the original API origin allowlist and the failed-request and CORS checks. In the isolated static browser gate, the site-health and lesson script checks stub only the public coaching, population and measurement endpoints on localhost. The backend regression exercises the actual app with listed and unlisted origins. In an isolated checkout, 173 backend tests passed and seven PostgreSQL cases were skipped without `TEST_DATABASE_URL`. TypeScript and fixture checks passed. The previous acceptance result does not cover these changes.

Run `node workflows/retention/verify.mjs acceptance` again with the follow-up applied. Record the browser results and PostgreSQL migration round trips before release.

## Remaining manual checks

- Keyboard and 360 px / desktop journeys on a real browser, including reduced motion and long labels.
- Offline reload after the service worker has installed.
- Ordinary-cube confirmation on Lessons 6–8 and a real timed or untimed blind attempt.
- Live Firebase sign-in against a non-production project, still without production credentials.
- Observation of a mature baseline cohort **before** enabling coaching for everyone. Use the internal report; do not invent a public dashboard.
- Confirm `MAIL_SEQUENCE_ENABLED` is unset or `false` in every environment. Dry-run only.
- Confirm `COACHING_ENABLED` can hide new surfaces without deleting stored plans or history.

## Migration

From `backend/`, with `DATABASE_URL` pointing at the database to change:

```sh
poetry run alembic upgrade head
poetry run alembic current
```

Head is revision `014`. The chain is `007` leads → `008` practice activities → `009` measurement → `010` sticker review → `011` attempts → `012` daily plans → `013` weekly practice → `014` mail sequence.

Existing sessions, notation sessions, course progress and leads keep their rows. Historical lessons stay undated. New tables start empty.

Revisions `012` and `013` store JSON as PostgreSQL `JSONB` and SQLite `JSON`, so the local round-trip test can run the same files.

SQLite cannot run revision `001`. The local tests stamp `007` on a hand-built schema. PostgreSQL tests start from a real empty database.

## Baseline

Before expanding coaching:

1. Leave mail sequence off.
2. Deploy or enable measurement first if this release is split, as §8 asks.
3. Run the report for at least one fully observed cohort:

```sh
python -m scripts.retention_report --as-of 2026-12-28 --cohort-from 2026-12-21 --cohort-to 2026-12-27
```

4. Record numerator, denominator and share for first-week return, plus exclusions and coverage. Immature cohorts stay out. Zero eligible learners returns `insufficient data`.
5. Keep preexisting histories labeled first-observed and outside the new-learner baseline.
6. Annotate the release date. Do not claim causality at low volume.

The published fixture remains `src/tests/fixtures/three-learner-cohort.json`.

## Reversible rollout

Enable in this order, each independently reversible:

1. Trust and activity corrections. Old clients keep working; defaults stay safe.
2. Measurement ingest and the internal report. Guest practice still works with analytics off.
3. Sticker review, journal and daily plan. Set `COACHING_ENABLED=false` to hide coaching without dropping tables. The in-app switch is local and independent of mail.
4. Weekly practice, registration invitation and private challenge.
5. Mail preferences only. Keep `MAIL_SEQUENCE_ENABLED` off until a later decision.

Do not install a production timer, send sequence mail, or turn on population comparisons, tiers or leaderboards as part of this release.

## Rollback

Export any new tables you need before downgrading. Then, from `backend/`:

```sh
poetry run alembic downgrade 007
```

That drops retention tables from `014` through `008` and removes added columns (`client_session_id`, `withdrawn`, `coaching_enabled`, `email_verified`). Leads, users, sessions and course progress remain. Re-upgrade with `poetry run alembic upgrade head`.

A surface-only rollback does not need a schema downgrade:

- `COACHING_ENABLED=false` hides plans and checks.
- Unset or `false` `MAIL_SEQUENCE_ENABLED` stops sequence delivery. Preference rows and unsubscribe links stay.
- Learners can keep using the existing course, dashboard and manual drills if a new store is unavailable.

Pending retries after logout must not attach to the next account. After rollback, keep that isolation: do not replay guest stores into a different signed-in learner.

## Defaults that stay safe

- Coaching server flag defaults on; mail sequence defaults off.
- Sequence checkboxes start unchecked after registration, Google sign-in and Settings.
- Guest practice needs no account and no email.
- Optional smart-cube flows are never required.
- GA4 still receives only the existing coarse signals. Measurement stays first-party and omits emails, Firebase IDs, raw attempts and per-sticker history.
