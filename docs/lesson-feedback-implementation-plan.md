# Lesson ratings and private feedback
Implementation handoff · 31 December 2026 · phases 1–4 · staging only

## Outcome and boundaries

A guest or signed-in learner can rate any of the ten lessons with one click and optionally explain their rating. A learner can also send a comment without a rating. An authorized reviewer can read, filter, summarize and export private responses by lesson and content revision. Keep next lesson, practice and completion available at every step.

Deliver a reviewed feature branch and PR to develop, then merge when checks pass and verify the deployed revision on https://staging.blindfoldcubing.com. Do not deploy main. Exclude public scores, email follow-ups, automated categorization, retention correlations and a full dashboard. Do not migrate old Yes/No responses to stars. Preserve private drill reflections, Tally for general product feedback, native sharing, learning progress and guest access.

## Start from the right tree

- Canonical repo is gadisr/memorization_practice, local path ~/dev/memorization_practice. Remote develop resolved to b1ae1cc7467c17723c37849cd035bae06573a419 during planning. Fetch and recheck before work. Start feat/lesson-feedback from current origin/develop in a clean worktree or writable clone. Verify the push remote with git remote -v. Never overwrite unrelated changes.
- The local preview is a different clone at /Users/gadisrebnik/Documents/Codex/2026-12-31/i-want-to-improve-lesson-1-3/lesson. Its origin points to the local repository. Branch lesson-1-three-edges ends at 2b2486a, based on 90a15eb (main). It lacks the staging workflow and eleven backend migrations that develop has. Do not merge the entire preview branch or main into develop.
- Feedback is the requested change. Keep the Lesson 1 rewrite independently reviewable. For a combined staging review, port only the net lesson edits from git diff 90a15eb..2b2486a -- public/intro.html public/course.css src/tests/course-pages.test.ts in a separate commit/PR. Preserve develop's head, scripts, navigation, growth and retention changes. Reconcile course tests, including both three- and five-edge solves. If the rewrite is outside the approved merge scope, run a local integration check against it and leave it separate. Record which Lesson 1 version actually reached staging.
- The local port 3817 preview previously served static lesson assets. It does not prove API persistence or staging deployment. Verify API and database separately.

## Existing integration points on develop

1. Use COURSE_LESSONS in src/services/learning-path.ts as the ten-page inventory. Resolve canonical paths using lessonNumberFromHref in src/services/product-feedback.ts. Do not infer identity from translated headings or accept arbitrary page URLs. Preserve existing analytics/progress numbering. Exclude gear, printable Speffz reference, redirects, tutorials, drills and admin.
2. Remove addLessonFeedback in src/ui/lesson.ts (the “This lesson is confusing” GA-only action). Retire mountLessonHelpful both there AND inside mountProductFeedback in src/ui/product-feedback.ts. Remove obsolete helper, imports, styles and Yes/No assertions after checking callers. Preserve general Tally entry points including footer, settings and results, and their privacy and fallback behavior. Do not let Tally availability or dismissal control ratings. Update docs/feedback-sharing.md and release notes to state that lesson-specific responses now stay first-party.
3. Mount one idempotent src/ui/lesson-feedback.ts component from lesson.ts. Place directly before [data-lead-capture][data-placement="lesson_end"], falling back to .lesson-nav, after learning content. Inspect actual order after lead capture, skill evidence, affiliate and first-solve mounts. Keep outside other forms, no-print, with styles scoped in public/course.css. Keep lessons 9 and 10 special actions and current course-progress handlers working.
4. The backend uses FastAPI, SQLAlchemy, Alembic, PostgreSQL and Firebase. Use existing API_V1_PREFIX (/api/v1), get_db, verified user dependencies and get_current_user for reviewers. The existing drill_feedback table is personal training data. Do not query it or reuse its sync/deletion behavior for product ratings.
5. src/services/api-client.ts statically imports auth. Keep guest lesson loads Firebase-free, as in src/services/leads-api.ts. Create a small feedback client with lazy signed-in auth. Use same-origin /api/v1 for deployed pages, a local-only API override or development proxy for local tests. Do not add a hard-coded production fallback. ops/staging/prepare.py rewrites specific source strings at build time. Check it still succeeds on a disposable archive.

