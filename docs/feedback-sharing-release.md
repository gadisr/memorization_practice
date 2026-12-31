# Product feedback and sharing release

> Lesson-specific ratings and comments now use the first-party lesson feedback form. The earlier Yes/No lesson flow below is historical. General footer, settings and drill product feedback still use Tally. See [review instructions](lesson-feedback-review.md).

This note is the owner checklist for Tally product feedback. A coding campaign does not publish a form, deploy, commit or push. An empty `TALLY_FORM_ID` is the normal prelaunch state.

## Owner setup

1. In Tally, create one form titled **Help improve BlindfoldCubing**. Publish it for anonymous access.
2. Add categories: Bug, Feature request, Drill, Lesson and General. Add a comment field and a clearly labeled **Send** button.
3. Require comment text except when the hidden `helpful` value is `yes` or `no`. Test that conditional logic. A rating-only lesson submission must not depend on other mandatory questions.
4. Add hidden fields with these exact names. Omit a field when it is irrelevant. Treat every value as an untrusted hint, never as identity or authorization.
   - `placement` — `footer`, `settings`, `result` or `lesson`
   - `page` — `home`, `drill`, `history`, `tutorials`, `lesson`, `settings`, `playground` or `other`
   - `drill` — a known drill type from the current configuration
   - `lesson` — an integer from 1 through 10
   - `helpful` — `yes` or `no`
5. Add an optional **I'd like a reply** checkbox that reveals a required email input only when checked. Never prefill email.
6. Turn on Tally self-notifications to the verified owner inbox and a thank-you screen. Disable saved partial responses and unnecessary tracking. Do not add attachments in v1. Include a short warning against sending sensitive information.
7. Copy only the bare alphanumeric form ID, for example the last segment of the published `/r/` link. Do not paste a full URL, token or secret into the app.
8. After review, set `TALLY_FORM_ID` on the frontend container and restart it. Confirm an anonymous rating, an anonymous bug report, an opt-in reply and the owner notification before public rollout.

## Configuration

The frontend serves pages through `serve.py`. That process reads `TALLY_FORM_ID` and injects `window.TALLY_FORM_ID`. The Docker image default is empty. `docker-compose.yml` passes `${TALLY_FORM_ID:-}`.

Accept only a bare alphanumeric ID. Missing or invalid values hide the Tally controls and leave training, sharing rollback and private notes unchanged.

Example, after the owner has a reviewed form:

```sh
TALLY_FORM_ID=yourFormId docker compose up -d --build frontend
```

Do not put a real form ID, token or test identifier in the repository defaults.

## Cache refresh

HTML responses inject the current ID. After changing `TALLY_FORM_ID`, rebuild or restart the frontend so new documents receive the value. Hard-refresh the browser. Versioned CSS and scripts keep their existing `/v/<build>/` URLs. The service worker does not cache Tally. If a stale HTML document still shows the previous setting, reload once more after the frontend restart.

## Rollback

Unset `TALLY_FORM_ID` or set it to an empty value and restart the frontend. Product feedback controls disappear. Private drill notes, weekly practice, existing routes and analytics stay as they were. Sharing can be rolled back independently of this form ID. Remove the Share site and Share practice controls, or revert the native-share modules, without changing `TALLY_FORM_ID`.

## Implementation evidence for section 1

Touched files: `src/services/product-feedback.ts`, `src/ui/product-feedback.ts`, `src/app.ts`, `src/ui/lesson.ts`, `src/ui/renderer.ts`, `src/ui/tracing-renderer.ts`, `src/ui/smart-cube-renderer.ts`, `public/index.html`, `public/site.css`, `public/privacy.html`, `serve.py`, `frontend/Dockerfile`, `docker-compose.yml`, `nginx/nginx.conf`, `package.json`, `src/tests/feedback-sharing-tally.test.ts`, `tests/e2e/feedback-sharing-tally.spec.ts`, `docs/feedback-sharing-release.md`.

Automated checks in this implement visit: `npm run build`, `node dist/tests/feedback-sharing-tally.test.js`, plus the related suites `retention-ux-feedback`, `course-pages`, `drill-catalog` and `attribution`. Browser helper command for the independent gate:

```sh
CI=1 API_BASE_URL=http://localhost:8000/api/v1 python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/feedback-sharing-tally.spec.ts
```

