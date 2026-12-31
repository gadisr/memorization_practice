# Product feedback and native sharing

> Lesson-specific ratings and comments now use the first-party lesson feedback form. The earlier Yes/No lesson flow below is historical. General footer, settings and drill product feedback still use Tally. See [review instructions](lesson-feedback-review.md).

This is the implementation plan for blindfoldcubing.com. It replaces the proposed eleven-stage product feedback and social sharing project. Existing private training notes and the retention campaigns stay intact.

## Decisions

- Use one public Tally form for product comments, bug reports, feature requests, drill suggestions and lesson feedback. Tally holds responses and emails the owner. No new feedback API, database, admin page, mail service or account requirement.
- Use the browser share sheet, copy and download. No social SDK, Sharer.js, floating widgets or platform-specific buttons. Keep one primary training action on each screen.
- Offer both features to guests and signed-in learners. No new backend, npm package, CDN, subscription, user profile or public result page. No automatic posts. Keep all existing routes, the shared header, the first-paint fix and offline training.
- Measure useful feedback and referred practice. Use Tally's response count for submissions. Compare share opens, share actions, referred visits and referred graded sets separately. Baseline the first 28 days before setting targets. Never label a returned share promise as a published post.

## 1. Tally feedback

Add quiet “Give feedback” text to the shared resource footer. Reuse the same dialog from Settings and a quiet “Give feedback on this drill” action on completed results. On course lessons, put “Was this lesson helpful?” with accessible Yes and No controls below the lesson. Both open the same form with the answer preselected as context. State that Send submits the answer. Closing never votes. A lesson rating may be sent without a comment. Keep previous, next and practice controls prominent. Do not add another top-level navigation destination.

In this checkout, public/index.html supplies the shared footer through serve.py. Inspect with_site_navigation, public/site.css, src/ui/lesson.ts, src/app.ts, src/ui/tracing-renderer.ts and src/ui/smart-cube-renderer.ts. Use one small reusable module and one dialog per document. Standalone pages must work on direct visits and reload without booting app.js or Firebase. Reuse the existing dark styles, keyboard focus indicators and 44px touch targets. Respect the printable reference. Keep messages, forms and keyboard shortcuts isolated from the active drill. No product prompts while solving, on abandoned attempts or in private comment fields. Existing src/ui/drill-feedback.ts stores personal learning reflections. Preserve its data, IDs, rendering and deletion semantics.

### Form contract and operator setup

1. Create one Tally form titled “Help improve BlindfoldCubing”. Publish for anonymous access. Offer Bug, Feature request, Drill, Lesson and General categories. Provide a comment field and a clearly labeled Send button. Require text except for a lesson rating. Test conditional logic with a hidden helpful value. For rating-only submissions avoid other mandatory questions.
2. Add hidden fields with these exact names. Omit irrelevant fields. They are untrusted hints, never identity or authorization.
   - placement — footer, settings, result or lesson
   - page — home, drill, history, tutorials, lesson, settings, playground or other
   - drill — a known DrillType from the current configuration
   - lesson — an integer from 1 through 10 derived from the course map
   - helpful — yes or no
3. Add an optional “I'd like a reply” checkbox. Reveal a required email input only when checked. Never prefill it. Configure Tally self notifications to the verified owner inbox and a thank-you screen. Disable saved partial responses and unnecessary tracking. No attachments in v1. Include a short warning against sending sensitive information.
4. Implement a single public TALLY_FORM_ID setting in the existing frontend deployment path. Document the precise configuration, cache refresh and rollback in docs/feedback-sharing-release.md. Accept only a bare alphanumeric form ID, e.g. the last segment of the published /r/ link. Default empty. Never include a real form, token, secret or test identifier as a production default. Missing or invalid ID hides only the Tally controls. Allow independent sharing rollback.
5. Only the owner publishes and enables the real form after review. The campaign uses fixtures and works without credentials. Check an anonymous rating, an anonymous bug report, an opt-in reply and owner notification before public rollout.

### Integration and privacy

Load nothing from Tally until explicit activation. Build a fixed-origin https://tally.so/embed/FORM_ID iframe using URL and URLSearchParams from scratch with only the fields above. Set referrerpolicy="no-referrer", a useful iframe title, responsive height and scrolling. Avoid automatic query forwarding from the standard embed script. Offer “Open form in a new tab” via https://tally.so/r/FORM_ID with the same allowlist, noreferrer and noopener. Never derive either URL from location.href. Show an offline message with Retry. Keep an escape route for blocked frames even if load fires. Avoid speculative preconnect, caching provider content or offline queues. Remove the iframe on close. Keep product data out of private notes and analytics.

Inspect nginx/nginx.conf and the effective response headers for both standalone and SPA documents, including location-level header inheritance. The repository CSP defaults to self. For the embed allow only self and https://tally.so in frame-src, retain frame-ancestors 'none' and avoid broadening script, connection or form destinations. Include a test that applies the production policy to a mocked Tally frame. Ensure the card preview uses a compatible canvas or data URL.