## Experience and state model

One quiet inline section headed “How helpful was this lesson?” with five accessible stars, endpoint labels “Not helpful” and “Very helpful”, and a text action “Leave a comment”. State before selection that ratings save immediately and feedback is private to the team. No popup, sign-in gate, autofocus, toast overlay or navigation guard. Never preselect a new rating. Keep the primary next action visually dominant.

| Rating | Accessible label | Optional follow-up |
| --- | --- | --- |
| 1 | Not helpful | What made this lesson difficult to follow? |
| 2 | Slightly helpful | What was unclear or missing? |
| 3 | Somewhat helpful | What could we improve? |
| 4 | Helpful | What would make this lesson even better? |
| 5 | Very helpful | What helped you the most? |
| None | Comment only | What would you like us to know about this lesson? |

- Use a native radio group with a visible legend, keyboard arrows, focus ring, large touch areas, textual selected value and polite status region. Hover/focus previews never save. Selecting a star immediately queues a save and reveals optional details. Show “Saving…”, then “Rating saved” on acknowledgement. Never save typed text until explicit submission.
- For 1–3 show multi-select controls with stable codes confusing (Too complicated), examples (Missing examples), explanation (Unclear explanation), visuals (Confusing illustrations), pace (Too much information), technical (Technical issue), other (Other). Use checkboxes or aria-pressed buttons. Allow rating plus reasons with no comment. Hide and clear incompatible reasons when moving to 4–5. Preserve the draft across rating changes. Announce when previously saved reasons are cleared.
- Comment action opens the same area with no rating requirement. Trim outer whitespace, keep internal line breaks, count up to 300 Unicode code points consistently in JS and Python, show counter and inline error. No HTML rendering. Disable Send only for empty/unchanged/invalid details or pending detail submission. State “Please don’t include personal information.” Successful Send collapses to “Thanks for helping us improve this lesson” with Edit. Rating-only saves must not require Send.
- Restore persisted responses on revisit, offering Edit. Keep private text collapsed by default. On edit allow clearing a comment if a rating remains. Offer Remove feedback with explicit confirmation to clear the entire record, including comment-only responses. Never mark progress or trigger lesson_complete from the widget.
- Maintain saved snapshot, pending star value and unsent details separately. Serialize writes per response, coalescing rapid star changes to the last choice. Wait for initial read before writing. Queue Send after a pending star save. A late response cannot erase a newer draft. If comment save fails after star success, say “Rating saved. Your comment wasn’t sent. Retry.” On timeout or unknown outcome, re-read before retry. Preserve drafts in memory only. Navigation remains available. No background sending of free text.
- While offline, keep the lesson usable, show inline feedback unavailability, allow retry after reconnect and do not claim success. Handle 401, 409, 422, 429 and 5xx separately. Never silently fall back from a signed-in write to guest. Reset state on account change, discard stale responses, never show a previous account's feedback. Avoid loading an old comment into sight on a shared device.

## Phase 1 · persistence and core form

### Ownership

Use a verified account ID from get_optional_user when authenticated. Reject malformed/expired Authorization rather than treating it as absent. Guests use an opaque, server-generated random browser credential in an HttpOnly, SameSite=Lax cookie, Secure on HTTPS, host-only, scoped to the feedback API. Keep only its digest in the database. Set it on the first intentional guest interaction, before writing, and confirm the browser returns it. If cookies are blocked, explain the issue without losing the draft. Reads without a cookie should return empty, not create accounts. Use a small same-origin guest-session POST if needed. Use configured trusted origins for writes, credentials and JSON requests. Check actual local port origins and staging proxy behavior. Never use analytics client_id, URL parameters, an email or a caller-supplied user_id as ownership proof.

Guest uniqueness means one browser profile per version while the cookie survives. Clearing storage or changing device can produce another guest row. Treat signed-in and guest feedback as separate, with no automatic linking. Account takes precedence when both identities exist. Reuse the app's account-change checks and switch the visible response on sign-in/out. Do not store text, tokens or reasons in analytics, URLs or localStorage.