## Remaining manual checks

- Create and review the live Tally form outside this checkout.
- Confirm owner notification on a real submission after publish.
- Keyboard-only and 360px layouts on a physical phone.
- iOS Safari and Android Chrome: form open, close, and return to training.
- Print the Speffz reference and confirm feedback chrome stays hidden.

## Implementation evidence for section 2

Touched files: `src/services/native-share.ts`, `src/ui/native-share.ts`, `src/app.ts`, `src/ui/renderer.ts`, `src/ui/tracing-renderer.ts`, `src/ui/smart-cube-renderer.ts`, `src/ui/color-memorization-renderer.ts`, `public/index.html`, `public/site.css`, `public/privacy.html`, `serve.py`, `package.json`, `src/tests/feedback-sharing-native.test.ts`, `tests/e2e/feedback-sharing-native.spec.ts`, `docs/feedback-sharing-release.md`.

Outbound links always use `https://blindfoldcubing.com/` with `utm_source=blindfoldcubing`, `utm_medium=share` and `utm_campaign=site` or `drill`. Footer sharing ignores the current query. Drill invitations use `drillHref` plus a validated count when one is present. Review queues, solve activities, scrambles, notes and session IDs are not copied.

Repair for section 2: the standalone preview check now reads the Share text field value, because Playwright text matching does not see textarea values. Hidden Share controls stay hidden when native APIs are missing, including against the dialog button `display` rule.

Automated checks in this implement visit: `npx tsc`, `node dist/tests/feedback-sharing-native.test.js`, `node dist/tests/feedback-sharing-tally.test.js`, plus `retention-ux-feedback`, `course-pages`, `drill-catalog` and `attribution`. Browser helper command for the independent gate:

```sh
CI=1 API_BASE_URL=http://localhost:8000/api/v1 python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/feedback-sharing-native.spec.ts
```

## Remaining manual checks for sharing

- iOS Safari share sheet: Share site, cancel, and return to training.
- Android Chrome share sheet: Share practice from a graded result, then open the copied guest link.
- Desktop browsers without `navigator.share`: Copy link, Copy text, and select the preview text.
- Denied clipboard permission: confirm the destination and text stay selectable.
- Offline footer share: dialog still shows the public URL and copy fallbacks.
- Keyboard-only and 360px layouts on a physical phone.

## Implementation evidence for section 3

Touched files: `src/services/result-card.ts`, `src/ui/result-card.ts`, `src/app.ts`, `src/ui/renderer.ts`, `src/ui/tracing-renderer.ts`, `src/ui/smart-cube-renderer.ts`, `src/ui/color-memorization-renderer.ts`, `public/index.html`, `public/site.css`, `public/privacy.html`, `package.json`, `src/tests/feedback-sharing-cards.test.ts`, `tests/e2e/feedback-sharing-cards.spec.ts`, `docs/feedback-sharing-release.md`.

Result cards use one allowlisted display model for the preview, PNG and copy. Square cards are 1080 × 1080 and story cards are 1080 × 1920. The download name is `blindfoldcubing-result.png`. Incomplete or unknown History rows get a practice invitation. Private notes, scrambles and session IDs stay off the card.

Automated checks in this implement visit: `npm run build`, `node dist/tests/feedback-sharing-cards.test.js`, plus `feedback-sharing-native`, `feedback-sharing-tally`, `retention-ux-feedback`, `course-pages`, `drill-catalog` and `attribution`. The browser helper could not bind a loopback port in this sandbox. The independent gate should run:

```sh
CI=1 API_BASE_URL=http://localhost:8000/api/v1 python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/feedback-sharing-cards.spec.ts
```

## Remaining manual checks for result cards

- iOS Safari: Share result from a graded drill, cancel, download PNG, and return to training.
- Android Chrome: share the PNG file, then open the downloaded image and confirm it names blindfoldcubing.com.
- Desktop browsers without file sharing: Square and Story previews, Download PNG, Copy text, and Copy link.
- Denied clipboard or share rejection: Download PNG and selectable text remain available.
- History after an account switch: the previous learner’s card is gone.
- Keyboard-only and 360px layouts on a physical phone.
- Smart-cube graded results on a real Bluetooth cube, since setup alone cannot produce a card.

