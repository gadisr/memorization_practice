# Feedback and sharing campaign

Run this in the existing retention checkout with its working tree intact. Read [the plan](../../docs/feedback-sharing.md). The four items run serially with a gate after each item, up to three repair visits per item and a 480-minute overall limit. The campaign writes implementation and tests to the current checkout. It does not publish a form, deploy, commit or push.

## Run

Use the working local Cursor SDK and CLI configuration, installed project dependencies, Python 3 and Playwright Chromium. The repo's existing browser helper starts its own loopback server on an assigned port. No running API, Docker, live Tally form, social app or Bluetooth hardware is required. Apply the optional Algorithms patch before the campaign to include it in the observed drill registry.

```sh
cd ~/dev/bld-retention
CLI="$HOME/dev/attractor-cursor/packages/cli/dist/main.js"
DIR=workflows/feedback-sharing
FILE="$DIR/feedback-sharing.campaign.yaml"
node "$CLI" campaign validate "$FILE" &&
node "$DIR/verify.mjs" preflight &&
node "$CLI" campaign run "$FILE" --workspace "$PWD"
```

Preflight builds the app and runs the existing site health tests. Resolve existing failures before spending agent time. Keep the campaign ID. Use `node "$CLI" campaign status --workspace "$PWD"` and `node "$CLI" campaign report <id>` to inspect progress. For an interrupted active run use `node "$CLI" campaign resume <id> --workspace "$PWD"`. For a terminal failure, inspect the first failed gate, fix it and run its verifier. Run unfinished DOTs in order via `node "$CLI" run "$DIR/03-cards.dot" --workspace "$PWD"` with the appropriate file. Do not restart successful work or run concurrent campaigns on this tree.

## Test contract

For each stage ID create both src/tests/feedback-sharing-ID.test.ts and tests/e2e/feedback-sharing-ID.spec.ts, replacing ID with the exact lowercase name below. Add test:feedback-sharing-ID in package.json following the existing tsc and node pattern and append it to npm test with &&. Use meaningful assertions on production code and real UI. Run node workflows/feedback-sharing/verify.mjs ID for the cumulative gate. Keep prior contract tests passing.

| ID | Required checks |
| --- | --- |
| tally | Valid and missing config, safe URL fields, effective production CSP, disabled/offline/blocked frames, direct lesson and SPA entry, focus and route cleanup, zero initial requests and private note separation |
| native | Canonical public URLs, all supported counts, guest landing, native success, cancellation, denial, copy failure, accessible text fallback and unavailable browser APIs |
| cards | Every installed DrillType mapped or explicitly safe fallback, matching History and results, private sentinel exclusion, both decoded PNG dimensions, long names, skipped and untimed rows, stale renders, file share rejection and download |
| acceptance | Actual referral landing through grade, source preservation, expiry and deduplication, denied storage, cross-account reset, analytics allowlist, keyboard and mobile layouts, no live provider traffic and independent rollback |

Keep production defaults disabled for Tally. In tests supply a valid synthetic ID through intercepted configuration or response fixtures before document startup. Never add a URL override for the provider. Use Playwright route fulfillment for Tally, a local API fixture, synthetic account data and stubbed browser APIs. Block service workers in provider-interception tests and exercise offline behavior separately. Never post to a live form. Check standalone and SPA entry paths. Use the existing helper for narrow browser runs, for example:

```sh
CI=1 API_BASE_URL=http://localhost:8000/api/v1 python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/feedback-sharing-tally.spec.ts
```

At acceptance run all unit and browser tests. Document any external release checks in docs/feedback-sharing-release.md. No live form is a normal prelaunch state, not an implementation blocker.