### Schema and migration

Add backend/src/models/lesson_feedback.py, schemas/lesson_feedback.py, repositories/lesson_feedback_repository.py and api/routes/lesson_feedback.py. Register model metadata and routers in the existing package exports, backend/alembic/env.py as needed and backend/src/main.py. Proposed migration 019_add_lesson_feedback after 018_add_journey_measurement. Confirm a single Alembic head immediately before implementation.

| Field | Contract |
| --- | --- |
| id | Server UUID primary key, no public lookup |
| lesson_id, lesson_version | Immutable canonical slug and positive integer content revision |
| user_id, guest_digest | Nullable UUID FK to users.id with deletion cascade, or digest. Exactly one set |
| rating | Nullable strict integer 1–5 |
| comment | Nullable plain text, normalized and trimmed, 1–300 characters when present |
| reasons | Non-null array of unique allowed codes, default empty, only with 1–3 stars |
| revision | Positive integer for concurrency control, unrelated to content version |
| created_at, updated_at | UTC timestamps, unchanged on identical retry |

Require rating or nonblank comment at API and database levels. Reject unknown fields, booleans as numbers, duplicates, unsupported versions, invalid characters and oversized payloads. Use two unique partial indexes on (lesson_id, lesson_version, user_id) and (lesson_id, lesson_version, guest_digest) for their respective owner types. Index review ordering by (updated_at, id) and lesson/version. Do not store raw IP, user agent, email, page URL or account display name. Use normal schema-relative tables so staging search_path applies. No data backfill. Update the explicit HEAD, CHAIN, HEAD_TABLES and any historical assertions in backend/tests/test_alembic_retention.py without changing old migration history.

### HTTP contract

All paths below start with /api/v1. Return Cache-Control: no-store for personal and reviewer data. Never accept owner fields from clients.

| Method and path | Semantics |
| --- | --- |
| POST /lessons/feedback/guest-session | Idempotently establish browser ownership on first guest action if missing |
| GET /lessons/{slug}/feedback/me?version=1 | Current owner's response and revision, or null. Never expose owner identifiers |
| PUT /lessons/{slug}/feedback | Full replacement of committed state with version, expected_revision, rating, comment, reasons. Create at revision 0, update with current revision |
| DELETE /lessons/{slug}/feedback?version=1 | Owner only, require matching revision via If-Match. Return 204 on success |
| GET /admin/lesson-feedback | Private filtered list with cursor pagination |
| GET /admin/lesson-feedback/summary | Private filtered counts and distributions |
| GET /admin/lesson-feedback/export.csv | Private filtered CSV across all matching pages |

Example first write: {"version":1,"expected_revision":0,"rating":3,"comment":null,"reasons":[]}
Example explicit Send: {"version":1,"expected_revision":1,"rating":3,"comment":"I lost track of the second edge.","reasons":["visuals"]}

A rating-only edit sends the last committed details, never a textarea draft. Use transactional insert/update plus unique constraints. Return canonical saved values, revision and whether the state changed. Identical retry is a no-op even when the client missed the response. On conflicting changes return 409, retain local draft and offer reload/review before replacing. Stale lesson versions must not overwrite newer ones. Return validation codes without echoing private input. Rate limit guest bootstrap and writes separately using the existing rate_limit.py pattern plus actor limits. Check trusted proxy handling before relying on client IP. Do not apply the default ten-per-hour budget indiscriminately across all lessons. Test 10 ratings plus 10 comments without throttling normal use.

## Phase 2 · follow-up and editing

Implement the adaptive prompts, optional reasons, character counter, comment-only flow, revisit, edit and removal states above. Keep feedback state independent of progress and marketing consent. Include friendly loading, retry, conflict and signed-out messages. Add a dedicated unit-tested state reducer or small controller for save ordering, identity generation and retry. Render dynamic text via textContent. Keep UI scoped under one mount with no global keyboard listeners. Check native browser back/forward cache restore and page revisits. Hide the block and any status messages in print.

