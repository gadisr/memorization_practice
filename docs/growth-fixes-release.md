# Growth fixes release evidence

This note records Section 6 acceptance for the growth-fixes campaign. It is review evidence. A coding campaign does not authorize deployment, production mail, live Firebase sign-in, a live Tally submission, native share, Search Console access, Google Analytics changes, or a physical-cube check.

The work sits on the current learner-growth checkout, including uncommitted files from earlier campaign stages. Alembic head is `018`. Fresh home stays course-first. Treatment remains a reversible preview or local configuration. `home_config=split` stays off.

The independent command `node workflows/growth-fixes/verify.mjs acceptance` still has to repeat both probes, the PostgreSQL round trip, `npm test`, the backend suite, capture verification and the full browser suite.

## Changed files in this stage

- `tests/e2e/fix-acceptance.spec.ts`
- `docs/growth-fixes-release.md`

Earlier stages already fixed ordered reporting, home-variant attribution, result copy, the five-sticker intro and migration `018`. This stage adds the combined acceptance journey, viewport capture hooks and this rollout note.

## Previous verifier evidence

| Stage | Verify result |
| --- | --- |
| order | Independent `regression.py order` passed. Focused backend **62 passed**. |
| variants | Order and variants probes passed. Focused backend **75 passed**. Browser **24 passed**. |
| summaries | After two repairs, focused browser **54 passed**. `fix-summaries` unit tests passed. |
| intro | After two repairs, focused browser **52 passed**, including `growth-acceptance`, `ux-mobile` and `notation-input`. |
| migration | Focused backend **78 passed**. Isolated PostgreSQL 15 probe printed `fresh -> 017 -> 018 -> 017 -> 018 passed. Downgrade loses the three 018 fields.` |

Those counts describe the earlier independent gates. The final acceptance suite is still ahead.

## What the acceptance journey covers

`tests/e2e/fix-acceptance.spec.ts` uses intercepted analytics, Tally and first-party measurement. It covers:

- default control home and genuine `home_config=treatment`
- answering all five stickers, missing one sticker, one result summary, the returning first-day milestone, and a real second-day sticker review
- experiment capture on mocked `https://blindfoldcubing.com` and `https://www.blindfoldcubing.com`, with GA requests intercepted
- `home_preview` and the mocked preview host kept separate from that capture
- production API hosts mocked so the suite never calls live production
- 360×760 intro geometry for the highlighted sticker and input

When `FIX_CAPTURE_DIR` is set, the capture test writes viewport PNGs named `VIEW-WIDTH.png` for `intro`, `hint`, `result` and `returning` at `360` and `1440`. When the variable is absent, the same assertions still run and skip artifact writes.

## Reproducible checks

From the repository root:

```sh
npm test
```

From `backend/`, with the existing Python 3.12 environment:

```sh
FIREBASE_PROJECT_ID=test python -m pytest -q -rs
python ../workflows/growth-fixes/regression.py order
python ../workflows/growth-fixes/regression.py variants
```

Independent browser gate, when the helper can bind a loopback port:

```sh
CI=1 API_BASE_URL=http://localhost:8000/api/v1 python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/fix-acceptance.spec.ts
```

The final campaign gate is `node workflows/growth-fixes/verify.mjs acceptance`. That command is the browser retest and the capture check.

## Observed results on 30 December 2026

This coding visit observed:

- `npx tsc` — passed
- `npm test` — passed, including `test:fix-summaries` and `test:fix-intro`
- Independent `regression.py order` and `regression.py variants` — passed
- Focused backend pytest for order, variants, migration, growth reporting, growth journey and retention metrics — **78 passed**
- Full backend pytest without `TEST_DATABASE_URL` — **260 passed**, **11 skipped**
- Playwright listed **5** tests in `tests/e2e/fix-acceptance.spec.ts` and found no `skip`, `fixme` or `only`

The 11 backend skips are the existing `TEST_DATABASE_URL` PostgreSQL cases. Migration proof remains the isolated `postgres.py` round trip already recorded by the Section 5 gate.

