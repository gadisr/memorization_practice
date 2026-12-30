# Retention UX follow-up campaign

This is incremental work on the completed retention implementation. Apply this package in the existing feat/retention-coach checkout, with all original changes (including uncommitted and untracked files) still there. The original nine-stage workflow is unchanged. Requirements are in ../../docs/retention-ux-followup.md and the amended original retention plan.

## Run from the product root

```sh
cd ~/dev/bld-retention
CLI="$HOME/dev/attractor-cursor/packages/cli/dist/main.js"
node "$CLI" campaign validate workflows/retention-followup/retention-followup.campaign.yaml
node "$CLI" campaign run workflows/retention-followup/retention-followup.campaign.yaml --workspace "$PWD"
```

Use the direct CLI path as above. Keep the Cursor local SDK installation/sandbox configuration that worked in the completed campaign. No new sandbox configuration, model override or global setting is needed. Node, Poetry, Chromium and the local postgres:15-alpine Docker image are prerequisites from the original successful run. The browser helper uses a randomly allocated loopback port and the final gate uses a disposable PostgreSQL container. No deployment or real mail. All changes remain in the current checkout for review.

Each item has an implement stage, independent verification and up to three bounded repair visits. Items run sequentially and stop on failure. The 480 minute/80 attempt limits are ceilings, not estimates. Interrupted runs can be resumed; a terminal failed campaign must be diagnosed and restarted at the failed item. Keep previous successful changes intact.

```sh
node "$CLI" campaign report "$CAMPAIGN_ID" --workspace "$PWD"
node "$CLI" campaign resume "$CAMPAIGN_ID" --workspace "$PWD"
```

For a terminal failure run the corresponding DOT alone, then the remaining numbered DOT files in sequence, or make a new suffix-only campaign with unchanged definitions and dependencies.

```sh
node "$CLI" run workflows/retention-followup/02-physical-solve.dot --workspace "$PWD"
```

## Verification contract

| Item | Unit test | Backend test | Browser test |
| --- | --- | --- | --- |
| feedback | src/tests/retention-ux-feedback.test.ts | backend/tests/test_retention_ux_feedback.py | tests/e2e/retention-ux-feedback.spec.ts |
| physical-solve | src/tests/retention-ux-physical-solve.test.ts | backend/tests/test_retention_ux_physical_solve.py | tests/e2e/retention-ux-physical-solve.spec.ts |
| guest-weekly | src/tests/retention-ux-guest-weekly.test.ts | backend/tests/test_retention_ux_guest_weekly.py | tests/e2e/retention-ux-guest-weekly.spec.ts |
| acceptance | cumulative | cumulative with PostgreSQL | tests/e2e/retention-ux-acceptance.spec.ts |

For each unit test, add test:retention-ux-<id> to package.json and npm test. Existing tests remain applicable; adjust deliberate changed presentation assumptions with equivalent coverage. Guest-weekly's backend regression should exercise existing account/guest habit and learning-date semantics (visibility itself is frontend-only). The narrow gate runs cumulative new and affected old suites. Final acceptance reuses the original proven gate, plus requires the new files and npm registration.

```sh
node workflows/retention-followup/verify.mjs feedback
node workflows/retention-followup/verify.mjs acceptance
```

After verification inspect docs/retention-ux-release.md, git diff and new files. Real Firebase, ordinary-cube practice and production baseline observations remain manual. Do not merge or deploy automatically.