Phase exit: a guest can rate, choose two reasons, type a draft, change stars, send, reload and edit. An account can retrieve the same response in a different browser. The browser never transmits a draft from a star click. Switching users cannot reveal or overwrite another person's response.

## Phase 3 · versions and measurements

Establish the lesson registry and v1 schema in phase 1. In this phase add compatibility checks, version bump instructions and analytics. Use stable slugs independent of page filenames, ordering and titles. Maintain an explicit versioned manifest accessible to both builds or generate one side from the other, with a CI parity check against COURSE_LESSONS and the backend image. Keep historical version labels queryable in the reviewer tools. One suggested initial registry follows.

| No. | Slug | Path |
| --- | --- | --- |
| 1 | how-it-works | /intro.html |
| 2 | letters | /lettering-system.html |
| 3 | tracing-edges | /guides/tracing-edges.html |
| 4 | tracing-corners | /guides/tracing-corners.html |
| 5 | memorization | /guides/improve-visualization-memory.html |
| 6 | executing-edges | /guides/solving-edges.html |
| 7 | executing-corners | /guides/solving-corners.html |
| 8 | parity | /guides/parity.html |
| 9 | first-blind-solve | /guides/first-blind-solve.html |
| 10 | practice-troubleshooting | /guides/practice-and-troubleshooting.html |

Default v1 for each lesson at first release. If Lesson 1 already collects feedback before the rewrite, give the rewrite v2. Do not invent historical v1 data. Bump only for meaningful instructional changes such as a replaced example, explanation, diagram or exercise. Copy fixes and shared CSS do not require a bump. New versions start unrated. Keep old responses accessible to authorized reviewers. If a cached page submits an outdated version, reject with a specific stale-version message and instruct refresh, never silently reattribute.

Use trackEvent from src/services/analytics.ts respecting existing environment and consent controls. Define a typed allowlist: numeric lesson number, stable lesson_id, lesson_version, rating when applicable, has_comment boolean and reason_count. No text, owner identifiers, row IDs, guest credentials or arbitrary exception data. Audit automatic CTA/form tracking and error logs too. Keep lesson_view and lesson_complete semantics intact.

| Event | Fire once when |
| --- | --- |
| lesson_feedback_view | At least half the compact prompt is visible for one second, once per page visit |
| lesson_rating_submitted | First non-null rating saved, including an existing comment-only row |
| lesson_rating_updated | Persisted rating changes from one value to another |
| lesson_feedback_submitted | Explicit Send saves a changed comment or reason selection, including a comment-only submission |

One action produces only its applicable events. No events on hover, rehydration, failed writes, identical retries or re-renders. An edit that auto-clears incompatible reasons does not count as Send. GA4 measures interactions. Use PostgreSQL for current response counts. Do not interpret the new series as equivalent to lesson_confusing or Tally Yes/No. Verify event payloads with spies or intercepted local calls. Staging intentionally disables GA4 in ops/staging/prepare.py. Keep it disabled.

## Phase 4 · private review and export

### Access and page

Provide an unlisted, noindex, no-store reviewer page, e.g. /admin/lesson-feedback.html, with no public navigation entry. Use a minimal shell without tracking or Tally. Verify serve.py, build/static routing and reverse proxy support for the path. No private data in the shell, bundle, page source, browser cache or service worker. Use the existing Firebase sign-in flow with an internal return path. After sign-in, check every admin API call against a server-only LESSON_FEEDBACK_REVIEWER_UIDS allowlist of verified Firebase UIDs, never emails or client role flags. Use a shared reviewer dependency. Return 401 for missing/invalid authorization, 403 for non-reviewers. An empty setting denies access. Do not reuse LEADS_EXPORT_TOKEN or expose a long-lived admin secret to JS. Clear results on sign-out. Fetch downloads using the same authenticated client and a short-lived Blob URL, then revoke it.

Add server setting to backend/src/core/config.py. Wire optional STAGE_LESSON_FEEDBACK_REVIEWER_UIDS through docker-compose.staging.yml and ops/staging/staging.env.example into the API only. Leave example blank. Owner must supply the actual reviewer UID from the staging Firebase project via the staging environment configuration, not the repository. If no UID is available, complete and test all other work, demonstrate rejection, and label authorized live review unverified. Never grant a test account review access by default. Document how to add/revoke and restart the API. Keep production configuration untouched in this delivery.