## Attribution and analytics

Generated share links use only `utm_source=blindfoldcubing`, `utm_medium=share` and `utm_campaign=site` or `drill`. First-touch attribution still keeps the earliest allowlisted campaign. A later share landing does not replace paid or original source fields.

A valid inbound share campaign is recorded once per tab landing. The same tab can credit the first matching drill start and first graded completion for 30 minutes. Reloads and SPA remounts do not repeat that credit. Signing in, signing out or switching accounts clears the tab referral. If session storage is blocked, training still works and referral events are skipped.

Share and feedback analytics events are `product_feedback_opened`, `share_opened`, `share_action`, `shared_link_opened`, `referred_drill_started` and `referred_drill_completed`. Parameters stay on the fixed enums for placement, content kind, action, campaign and drill. Share-sheet resolution, copy and PNG download are separate actions. Existing analytics controls still apply. Scores, answers, notes, emails, identifiers and raw query strings stay out of those events.

## Independent rollback

Tally, native sharing and result cards can be withdrawn separately.

1. Unset `TALLY_FORM_ID` or set it empty and restart the frontend. Product feedback controls disappear. Sharing, result cards, private notes and training stay available.
2. To roll back sharing without touching Tally, remove the Share site and Share practice controls or revert `src/services/native-share.ts` and `src/ui/native-share.ts`. Leave `TALLY_FORM_ID` unchanged.
3. To roll back result cards, remove Share result or revert `src/services/result-card.ts` and `src/ui/result-card.ts`. Link sharing and Tally stay as they were.
4. Referral analytics can be disabled by reverting `src/services/share-referral.ts` and its call sites. Training, first-touch attribution and private comments stay intact.

After any rollback, hard-refresh so the versioned `/v/<build>/` assets and HTML match. The service worker does not cache Tally.

## Fallback

If `navigator.share` is missing, denied or cancelled, the dialog keeps Copy link, Copy text and selectable text. If file sharing is unavailable, Download PNG remains. If Tally is blocked or the browser is offline, the feedback dialog keeps Retry, Close and Open form in a new tab. Missing or invalid `TALLY_FORM_ID` hides only the Tally controls.

## Implementation evidence for section 4

Touched files: `src/services/share-referral.ts`, `src/app.ts`, `src/analytics-static.ts`, `src/ui/lesson.ts`, `src/ui/product-feedback.ts`, `src/ui/native-share.ts`, `src/ui/result-card.ts`, `src/ui/tracing-renderer.ts`, `src/ui/smart-cube-renderer.ts`, `public/privacy.html`, `package.json`, `src/tests/feedback-sharing-acceptance.test.ts`, `src/tests/fixtures/share-referral-malformed.json`, `tests/e2e/feedback-sharing-acceptance.spec.ts`, `docs/feedback-sharing-release.md`.

Automated checks in this implement visit: `npm run build`, `node dist/tests/feedback-sharing-acceptance.test.js`, plus `feedback-sharing-cards`, `feedback-sharing-native`, `feedback-sharing-tally`, `retention-ux-feedback`, `course-pages`, `drill-catalog`, `attribution`, `retention-metrics` and `retention-activity`. The browser helper could not bind a loopback port in this sandbox. The independent gate should run:

```sh
CI=1 API_BASE_URL=http://localhost:8000/api/v1 python3 workflows/retention/browser_gate.py --workers=1 tests/e2e/feedback-sharing-acceptance.spec.ts
```

## Remaining manual checks for acceptance

- Create and review the live Tally form outside this checkout, then confirm owner notification after publish.
- iOS Safari share sheet: Share site, Share practice, Share result, cancel, and return to training.
- Android Chrome share sheet: share a graded result, then open the copied guest link and start the drill.
- Desktop browsers without `navigator.share`: Copy link, Copy text, Download PNG, and select the preview text.
- Denied clipboard permission: confirm destination and text stay selectable.
- Offline footer share and a blocked Tally frame: fallbacks stay available and training still starts.
- Keyboard-only and 360px layouts on a physical phone.
- Print the Speffz reference and confirm feedback and share chrome stay hidden.
- Confirm privacy text on a production document after the next frontend restart.

These device, live-form and print checks were not run in this coding visit. No live Tally form is a normal prelaunch state.
