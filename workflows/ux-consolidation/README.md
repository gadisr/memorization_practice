# UX consolidation campaign

Read [the implementation plan](../../docs/ux-consolidation.md). Run on the current retention checkout with feedback sharing and Algorithms installed, including local untracked files. The campaign has seven serial stages, a maximum of three repair visits per stage, a 14-hour overall cap and stop-on-failure. It does not publish, commit, start staging or change infrastructure. Keep the existing Cursor SDK configuration. Use Node, installed npm dependencies, Playwright Chromium, Python 3 and the existing backend Poetry environment.

## Run from the application root

```bash
cd ~/dev/bld-retention
CLI="$HOME/dev/attractor-cursor/packages/cli/dist/main.js"
DIR=workflows/ux-consolidation
FILE="$DIR/ux-consolidation.campaign.yaml"
node "$CLI" campaign validate "$FILE" &&
node "$DIR/verify.mjs" preflight &&
node "$CLI" campaign run "$FILE" --workspace "$PWD"
```

Preflight checks prerequisites, builds and runs the existing site health suite on an assigned loopback port. Leave the developer's server alone. No database server, production credentials, live Tally form or physical cube is required. Any PostgreSQL-only migration tests remain separate release checks on a disposable database. Do not point tests at staging or production.

## Test and artifact contract

Use the ID in each row verbatim. Every stage adds tests/e2e/ux-ID.spec.ts with meaningful, independent tests. Every stage except acceptance also adds src/tests/ux-ID.test.ts for logic or component contracts and registers test:ux-ID as tsc && node dist/tests/ux-ID.test.js in package.json. Append each to npm test using && npm run test:ux-ID. Reuse existing helpers. Run the focused suite and impacted regressions before handing off. Keep all earlier stages passing.

| Stage | ID | Key evidence |
| --- | --- | --- |
| 01 | home | Guest and account first paint, delayed auth, no image flash, course and lead links |
| 02 | entry | One activation to begin, no unintended starts, ten drill types, mock Bluetooth setup |
| 03 | mobile | Focus and measured visibility through progression, keyboard approximation, exit cleanup |
| 04 | results | Save once, retry, undo and owner isolation. Also add backend/tests/test_ux_results.py using isolated fixtures |
| 05 | sharing | One dialog and clean preview, native fallbacks, private note states, independent Tally configuration |
| 06 | progress | Grade and leave, reopen, reload, resolve pending or undone records, account switch and local day boundaries |
| 07 | acceptance | Full journeys, visual evidence and docs/ux-consolidation-release.md |

Use tests/e2e/fake-account.ts and public-api.ts where appropriate. Stub external services before navigation. No real emails, submissions, hardware permissions or postings. Run browser tests with the existing isolated helper. For example, after building:

```bash
CI=1 API_BASE_URL=http://localhost:8000/api/v1 python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/ux-home.spec.ts
node workflows/ux-consolidation/verify.mjs home
```

Update obsolete selectors in existing suites at the same time as each behavior change. Replace manual Save clicks with assertions that a single persisted record exists before continuing. Keep the tests meaningful and preserve all privacy, scoring, lesson, consent and attribution contracts. Do not loosen thresholds or remove coverage.

### Visual evidence

The acceptance gate supplies a new UX_CAPTURE_DIR for its dedicated run. In ux-acceptance.spec.ts capture real Playwright viewport screenshots with scale 'css', fullPage false, animations disabled, device scale 1 and deterministic test data. Capture each listed state at 360 × 760 and 1440 × 900. Name each file VIEW-WIDTH.png using new-home, return-home, daily, algorithm, active, result, share and history as VIEW. Example: result-360.png. Use the Daily drill preview for daily and the one-screen Algorithms setup for algorithm. Use a completed five-piece guest set with one wrong answer for result. Show the dialog open for share. Verify geometry and content before capture. When UX_CAPTURE_DIR is absent still run all assertions and omit artifact writes. Keep captures outside Git. For development use an isolated directory under .attractor/ux-captures and inspect images before writing the report. The gate checks that all 16 PNGs exist at the requested dimensions, then runs the complete browser suite. Geometry checks and human review determine visual quality.

## Recovery

Use `node "$CLI" campaign status --workspace "$PWD"` and `node "$CLI" campaign report CAMPAIGN_ID --workspace "$PWD"`. For an interrupted active run, use `node "$CLI" campaign resume CAMPAIGN_ID --workspace "$PWD"`. If a stage reaches terminal failure, inspect its gate evidence, correct the cause, and run its verifier again. For unfinished work run the corresponding numbered DOTs in order with `node "$CLI" run "$DIR/04-results.dot" --workspace "$PWD"` substituting the correct filename. Do not run competing campaigns on this checkout.
