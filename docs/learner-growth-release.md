# Learner growth release evidence

This note records Section 7 acceptance for the learner-growth campaign. It is review evidence. A coding campaign does not authorize deployment, production mail, live Firebase sign-in, a live Tally submission, native share, Search Console access, Google Analytics changes, or a physical-cube check.

The work sits on the current retention checkout, including local UX consolidation, feedback sharing and Algorithms changes. Alembic head is `018`. Fresh home stays course-first. Treatment is a reversible preview or local configuration, not the default.

## Changed files in this stage

- `tests/e2e/growth-acceptance.spec.ts`
- `docs/learner-growth-release.md`
- `tests/e2e/retention-coach.spec.ts`

The first repair aligned the browser fixture reconciliation with the reporting contract, including mature D1/D7 pending counts. The second repair updated the History skill-check assertion to the collapsed unused-row contract already required by returnpath.

Earlier campaign stages already added isolation, journey, reporting, first-drill, landing and return-path behavior. This stage reuses that behavior and adds the combined acceptance journey plus this rollout note.

## What the acceptance journey covers

`tests/e2e/growth-acceptance.spec.ts` exercises a production-like mocked path with analytics hosts, Tally and first-party measurement intercepted. It covers:

- default control home and reversible treatment preview
- organic lesson entry through first answer, grade, reload, next-day miss review and weekly progress
- home treatment five-sticker start, one save, and returning weekly progress
- browser payload kinds reconciled with `src/tests/fixtures/growth-reporting.json`, including weekly `2/4` and drill return D1 `1/4` with one pending immature learner
- desktop `1440×900` and mobile `360×760` keyboard answers
- measurement opt-out with local practice still saved
- synthetic owner switch
- offline grade, local save and reload without a second write
- empty `TALLY_FORM_ID` hiding feedback
- denied native share and clipboard with a selectable fallback
- mocked GoCube setup without a phantom start, then an explicit start

When `GROWTH_CAPTURE_DIR` is set, the capture test writes viewport PNGs named `VIEW-WIDTH.png` for `control`, `treatment`, `question`, `result`, `guide` and `return` at `360` and `1440`. When the variable is absent, the same assertions run and skip artifact writes. The previous UX capture suite and `UX_CAPTURE_DIR` stay unchanged.

## Reproducible checks

From the repository root:

```sh
npx tsc
node dist/tests/growth-isolation.test.js
node dist/tests/growth-journey.test.js
node dist/tests/growth-reporting.test.js
node dist/tests/growth-firstdrill.test.js
node dist/tests/growth-landings.test.js
node dist/tests/growth-returnpath.test.js
node dist/tests/ux-home.test.js
node dist/tests/course-pages.test.js
node dist/tests/drill-catalog.test.js
node dist/tests/feedback-sharing-acceptance.test.js
node dist/tests/ux-results.test.js
```

From `backend/`, with the existing Poetry environment:

```sh
FIREBASE_PROJECT_ID=test poetry run python -m pytest -q -rs tests/test_growth_journey.py tests/test_growth_reporting.py tests/test_alembic_retention.py
```

Hand-calculated CLI sample, using a disposable SQLite file rather than a live database. Seed `src/tests/fixtures/growth-reporting.json` with the same helper as `backend/tests/test_growth_reporting.py`, then:

```sh
python -m scripts.retention_report --as-of 2026-12-28 --cohort-from 2026-12-21 --cohort-to 2026-12-28
```

Independent browser gate, when the helper can bind a loopback port:

```sh
CI=1 API_BASE_URL=http://localhost:8000/api/v1 python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/growth-acceptance.spec.ts
```

The final campaign gate is `node workflows/learner-growth/verify.mjs acceptance`. That command runs the complete npm, backend and browser suites. The independent verify visit ran that gate. This repair visit did not rerun it.

Local preview, without changing the default control:

```sh
python3 serve.py
# open http://localhost:3000/
# treatment preview: http://localhost:3000/?home_preview=treatment
# reversible config: http://localhost:3000/?home_config=treatment
# restore default:   http://localhost:3000/?home_config=control
```

Measurement dictionary, schemas and the query-to-URL matrix: [docs/retention-measurement.md](retention-measurement.md). Campaign plan: [docs/learner-growth.md](learner-growth.md).

## Observed results on 30 December 2026

First independent `node workflows/learner-growth/verify.mjs acceptance`:

- `npm test` — passed, including growth isolation through returnpath
- Backend pytest — **227 passed**, **11 skipped**. The skips are the existing `TEST_DATABASE_URL` PostgreSQL cases. They are not evidence that the Postgres round trip passed.
- Browser gate for `tests/e2e/growth-acceptance.spec.ts` — **10 passed**, **1 failed** on the D1 fixture assertion that omitted `pending: 1`

Second independent verify, after the D1 repair:

- `npm test` — passed
- Backend pytest — **227 passed**, **11 skipped**
- `growth-acceptance.spec.ts` — **11 passed**
- Viewport PNGs were written under `.attractor/growth-captures/run-luDc0x` as `VIEW-WIDTH.png` for the six views at 360×760 and 1440×900
- Full browser suite — **343 passed**, **2 skipped**, **1 failed**
- The failing test was `tests/e2e/retention-coach.spec.ts` `unknown skill evidence is available in history while home and drills stay focused`. It expected six History skill rows after a five-sticker letter set. The returnpath contract collapses unused skill rows, so History rendered the started letters row only.
- The two Playwright skips are the existing `navigation.spec.ts` cases.

Second repair-visit checks that could run in this coding sandbox:

- A short edge set still evaluates six skill checks, and `collapsedSkillChecks` keeps the started letters row only
- `npx tsc` — passed
- `node dist/tests/growth-returnpath.test.js`, `retention-coach.test.js` and `ux-progress.test.js` — passed
- The History assertion now expects one started letters row, hidden unused rows, collapsed details, and the same keyboard expand path
- Verify-run capture headers in `run-luDc0x` match 360×760 and 1440×900

This coding sandbox still cannot re-run the browser suite:

```text
python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/retention-coach.spec.ts
PermissionError: [Errno 1] Operation not permitted
```

Do not treat this repair visit as a passed post-fix full browser gate. The independent verify gate remains the browser retest.

## Viewport inspection

The second verify-run PNGs in `.attractor/growth-captures/run-luDc0x` show the previous default still in place and no new dominant action.

- Control 360 and 1440: course-first home, **Start the course**, quiet **Try today’s drill**, expanded course map
- Treatment 360 and 1440: **Try five stickers**, **Learn the method**, no account or smart cube required
- Question 360 and 1440: first of five stickers, orientation copy, optional Speffz hint, keyboard submit
- Result 360 and 1440: `4 / 5`, missed sticker named for tomorrow, **Continue**, **Practice again**, **Undo save**, share kept secondary
- Guide 360 and 1440: Letters lesson with the Speffz diagram on the page. The 360 capture is the top of that lesson; the diagram sits further down the same viewport flow
- Return 360 and 1440: **Today’s practice**, `1 missed edge sticker · 2 min`, **Start sticker review**, collapsed course map, weekly first-learning-day progress

## Sample anonymized CLI output

Seeded from `src/tests/fixtures/growth-reporting.json`. No learner keys, emails or answers are included.

```json
{
  "status": "ok",
  "growth": {
    "version": 1,
    "funnel": {
      "steps": {
        "visit": { "learners": 7 },
        "selection": { "learners": 4, "optional": true },
        "start": { "learners": 6 },
        "first_answer": { "learners": 5 },
        "completion": { "learners": 5 }
      },
      "direct_start": { "learners": 2 },
      "losses": {
        "visit_without_start": 1,
        "start_without_answer": 1,
        "answer_without_completion": 0
      },
      "attempts": 10,
      "cancellations": 1,
      "incomplete_attempts": 1
    },
    "weekly": {
      "week_start": "2026-12-21",
      "week_end": "2026-12-27",
      "two_day_learners": 2,
      "weekly_completers": 4,
      "share": 0.5
    },
    "drill_return": {
      "d1": { "numerator": 1, "denominator": 4, "share": 0.25, "pending": 1 },
      "d7": { "numerator": 0, "denominator": 4, "share": 0.0, "pending": 1 }
    },
    "timing": {
      "time_to_first_answer_seconds": { "median": 600, "count": 5 },
      "completion_within_24h": { "numerator": 4, "denominator": 6, "pending": 1 }
    }
  }
}
```

These counts match the fixture: visit `7`, optional selection `4`, start `6`, first answer `5`, completion `5`, direct starts `2`, weekly two-day completers `2/4`, drill D1 `1/4`, and one pending immature learner. They are a hand-calculated fixture, not a production cohort. The Dec 2–29 2026 GA4 host totals in the campaign plan remain a mixed, unfiltered baseline and must not be subtracted from this funnel.

## Rollback switches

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

That drops the journey columns on `measurement_events`. Existing v1 rows stay readable after the previous revision.

## Staged rollout checklist

Do not deploy from this campaign. After an independent review, an operator can proceed in this order:

1. Confirm telemetry isolation on local, IP, preview, staging, test, opt-out and `bld_internal_traffic` pages. Do not enable a split until production HTTPS apex and www are the only hosts that can emit real telemetry.
2. Annotate the Speffz snippet deploy separately from any later retention UX deploy. Reconcile `seo/speffz-search-snippets` commit `73551a964c62f96b470f2e068450176c60c896fe` exactly once.
3. After recrawl, compare matching full 28-day Search Console windows by query, URL, device and position. Do not combine partial periods. Do not sum URL impressions as distinct searches. Report clicks, impressions, CTR and uncertainty. Investigate irrelevant queries separately.
4. Treat 8% CTR and 500 weekly impressions as aspirations only.
5. Keep the course-first home as the public default. Use `home_preview` for review. Leave `home_config=split` off.
6. Validate new learner cohorts on clean first-party data before any optional split. Predefine a sample size from the observed clean baseline and the minimum meaningful effect. The mixed GA4 host totals are not that baseline.
7. Treat 100 genuine first completers as a learning milestone, not proof of a winner. Do not auto-promote a variant.
8. Keep `TALLY_FORM_ID` empty until the owner publishes a reviewed form. Keep `MAIL_SEQUENCE_ENABLED` off unless a separate mail review says otherwise.
9. No auto-promotion, release, external writes or deployment from this note.

## Limitations and manual device checks

Keep these separate from the automated results above. Emulation is not a physical phone, Bluetooth radio, native share sheet, or live form.

- Keyboard, 360 × 760 and desktop journeys on a physical phone or unsandboxed desktop browser
- Recapture of the six growth views after the History skill-check assertion update
- VoiceOver or TalkBack names and focus order
- iOS Safari and Android Chrome share, copy and download fallbacks
- Physical GoCube or GAN connection
- Live Firebase sign-in against a non-production project
- Owner-published Tally form, still without sending a campaign submission
- Disposable PostgreSQL migration round trip
- Live GA4 or Search Console comparison after a reviewed production deploy

Unavailable in this repair visit: loopback bind, Chromium launch, live database, physical devices and external analytics.