### Review workflow

Default to all ten lessons' current versions with newest submissions first. Show rating count, average, distribution 1–5, share of rated responses at 1–3, count with comment, reason counts and total responses. Average and low-rating percentage use non-null ratings only. Use a dash for zero rated rows. Include comment-only responses in total and comment counts. Count each reason once per response. Report current saved rows, not every prior edit. Distinguish no data from API failure.

Filters: lesson, current/all/specific version, star value or unrated, comment present, reason and UTC submission date range [from, to). Display creation and last-edit timestamps, title, version, rating, reasons and full text. Provide Clear filters, loading, empty and error/retry states. No email, identity or IP display. Use cursor pagination (50 rows, max 100) ordered by updated_at then id. Reset cursor on filter change. Use one validated filter/query builder for list, summary and CSV. Include zero-count lessons where applicable. This is a review table with summaries, no trend charts or correlation engine.

CSV columns: lesson_id, lesson_title, lesson_version, rating, reasons, comment, created_at_utc, updated_at_utc. Use a standard CSV writer with UTF-8, quoted cells, escaped quotes and preserved line breaks. Join fixed reason codes with a pipe. Leave absent values blank. Neutralize formula-like text including leading whitespace/control characters before =, +, -, @, tab or carriage return. Test in a spreadsheet reader and via parser round trip. Use a fixed safe filename plus UTC date. Export every filtered record, not only the current page. Stream bounded batches when needed. No export URL tokens. Do not log file contents. Document that exports contain private feedback and should be stored accordingly.

## Delivery order and checks

| Work package | Files and expected evidence |
| --- | --- |
| A. Baseline | Capture develop SHA, existing failing tests, branch diff, all ten canonical routes, existing Tally and course behavior. Identify any additional repo instructions |
| B. Persistence | Migration, registry, models, ownership, schemas, repository, API routes, limits, backend tests. Verify real PostgreSQL constraints, two-user isolation and migration chain |
| C. Shared UI | Component, API client, CSS, removal of competing prompts, prompts/reasons/edit/retry, tests and Tally documentation. One widget at each intended location |
| D. Measurement | Version tests, analytics adapter, consent and staging isolation checks. Capture sanitized test events |
| E. Reviewer tools | Auth dependency, settings, reviewer UI, filters, summaries, CSV, reviewer runbook and tests |
| F. Release | Review PR diff, run local checks and CI, merge only to develop, follow the actual deployment, smoke test and report evidence |

Keep each package independently reviewable. Backend contracts precede UI. Admin endpoints can reuse the repository once B is complete. Update package.json to include a targeted lesson-feedback test in the normal suite. Do not disable existing tests to turn CI green.

### Required checks

- Unit tests for state transitions, input boundaries (0/1/300/301 code points, emoji, whitespace), star keyboard interaction, low-to-high changes, double-click, stale reads, out-of-order writes, lost confirmation, 429, offline and sign-out. Verify no draft transmission by inspecting mocked request bodies.
- Test API against isolated PostgreSQL. Cover fresh and upgrade-from-018 migrations, one head, repeat upgrade, downgrade only in disposable data, partial indexes under simultaneous inserts, unauthorized reads/writes, invalid bearer never falling back to guest, malformed owner/version inputs, guest cookie separation, user deletion, stale revision and repeat writes. Validate staging search path and untouched public schema.
- Reviewer fixtures: one 2-star row with comment and two reasons, one 5-star rating only, one comment only. Expect 3 responses, 2 ratings, average 3.5, 50% low ratings and 2 comments. Add a historical version and a second lesson. Verify filters, pagination beyond 50, no cross-version leakage, CSV row counts, formulas, quotes, multiline, Unicode and safe rendering of HTML-like content. Test unauthorized list, summary and export separately.
- Browser tests: loop COURSE_LESSONS, check exactly one widget on all 10 direct URLs and refresh. Negative checks for gear, Speffz sheet and non-lessons. Validate layout at 320, 390, 768 and desktop widths, tab order, screen-reader labels, focus visibility, no horizontal overflow and print exclusion. Check guest requests load no Firebase bundle. Confirm a direct signed-in visit restores the right response. Test with Tally configured and disabled.
- Revisit src/tests/feedback-sharing-tally.test.ts, tests/e2e/feedback-sharing-tally.spec.ts, feedback-sharing acceptance, native sharing, growth isolation, course page, lead capture and retention UX tests. Replace only obsolete lesson-specific expectations. Preserve general Tally and private drill notes checks. Verify skill checks, lesson completion, next/previous navigation and lessons 9–10 first-solve controls. Confirm no PII or free text in event payloads, query strings, logs or error messages.
- Run from the develop-based working tree with dependencies installed. Use the repository's Playwright setup and disposable test database. Confirm any skipped PostgreSQL tests actually run against an isolated database before declaring the migration verified.

