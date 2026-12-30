# Learner growth campaign

Apply only the campaign files to the current retention worktree including local UX consolidation, feedback and Algorithm changes. A checkout of the planning branch alone lacks those changes. See [plan](../../docs/learner-growth.md). Seven sequential stages stop on failure. Each has at most three repair visits. The total budget is 16 hours. No deployment or changes to Google properties.

Run from ~/dev/bld-retention with installed dependencies and the existing Cursor configuration.

```bash
CLI="$HOME/dev/attractor-cursor/packages/cli/dist/main.js"
DIR=workflows/learner-growth
FILE="$DIR/learner-growth.campaign.yaml"
node "$CLI" campaign validate "$FILE" &&
node "$DIR/verify.mjs" preflight &&
node "$CLI" campaign run "$FILE" --workspace "$PWD"
```

Keep the campaign ID. For an interrupted running campaign use campaign resume ID --workspace "$PWD" with the same CLI. For a terminal failure read campaign report ID --workspace "$PWD" and the failing verify logs before retrying. After a fix rerun the matching gate with node workflows/learner-growth/verify.mjs ID. Never reset the checkout. The browser helper binds to an ephemeral loopback port.

## Required evidence

IDs in order are isolation, journey, reporting, firstdrill, landings, returnpath, acceptance. Add tests/e2e/growth-ID.spec.ts at every stage. Each non-final stage also adds src/tests/growth-ID.test.ts compiled by tsc and registers test:growth-ID as tsc && node dist/tests/growth-ID.test.js in package.json and appends && npm run test:growth-ID to npm test. Use real behavioral assertions. For reporting exercise the browser payload contract against the same fixture used by Python. Journey and reporting each add backend/tests/test_growth_ID.py. Run local focused tests before handing off.

Acceptance must write genuine Playwright viewport PNGs under process.env.GROWTH_CAPTURE_DIR when set. Capture control, treatment, question, result, guide and return at 360x760 and 1440x900 as VIEW-WIDTH.png. Test without the variable, too. Preserve the previous UX capture suite and default control. The final gate runs the complete npm, backend and browser suites. Report unavailable PostgreSQL or hardware coverage separately. Do not change tests to suppress failures.