Use a native modal dialog or equivalent with focus management, Escape, return focus, scroll containment and SPA route cleanup. Do not inspect third-party responses or store message payloads. Use the Tally thank-you screen for success. Never infer submission from opening, iframe load, closing or a lesson vote click. Do not forward message events to analytics. Exclude all product actions on reset, login, registration, unsubscribe, error or token-bearing URLs. Preserve safe navigation and existing contact options. Update public/privacy.html with the provider, optional email, purpose and trigger.

## 2. Native link sharing

Add a quiet “Share site” footer action and a reusable dialog. Footer always shares https://blindfoldcubing.com/ with fixed site copy. Results share a practice invitation built from the actual drill registry and drillHref plus validated count where supported. Use the public HTTPS origin even on localhost. Never pass through the current URL, arbitrary activity, review queue, user identity, session ID, notes, source identifiers, private progress or exact scramble. If a configuration cannot safely be replayed, link to the closest public drill or /drill and use accurate text. Validate landing routes as a guest. A practice invitation offers the same kind of exercise, without promising identical randomized items. No sign-in, auto-start or Bluetooth request on arrival.

Show the text and destination before sharing. Feature detect navigator.share, navigator.canShare and clipboard methods. Invoke share from a fresh user gesture with prepared data. Support URL and text sharing, Copy link, Copy text and selectable text for denied clipboard access. Treat AbortError as cancellation. Keep fallbacks accessible after errors, offline or unsupported environments. Disable duplicate clicks during an operation. No automatic clipboard writes or new windows. Avoid social crawlers receiving personal stats through URLs.

## 3. Results and achievement cards

Add “Share result” as the secondary action at the final graded screen and in compatible History details. Keep Practice again or Next drill primary. Group the two quiet actions without moving private feedback into a public dialog. Discover the actual registered drills in src/config/drill-config.ts. Cover Flash Pairs, both notation drills including short sets and sticker review, both tracing drills, both memorization drills, Letter Execution, Blind Sequence and Algorithms if installed. Do not require the separate algorithm patch. Never offer a result before grading, during a retry in progress or for discarded practice.

Build one immutable, allowlisted display model per selected result. Use it for the preview, exported PNG and copy. Include the drill name, an honest score and only supported time or count fields. Use correct denominators and units for pairs, stickers, scrambles, letters and repetitions. Preserve retry, hint and untimed semantics. Omit absent, invalid or non-finite numbers. Do not infer personal bests, streaks, competitive rankings or successful physical solves. For Algorithms, identify a specific algorithm only for a uniform set. Separate mixed sets and exclude skipped or incorrect reps from best times. Never parse arbitrary notes. Unsupported or incomplete legacy history gets a plain drill invitation. Clear stale previews on result, route or account change.

Generate the card only on demand using Canvas, local safe logo assets, dark navy background, readable blue accents, large score, drill label and blindfoldcubing.com. Provide a square 1080 × 1080 and a story 1080 × 1920 layout. Wrap long labels, reserve safe margins and include selectable text equivalents. No network image renderer, uploads, external fonts required or permanent image storage. Prepare PNG File before the user taps share. Check canShare on the actual files and payload. Where file sharing is unavailable or rejected, retain Download PNG and text/link options. Release object URLs and handle failed or late encoding. Use a safe fixed filename. Protect against canvas contamination and stale renders. A standalone image must still identify the site.

## 4. Attribution, acceptance and release

Use the existing analytics and attribution helpers. Add only fixed utm_source=blindfoldcubing, utm_medium=share and utm_campaign=site or drill to generated links. Preserve existing first-touch attribution and test fresh and previously attributed visitors. Record a valid inbound campaign once per landing and track the first associated drill start and graded completion in the same tab. Correlate with the intended drill when present, expire after 30 minutes, clear on identity change and prevent repeat credit on rerenders or reload. If storage is unavailable training still works. Do not override paid or original campaign data.

Suggested event names are product_feedback_opened, share_opened, share_action, shared_link_opened, referred_drill_started and referred_drill_completed. Keep parameters bounded to fixed enums for placement, content kind, action and drill. Distinguish share-sheet resolution, copy and download initiation. Respect existing analytics controls. No personal values, answers, raw addresses, query strings, scores, error bodies, identifiers or free text in events. No duplicate events from SPA remounts. Keep retention grading and activity counts unchanged.

Test real navigation with mocked external services for guests and synthetic accounts at 360px and desktop. Exercise reload, account switch, offline mode, storage denial, slow or blocked third-party requests, native cancellation, denied clipboard, stale history, missing config, keyboard only and return to training. Verify no Tally network requests before clicking, no URL leakage and no CSS overflow. Include test fixtures for malformed parameters and a sample secret in an unrelated query. Confirm existing site links, weekly practice and private comments survive. Document manual iOS Safari and Android Chrome share-sheet checks, desktop fallback, Tally setup, privacy text, rollback and known limitations. Report unperformed checks clearly.

Defer social SDKs, dedicated voting boards, public profiles, identical-scramble challenges, milestone notifications and server-rendered Open Graph images until there is evidence of demand.

## Integration references

- [Tally embedding and parameter forwarding](https://tally.so/help/embed-your-form)
- [Tally hidden fields](https://tally.so/help/hidden-fields)
- [Web Share API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Share_API)
- [Checking file support](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/canShare)