~~~sh
npm ci
npm run build
npm run test:course
npm run test:lesson-feedback
npm run test:feedback-sharing-tally
npm run test:feedback-sharing-acceptance
npm run test:retention-ux-feedback
npm test
npx playwright test tests/e2e/lesson-feedback.spec.ts tests/e2e/feedback-sharing-tally.spec.ts
(cd backend && poetry run alembic heads && poetry run pytest)
STAGE_REV=example docker compose --env-file ops/staging/staging.env.example -f docker-compose.staging.yml config --quiet
bash ops/staging/test-isolation.sh
git diff --check
~~~

The lesson-feedback script and spec above are deliverables to add. Follow docs/staging.md. The isolation script requires Docker. Extend its assertions for lesson_feedback. Never point local migrations or tests at the live database.

## Merge and staging verification

1. Fetch again, resolve develop changes, confirm no divergent migration heads, secrets, production config edits or unrelated content. PR base must be develop. Include test results and screenshots of default, low rating, comment-only, edit and reviewer states. Explain any pre-existing failures or blocked checks.
2. .github/workflows/deploy-staging.yml verifies Docker configuration and isolation on PRs. It does not substitute for running the application test suites. Merge after checks and repository requirements pass. A develop push triggers deployment. Do not merge into main, force-push, bypass branch protections or invoke production deployment.
3. Follow the workflow for the actual merge SHA to completion. ops/staging/deploy.sh archives committed code, prepares separate Firebase settings, migrates the bld_staging schema, starts the services and records current-revision. Staging and production share a PostgreSQL database with distinct roles and schemas. Verify deployed SHA via workflow and current-revision if access exists. Never recreate shared infrastructure.
4. On staging check all ten pages for one prompt, correct version and working navigation. Exercise a small set of clearly marked synthetic guest and authorized signed-in responses. Verify reload, edits, low-rating reasons, comment-only, unauthorized rejection and authorized reviewer export. Check requests remain on staging, use the staging Firebase project, and send no production GA4 hits or lesson-specific Tally submissions. Delete only the synthetic responses created for the smoke test. Record any unverified paths exactly.
5. If deployment fails, inspect the failed job and isolate code vs configuration. For an application regression, revert the feature on develop through the normal PR flow, leaving the additive table intact. Do not run a destructive downgrade on shared staging. For a reviewer access error, remove the allowlist and restart staging API before troubleshooting. Keep the deployment and data recovery steps in the operator runbook.
6. Return PR URL, merge SHA, staging workflow URL and result, staging lesson and reviewer links, tests executed, exact remaining blockers and whether the separate Lesson 1 rewrite was included. “Merged”, “deployed” and “verified” require separate evidence.

## Prompt for the implementation model

Implement phases 1–4 from this plan in gadisr/memorization_practice based on current origin/develop. Preserve unrelated changes and private drill feedback. Verify the application and database, open the PR against develop, merge when checks pass, monitor staging and verify it there. Keep the separate local Lesson 1 content rewrite independently reviewable. Do not deploy production. Report the real verification results and outstanding reviewer configuration without exposing secrets.
