# Retention coaching campaign

Use this campaign to implement the [retention plan](../../docs/retention-habits-plan.md) in the current checkout. It uses explicit DOT files and the installed Attractor CLI. No task registry, global configuration edits or model overrides are needed.

## Prepare a clean checkout

Use a dedicated branch with this directory and the plan committed. From a local copy of the product repo, the following creates a separate checkout while the planning branch is available.

```sh
git fetch origin plan/retention-coach
git worktree add -b feat/retention-coach ../bld-retention FETCH_HEAD
cd ../bld-retention
git status --short
attractor campaign validate workflows/retention/retention.campaign.yaml
```

After the plan lands on main, use the same worktree command with the updated main ref. Use a clean checkout without production settings, service account files or database dumps. The retention verifier starts its own loopback server on a dynamically assigned port. You can leave another checkout running on port 3000. Use Node 22.13 or newer, Python 3.12, Poetry, the campaign-capable [attractor-cursor CLI](https://github.com/gadisr/attractor-cursor) and a local Docker daemon. Validate is offline. Live coding uses your configured Cursor credentials and incurs usage.

```sh
npm ci
npx playwright install chromium
(cd backend && poetry env use python3.12 && poetry install --no-root)
docker pull postgres:15-alpine
attractor doctor
```

## Run

From the product root, choose the full run or a single stage. The full run is sequential and uses the same checkout throughout. All edits remain available for review. There is no auto-commit, push, release, email delivery or hosted scheduler in the workflow.

```sh
attractor campaign run workflows/retention/retention.campaign.yaml --workspace "$PWD"
```

For a smaller first pass, run just the first workflow. Continue the next numbered files in order with the same syntax. A separate campaign run starts at the first item, so avoid starting both paths together.

```sh
attractor run workflows/retention/01-trust.dot --workspace "$PWD"
```

Use the ID printed at startup for status and reports. Resume interrupted or blocked runs against the same definition and checkout. A terminal failure needs diagnosis and a new run of the failed item followed by its successors.

```sh
attractor campaign status "$CAMPAIGN_ID" --workspace "$PWD"
attractor campaign report "$CAMPAIGN_ID" --workspace "$PWD"
attractor campaign resume "$CAMPAIGN_ID" --workspace "$PWD"
```

The 720-minute and 135-attempt limits are ceilings, not estimates. A verifier failure routes through at most two repairs. A failed item stops its dependents. Evidence and checkpoints live under the ignored `.attractor/` directory. Inspect the report, new untracked files and the cumulative diff before deciding what to commit. A push to main can deploy this product.

## Recover after a failed activity gate

Use this only in the original worktree with trust already successful and the activity changes still present. Leave the changes in place. The recovery campaign starts a new run with the activity verifier. It can repair failures twice, then continues through metrics and the remaining items on success. It never reruns the trust implementation. The original failed campaign remains available for inspection.

```sh
attractor campaign validate workflows/retention/from-activity.campaign.yaml
attractor campaign run workflows/retention/from-activity.campaign.yaml --workspace "$PWD"
```

If the CLI shortcut cannot find the Cursor sandbox helper, replace `attractor` with `node "$HOME/dev/attractor-cursor/packages/cli/dist/main.js"` for a clone at that path.

To run only the activity gate without invoking Cursor, use `node workflows/retention/verify.mjs activity`. To reproduce just the browser portion after building, use `python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/retention-activity.spec.ts`. The helper binds port zero on loopback, passes the actual URL to Playwright and keeps the server alive for the full test run. Playwright skips its own fixed-port launcher. The helper returns the test exit code and shuts down the server even on failure.

## Contract for each implementation item

The graph goal starts with the item ID. Read the corresponding sections in the plan and apply §7 throughout. Every implementation item from trust through mail adds both `src/tests/retention-<id>.test.ts` and `backend/tests/test_retention_<id>.py`. The compiled TypeScript test must run directly with Node and fail on broken assertions. Register it in npm test. Keep at least one non-database backend test per item, including service or payload behavior where the feature is mostly visual. Add the exact Playwright path `tests/e2e/retention-<id>.spec.ts` for every row marked Yes. Use the real local application with mocked external services. Never contact a real learner, sign into production or capture real account data.

| Order | ID | Scope | Playwright | Additional output |
| --- | --- | --- | --- | --- |
| 01 | trust | Date and comparison accuracy | No | Shared date examples |
| 02 | activity | Grade, course and milestone evidence | Yes | `backend/tests/test_alembic_retention.py` |
| 03 | metrics | Cohort reporting and fixtures | No | `docs/retention-measurement.md` |
| 04 | review | Spaced sticker practice | Yes | Deterministic scheduler |
| 05 | attempts | Journal, recovery, consistency | Yes | Lesson 9/10 integration |
| 06 | coach | Readiness, daily plan, resume | Yes | Reversible coach switch |
| 07 | habits | Weekly target, signup, challenge | Yes | Guest/signed-in parity |
| 08 | mail | Preferences and dry-run lifecycle | Yes | `docs/retention-mail.md` |
| 09 | acceptance | Cumulative review and journeys | Yes | `docs/retention-release.md` |

The acceptance item reuses prior unit suites, adds the combined journey and extends the migration test. Test the first release against fresh and upgraded data. The existing leads downgrade test assumes the latest revision created the leads table. Change that test to address the actual named migration and its parent before extending the chain. Preserve its assertions.

## Verification

Run a gate manually from the root after implementing its prerequisites, for example `node workflows/retention/verify.mjs review`. Gates intentionally fail on missing deliverables. Each runs a whitespace check, build, cumulative TypeScript tests, backend tests and relevant retention journeys. Earlier gates use no live database. Tests requiring PostgreSQL should use the existing TEST_DATABASE_URL skip convention. Document any unexpected skip as a blocker.

Acceptance runs the full npm and browser suites plus backend tests against a fresh local PostgreSQL 15 container with a random password and loopback port. It sets both Alembic and pytest connection variables to this container, never uses an existing database, and stops the container in a finally block. If interrupted externally, check for a leftover container named `retention-test-<uuid>` from this run. The image must already be local. No persistent host volume is mounted.

Use an isolated fixture to test orchestration itself. `ATTRACTOR_FAKE_CODERGEN=1` skips Cursor calls only. Tool nodes still run real commands and expect the implementation files. A simulated pass cannot certify product behavior.

**Release review.** Require a green final gate, meaningful assertions, zero unexpected skips, a reviewed migration rollback, manual checks with an ordinary cube and a documented baseline before rolling out the coach. Keep outbound email off until separately enabled. Defer tiers, population comparisons and leaderboards.