This coding sandbox could not bind a loopback port or reach `127.0.0.1`:

```text
python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/fix-acceptance.spec.ts
PermissionError: [Errno 1] Operation not permitted
```

No `FIX_CAPTURE_DIR` PNG was written in this visit. The independent acceptance gate remains the browser retest.

## Viewport inspection

The learner-growth captures in `.attractor/growth-captures/run-3dV1n2` show the pre-fix UI that Sections 3 and 4 were required to change:

- Question 360 and 1440: stacked orientation, example and “first answer is the highlighted sticker” copy above the stickers
- Result 360 and 1440: `You missed … Review it tomorrow.`, a second `Next review 2026-06-11.` card, and `First set saved`
- Return 360 and 1440: **First learning day** in the practice card and again in the weekly card

Current source no longer renders that stack. The five-sticker intro keeps one highlighted-sticker prompt, collapsed `#notation-speffz-hint`, and orientation, configured example and Speffz rule inside that hint. Result copy lives in `#notation-result-summary` as score, misses and one `Next review` date. `#notation-review-outcome` is cleared. Returning home removes the first-day milestone from the practice card and leaves **First learning day** in the weekly section.

The focused intro and summaries browser gates already passed after those source changes. This visit could not recapture the four Section 6 views. The independent acceptance gate remains the visual retest.

## Skipped tests

Observed in this visit:

- Backend: 11 `TEST_DATABASE_URL` skips listed by pytest `-rs`
- Browser: not run, so Playwright skip counts were not remeasured. Earlier retention notes recorded two `navigation.spec.ts` skips.

Migration proof stays with the isolated `postgres.py` round trip.

## Residual risks

- `tests/e2e/fix-acceptance.spec.ts`, including mocked production-host capture, has not been executed in this sandbox
- Viewport PNGs for intro, hint, result and returning are still pending the independent gate
- The full Chromium suite after the growth-fixes source changes has not been rerun since the intro focused gate
- Hint expansion on 360×760 still depends on that browser pass
- Emulation is not a physical phone, VoiceOver, TalkBack or live production host

## Rollout

After an independent review, an operator can proceed in this order. This campaign itself stops before deploy:

1. Confirm telemetry isolation on local, IP, preview, staging, test, opt-out and `bld_internal_traffic` pages. Real GA loads only on HTTPS apex and www.
2. Keep the course-first home as the public default. Use `home_preview` for review. Leave `home_config=split` off.
3. Keep `TALLY_FORM_ID` empty until the owner publishes a reviewed form. Keep `MAIL_SEQUENCE_ENABLED` off unless a separate mail review says otherwise.
4. Apply `alembic upgrade head` only on the database an operator intends to change. Take a backup before any later `018` downgrade. See [docs/growth-fixes-migration.md](growth-fixes-migration.md).
5. Validate new learner cohorts on clean first-party data before any optional split. A later review decides any variant change.

## Rollback

Tracking and treatment roll back separately.

| Switch | How to turn it on | How to restore the previous default |
| --- | --- | --- |
| Internal traffic | Settings **Exclude this browser from analytics**, or `localStorage.bld_internal_traffic = '1'` | Settings **Include this browser in analytics**, or remove `bld_internal_traffic` |
| Measurement opt-out | Existing analytics-off preference, `bld_measurement_opt_out = '1'` | Clear that key. Practice history stays. |
| Treatment preview | `/?home_preview=treatment` does not persist | Leave the preview URL. Fresh home stays course-first. |
| Treatment config | Settings **Use the five-sticker introduction**, or `/?home_config=treatment` | Settings **Use the course-first home**, or `/?home_config=control` |
| Optional split | `/?home_config=split` after a separate review | `/?home_config=control` |

Schema reversal, from `backend/`, only if a later operator review requires it:

```sh
poetry run alembic downgrade 017
```

That drops `entry_source`, `attempt_id` and `variant` on `measurement_events`. Restore from backup if those values must return.
