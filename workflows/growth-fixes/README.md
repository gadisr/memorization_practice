# Growth fixes

Apply this directory alone on the completed learner-growth checkout in ~/dev/bld-retention. Preserve every tracked and untracked change. Do not switch to the planning branch. No deployment, production access, external analytics, sign-in or live messages. Six serial stages with three repair visits per stage and a 12-hour cap. Both independent reporting probes are expected to fail before implementation.

## Run

Start Docker Desktop. The verifier accepts only the active local Unix socket context and the installed postgres:15-alpine image used by Compose. It ignores inherited database URLs, uses a unique temporary database on an assigned loopback port and removes only its own container. It does not run Compose. No existing Postgres instance or port 3000 is required.

```bash
cd ~/dev/bld-retention
CLI="$HOME/dev/attractor-cursor/packages/cli/dist/main.js"
D=workflows/growth-fixes
docker image inspect postgres:15-alpine >/dev/null 2>&1 || docker pull postgres:15-alpine
node "$CLI" campaign validate "$D/growth-fixes.campaign.yaml" &&
node "$D/verify.mjs" preflight &&
node "$CLI" campaign run "$D/growth-fixes.campaign.yaml" --workspace "$PWD"
```

Preflight checks source prerequisites, installed image, dependencies, build and Playwright. To repeat a single stage use node workflows/growth-fixes/verify.mjs ID. For an interrupted campaign use campaign resume with the actual campaign ID and workspace. For a terminal failure inspect campaign report and the verify logs first. Never raise limits or weaken assertions to force success.

## 1 order

In backend/src/services/growth_report.py fix _attempts, _build_funnel, _timing and any affected splits. Preserve _Owner and callable helper signatures used by regression.py and existing output keys. Share the same linkage and eligibility logic. Order by occurred_at in UTC, never arrival order. Handle equal timestamps deterministically using causal step order. Count only events at or after an eligible visit. Require start <= first submitted answer <= grade on the same owner and same nonempty attempt ID for ordered completion. Pick the earliest valid sequence even when duplicate, unmatched or earlier invalid events exist. Keep optional selection and distinguish automatic preselection from explicit choices. Count direct starts when no prior selection. Do not link across retries, cancellation boundaries or identity switches. Preserve unmatched diagnostics, deduplication and existing grade, discard and D1/D7 policies.

First-answer time must use the first valid linked answer after visit. Never clamp negative durations. Exclude pre-visit grades and unrelated date-only activity from precise 24-hour outcomes. Require a mature window and elapsed time from zero through 24 hours inclusive. Respect the existing as-of local end-of-day convention with DST, including unknown precision and pending counts. Test shuffled ingestion, reversed timestamps, duplicates, cancellation, different IDs, no visit, midnight, exactly 24h and one second later. Add backend/tests/test_fix_order.py with real fixtures and CLI-level assertions. Run the independent order probe.

## 2 variants

Fix _splits and associated report, frontend exposure capture and documentation. For eligible visitors assign the first valid visible home exposure at or after the visit, once per learner, with later outcomes on a valid attempt starting at or after exposure. Attribute the qualifying visit even when it precedes exposure. Count unique exposure, visit, start, first_answer and completion per arm and publish mature first completion within 24 hours of exposure with explicit numerator, denominator, pending and null rate when empty. No double attribution on revisit or crossover. No inferred exposure for catalog-only visitors. Keep global counts intact. Preserve privacy and owner-scoped guest/account import rules. Prevent QA preview, opt-out, internal traffic, hidden cards and delayed auth from contaminating the experiment. Review recordHomeExposure in src/services/journey.ts and its call in src/ui/daily-plan.ts, especially null owner and assignment persistence. Preserve the default course-first home and reversible local preview. Do not enable the split.

Add backend/tests/test_fix_variants.py and tests/e2e/fix-variants.spec.ts. Cover both arms, zero conversions, duplicate exposure, exposure after an earlier completion, invalid event order, no exposure, pending windows, repeat and changed owners, preview followed by a genuine eligible visit and offline synchronization. Confirm the real CLI output against hand-calculated expected values. Update docs/retention-measurement.md with exact eligibility definitions. Keep historic data gaps explicit.

## 3 summaries

Fix both repeated messages. Consolidate review copy from src/services/result-summary.ts, return-path.ts, daily-plan.ts and actual renderers into one visible message per result. Show score, misses and a single accurate next review time when known. Avoid repeating tomorrow in the header, Next review and First set saved. Preserve milestone, save status, undo, sharing, private note, review answers and Continue. Handle zero, one or many misses, pending sync, no due date, undo and grade-only cases. On returning home keep the first learning day milestone once in the weekly section. Remove overlap in Today's practice, retain the recommendation, one primary action, optional daily-plan link, guest storage notice and course access. Preserve opt-out, owner isolation and real second-day progress. Test both viewport sizes, guest and account, dates and visible semantics across containers. Avoid CSS-only suppression of duplicate strings.

## 4 intro

Simplify only the five-sticker introductory experience. Show one short instruction identifying the highlighted sticker, five-step progress and input. Keep orientation, a real example matching the configured scheme and the Speffz rule accessible in a single expandable hint. Remove the redundant initial instruction stack including Keep a steady cube orientation and The first answer is the highlighted sticker. Preserve non-color cues, accessible name, keyboard focus, native mobile input, submit and cancel. Keep the highlighted sticker and input visible together at 360x760 without overlay or unnecessary scrolling. Reduce the desktop gap without breaking other drills. Preserve custom letters and buffer exclusions, grading, first answer telemetry, one save, direct one-click entry and no timer on plain load. Test hint expansion/collapse, custom scheme, keyboard and a complete five-question run.

For each UX stage ID summaries and intro add src/tests/fix-ID.test.ts and tests/e2e/fix-ID.spec.ts, register test:fix-ID as tsc && node dist/tests/fix-ID.test.js and append it to npm test. Migrate obsolete copy assertions in the same stage while preserving equivalent journey coverage. For each browser test file in this campaign include meaningful assertions on rendered behavior.

## 5 migration

Inspect backend/alembic/versions/018_add_journey_measurement.py, existing retention Alembic tests and ORM. Verify the actual 017 to 018 change in the isolated database using the provided gate. Add backend/tests/test_fix_migration.py with a fast Alembic chain and schema contract check that runs without PostgreSQL. Keep 018 as the single head with 017 as parent. Do not revise published history or add unrelated revisions. Document the three nullable fields, row preservation, the destructive loss of these fields on downgrade and backup/restore requirements in docs/growth-fixes-migration.md. The mandatory tool probe runs independently. No external database URLs. If Docker is unavailable, report the blocker. Never substitute a SQLite result or fake success.

## 6 acceptance

Read previous verifier evidence. Add tests/e2e/fix-acceptance.spec.ts for control vs treatment, answering all five, a missed sticker, one result summary and returning first-day milestone, then a real second-day review. Verify experiment capture using mocked permitted hosts, separate from preview and production. Write genuine viewport PNGs to process.env.FIX_CAPTURE_DIR when defined for intro, hint, result and returning at 360x760 and 1440x900 named VIEW-WIDTH.png. Run assertions without captures too. Inspect captures, resolve regressions and document observed checks, skipped tests, residual risks and rollout in docs/growth-fixes-release.md. Do not claim final suite results before the gate finishes. The final gate repeats both independent probes, the real PostgreSQL round trip, all unit and backend suites, capture verification and the full browser suite. Unrelated optional skips do not count as migration proof.
