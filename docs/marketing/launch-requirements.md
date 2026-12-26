# blindfoldcubing.com: Marketing Launch Requirements

| | |
|---|---|
| **Status** | Draft for review |
| **Prepared** | 26 Dec 2026 (Asia/Jerusalem) |
| **Product** | blindfoldcubing.com: free 10-lesson beginner blindfold (3BLD) course plus drills, Old Pochmann with Speffz letters |
| **Repo** | `gadisr/memorization_practice`, `main` at `8b8d3829` (checked 26 Dec 2026) |
| **Inputs** | Marketing research brief and campaign tracking plan (26 Dec 2026), the repo source on `main`, the live site (re-checked 26 Dec 2026), and `gadisr/edge-proxy` (`master`) for production routing |
| **Scope** | Pre-launch analytics and SEO fixes, lead capture and launch assets, phased revenue channels, revenue tracking, and QA |

This document turns the research brief and the tracking plan into numbered, testable requirements. Every requirement names the files to change, what to change, and how to check it. Requirement IDs (`AN-1`, `SEO-3`, …) are stable and can be used as issue titles.

---

## 1. Goals, positioning and metrics

**Positioning (from the research brief):** *"From zero to your first blind solve, with practice built in."* Suggested message: *"Learn blindfold cubing step by step, and practise every step. Free, in your browser, no account."*

**Launch goal:** grow Weekly Activated Learners through organic channels first (SEO, YouTube, SpeedSolving, Reddit, Discord, short video), then turn on revenue in three phases: affiliate links, a paid digital product, and a Pro waitlist. The 10-lesson course and the core drills stay free.

**North Star:** Weekly Activated Learners (WAL), the distinct users who complete at least one drill (`training_session_complete`) in a calendar week. Once a revenue channel is live, add **weekly revenue (USD)** and **ROAS by channel** next to it.

**Revenue funnel:** visit → activated learner → `sign_up` → `affiliate_click` or `pricing_view` / `upgrade_click` → `begin_checkout` → `purchase` / `subscription_start` (or confirmed affiliate commission) → `subscription_renew`.

No traffic, ranking or conversion numbers are available for the site (no GA4, Search Console or database access during the audit). Record a 2–4 week baseline in the campaign tracker before the first campaign post.

---

## 2. Current state (verified against the code and the live site)

### 2.1 Architecture that affects these requirements

| Area | Where | Notes |
|---|---|---|
| Static pages and SPA shell | `public/` | SPA shell `public/index.html` serves `/`, `/drill`, `/stats`, `/tutorials`, `/playground`, `/settings`. Course lessons are static HTML in `public/` and `public/guides/`. |
| Static file server | `serve.py` (frontend container, port 3000) | Falls back to `public/index.html` with **HTTP 200** for any unknown path that is not a static file extension (`serve.py` lines 175–180). |
| Production edge | **`gadisr/edge-proxy`**, `nginx/conf.d/memorization-practice.conf` | Production uses the shared edge proxy (container `edge-nginx`) on ports 80/443. `.github/workflows/deploy.yml` says it does not start this repo's nginx. |
| Repo nginx (not production) | `nginx/nginx.conf` | Used only by `docker-compose.prod.yml`. Its HTTPS server also lists both `blindfoldcubing.com` and `www.blindfoldcubing.com` without redirecting. |
| Analytics wrapper | `src/services/analytics.ts` | `trackPageView`, `trackEvent`, `setUserId`. GA4 measurement ID `G-0S54NJRN55`. |
| SPA router | `src/services/router.ts` | `init()` rewrites `?route=` URLs and drops the query string. |
| Auth | `src/services/auth-service.ts` (Firebase), `backend/src/core/auth.py` | The backend creates the `users` row on the user's first authenticated API call. |
| Backend | `backend/` (FastAPI, `/api/v1`), PostgreSQL, Alembic | Current Alembic head: `005` (`backend/alembic/versions/005_add_course_progress.py`). Tables: `users`, `sessions`, `notation_sessions`, `course_progress`. |
| Tests | `npm test` (unit, including `src/tests/course-pages.test.ts` for static pages), `npm run test:e2e` (Playwright, `tests/e2e/`, config `playwright.config.ts`) | |

### 2.2 Findings

| # | Finding | Evidence | Requirement |
|---|---|---|---|
| 1 | `/features.html` and `/tutorials.html` load GA4 with `send_page_view: false` and load no script that sends `page_view`. | `public/features.html` lines 93–101, `public/tutorials.html` lines 94–102; neither loads an app module. | AN-1 |
| 2 | **Also missing page views:** `/privacy.html` has no GA tag at all, and `/guides/progress-tracking.html` loads GA4 with `send_page_view: false` but no app module. `/guides/speffz-notation.html` loads `lesson.js`, but `trackLessonPage()` in `src/ui/lesson.ts` returns early when the page has no "Lesson N of 10" label (the Speffz sheet says "Reference"), so it never sends `page_view`. | `public/privacy.html`; `public/guides/progress-tracking.html` lines 110–118; `src/ui/lesson.ts` `trackLessonPage()`. | AN-1 |
| 3 | The SPA shell loads the GA4 snippet twice. | `public/index.html` lines 172–181 (`<head>`) and 1002–1011 (before `</body>`). | AN-2 |
| 4 | SPA route changes send no `page_view`. | `src/app.ts` line 158 sends one `page_view` on load; `router.navigate()` and `popstate` do not send any. | AN-3 |
| 5 | New accounts are logged as `user_sign_in`. | `src/services/auth-service.ts`: `signUpWithEmailAndPassword()` and `signInWithGoogle()` both fire `user_sign_in`. | AN-4 |
| 6 | GA4 `user_id` is truncated to 8 characters plus `"..."`. | `src/services/analytics.ts` `setUserId()`. | AN-5 |
| 7 | `index.html?route=...` links lose the query string, including UTMs. | `src/services/router.ts` `init()`: `history.replaceState({}, '', normalizedRoute)`. Links exist in `public/features.html`, `public/tutorials.html` (plus a small script that rebuilds `index.html?route=` links), `public/privacy.html`, `public/login.html`, `public/register.html`, `public/reset-password.html`, `public/guides/progress-tracking.html`. | AN-6 |
| 8 | `https://www.blindfoldcubing.com/` returns 200 instead of a 301 to the apex. HTTP already 301s to the apex. | Live check 26 Dec 2026; `gadisr/edge-proxy` `nginx/conf.d/memorization-practice.conf` HTTPS server. | AN-7 |
| 9 | No CTA, onboarding or first-touch attribution tracking; no attribution stored on accounts. | `src/onboarding/onboarding-app.ts` sends only a page view; `users` has no attribution columns. | AN-8, AN-9, AN-10 |
| 10 | Share image: the homepage and course pages use `/og-image.svg`, which social platforms do not render. **Update:** `/og-image.jpg` now returns **200** on the live site and is a 1200×630 JPEG (the earlier audit saw a 404). `/features.html`, `/tutorials.html`, `/guides/improve-visualization-memory.html` and `/guides/progress-tracking.html` already use it. | `public/og-image.jpg`, `public/og-image.svg`; live `GET /og-image.jpg` → 200 `image/jpeg`. | SEO-1 |
| 11 | Homepage title targets trainers, not beginners: "Blindfold Cubing Training - Practice Memory & Visualization". Lesson titles are "Letters - Blindfold Course, Lesson 2" and similar. | `public/index.html` line 68 and lesson `<title>` tags. | SEO-2, SEO-3 |
| 12 | Below the hero, the homepage shows "What This Platform Offers" feature cards, not the course. The "New here? Start with lesson 2: Letters" hint is on the drill picker (`#setup-screen`, route `/drill`), not on the homepage. | `public/index.html` lines 265–298 and line 318. | SEO-4 |
| 13 | `/drill`, `/stats`, `/tutorials`, `/playground` are in the sitemap and return the homepage HTML with canonical `/`. | `public/sitemap.xml`. | SEO-5 |
| 14 | Unknown URLs return 200 with the homepage (soft 404). | Live `GET /nonexistent-page-xyz` → 200; `serve.py` lines 175–180. | SEO-6 |
| 15 | No email capture, no social proof, no revenue channel. | Live pages and repo; `/api/v1/stats/population` is public but returns averages, not counts. | LC-1, SP-1, AF-1 … PRO-3 |

---

## 3. Phases and priority

| Phase | Meaning | Exit condition |
|---|---|---|
| **P0 Pre-Launch** | Must ship before any campaign link is posted. | All P0 acceptance criteria pass on production (section 9). |
| **P1 Launch & Revenue v1** | Organic launch wave, lead capture, affiliate revenue. | Launch posts live with tracked links; affiliate links disclosed and tracked. |
| **P2 Growth & Revenue v2** | Paid digital product, Pro waitlist, later subscriptions. | Checkout and webhook revenue tracking verified with a test purchase. |

Suggested order inside P0: AN-1 … AN-7 and SEO-1 … SEO-6 first (they fix broken measurement and previews), then AN-8 … AN-10.

---

## 4. P0: Analytics and UTM tracking fixes

### AN-1: Send GA4 page views on every static page that misses them (P0 Pre-Launch)

**Files:** `public/features.html`, `public/tutorials.html`, `public/privacy.html`, `public/guides/progress-tracking.html`, `public/guides/speffz-notation.html`, `src/ui/lesson.ts`.

**Implementation**
- Add one shared static script, `public/analytics-static.js` (or `src/analytics-static.ts` compiled to `dist/`), that calls `gtag('event', 'page_view', { page_path: location.pathname, page_title: document.title })`. Load it on `features.html`, `tutorials.html`, `privacy.html` and `guides/progress-tracking.html`.
- `privacy.html` has no GA tag. Add the same gtag snippet the other static pages use (`send_page_view: false`) plus the shared script.
- `guides/speffz-notation.html`: in `trackLessonPage()` (`src/ui/lesson.ts`), send `trackPageView(window.location.pathname, document.title)` even when `currentLessonNumber()` is `null`, and only send `lesson_view` when a lesson number exists. Check that no other reference page double-counts.
- Keep `send_page_view: false` in the inline config so pages that already send a manual `page_view` do not double-count.

**Acceptance criteria**
- Loading each of `/features.html`, `/tutorials.html`, `/privacy.html`, `/guides/progress-tracking.html` and `/guides/speffz-notation.html` sends exactly one `page_view` in GA4 DebugView, with the correct `page_path`.
- `/intro.html` and the numbered lessons still send exactly one `page_view` and one `lesson_view`.
- A visit to `/features.html?utm_source=test&utm_medium=qa&utm_campaign=tracking-check` appears in GA4 with session source `test`.

### AN-2: Remove the duplicate GA4 snippet on the SPA shell (P0 Pre-Launch)

**File:** `public/index.html`.

**Implementation:** Keep the snippet in `<head>` (lines 172–181). Delete the second copy before `</body>` (lines 1002–1011, comment "Google Analytics - moved to end for non-blocking"). `gtag/js` is already `async`.

**Acceptance criteria**
- The served HTML for `/`, `/drill` and `/stats` contains exactly one `googletagmanager.com/gtag/js?id=G-0S54NJRN55` tag and one `gtag('config'` call.
- One `page_view` per load in DebugView.

### AN-3: Send `page_view` on SPA route changes (P0 Pre-Launch)

**Files:** `src/services/router.ts`, `src/app.ts`, `src/services/analytics.ts`.

**Implementation**
- Add an optional route-change listener to the router (for example `router.onRouteChange(cb)`) that fires from `handleRouteChange()` after the route is resolved, including `popstate` back/forward navigation.
- In `src/app.ts`, register a listener that sends `trackPageView` with `page_path` = the new route and `page_location` = `location.href`. Skip the first call if it is the same route already sent on load (line 158), so the landing page is not counted twice.
- `trackPageView` should include `page_location`.
- In GA4 Admin, keep enhanced measurement's "page changes based on browser history events" **off**, so history changes are not counted twice.

**Acceptance criteria**
- Starting at `/` and clicking Drills → History → Tutorials → Playground → Home sends one `page_view` per screen, with `page_path` `/drill`, `/stats`, `/tutorials`, `/playground`, `/`.
- Browser Back and Forward each send one `page_view`.
- The initial load sends exactly one `page_view`.

### AN-4: Fire a distinct `sign_up` event for new accounts (P0 Pre-Launch)

**Files:** `src/services/auth-service.ts`; callers in `src/auth-pages.ts` and `src/ui/auth-ui.ts` only if needed.

**Implementation**
- `signUpWithEmailAndPassword()`: send `sign_up` with `method: 'email'` instead of `user_sign_in`.
- `signInWithGoogle()`: import `getAdditionalUserInfo` from `firebase/auth`; if `getAdditionalUserInfo(result)?.isNewUser` is `true`, send `sign_up` with `method: 'google'`, otherwise send `user_sign_in`.
- `signInWithEmailAndPassword()`: keep `user_sign_in`.
- Add `had_guest_sessions` (boolean) and, once AN-10 is done, `first_utm_source` and `first_utm_campaign` to `sign_up`.
- Mark `sign_up` as a GA4 key event.

**Acceptance criteria**
- Creating a new email account sends `sign_up` and no `user_sign_in`.
- A first Google sign-in sends `sign_up`; later Google sign-ins send `user_sign_in`.
- Returning email login sends `user_sign_in` only.

### AN-5: Stop truncating the GA4 user ID (P0 Pre-Launch)

**File:** `src/services/analytics.ts` (`setUserId()`).

**Implementation:** Send the full opaque Firebase UID (`window.gtag('set', 'user_id', userId)`). Do not hash or shorten it. If a privacy review decides not to send a user ID, remove the `user_id` call entirely and record that decision in `public/privacy.html`. Never send email addresses or names.

**Acceptance criteria**
- For a signed-in user, the `user_id` sent to GA4 equals the full Firebase UID (28 characters for Firebase UIDs) and contains no `"..."`.
- After sign-out, `user_id` is cleared (`null`).

### AN-6: Preserve query parameters on `?route=` links and move internal links to clean paths (P0 Pre-Launch)

**Files:** `src/services/router.ts` (`init()`); `public/features.html`, `public/tutorials.html`, `public/privacy.html`, `public/login.html`, `public/register.html`, `public/reset-password.html`, `public/guides/progress-tracking.html`.

**Implementation**
1. In `router.init()`, when `route` is present, remove only the `route` parameter and keep every other parameter:
   ```ts
   const urlParams = new URLSearchParams(window.location.search);
   const routeParam = urlParams.get('route');
   if (routeParam) {
     urlParams.delete('route');
     const rest = urlParams.toString();
     const normalizedRoute = this.normalizePath(routeParam);
     window.history.replaceState({}, '', normalizedRoute + (rest ? '?' + rest : ''));
     this.handleRouteChange(normalizedRoute);
   }
   ```
   Rewrite the URL **before** handling the route, so the drill handlers that read `?drill=`, `?lesson=` and `?count=` (`selectDrillFromUrl()`, `captureLessonFromUrl()` in `src/app.ts`) still see them.
2. Replace internal `index.html?route=X` links with clean paths: `index.html?route=/` → `/`, `index.html?route=/drill` → `/drill`, `index.html?route=/stats` → `/stats`, `index.html?route=/playground` → `/playground`. In `public/guides/progress-tracking.html` the links are `../index.html?route=/`.
3. In `public/tutorials.html` (lines 249–265) remove or update the script that rewrites links containing `route=` into `index.html?route=...`.
4. Campaign links must always use clean paths (tracking plan section 5).

**Acceptance criteria**
- Opening `/index.html?route=/drill&utm_source=test&utm_medium=qa&utm_campaign=tracking-check` ends on `/drill?utm_source=test&utm_medium=qa&utm_campaign=tracking-check`, and the GA4 `page_view` carries those UTMs.
- Opening `/index.html?route=/drill&drill=EDGE_NOTATION_DRILL&lesson=2&count=5` still preselects the Edge Notation drill.
- `grep -rn "index.html?route=" public/` returns no matches.

### AN-7: Redirect `www.blindfoldcubing.com` to `https://blindfoldcubing.com` with a 301 (P0 Pre-Launch)

**Files:** **`gadisr/edge-proxy`** → `nginx/conf.d/memorization-practice.conf` (production). Also `nginx/nginx.conf` in this repo, for consistency.

**Implementation**
- In the edge-proxy HTTPS server, split the hosts: keep `server_name blindfoldcubing.com;` on the existing server, and add a server with `server_name www.blindfoldcubing.com;` (same certificate) that returns `301 https://blindfoldcubing.com$request_uri;`. `$request_uri` keeps the path and query string, so UTMs survive.
- Apply the same split to `nginx/nginx.conf` in this repo.
- Deploy the edge-proxy change separately; this repo's deploy workflow does not touch the edge proxy.
- Until it ships, add `www.blindfoldcubing.com` to GA4's unwanted referrals list.

**Acceptance criteria**
- `curl -sI "https://www.blindfoldcubing.com/intro.html?utm_source=test"` returns `301` and `Location: https://blindfoldcubing.com/intro.html?utm_source=test`.
- `https://blindfoldcubing.com/` still returns 200, and `http://www.blindfoldcubing.com/` still ends on `https://blindfoldcubing.com/`.

### AN-8: Instrument `cta_click` (P0 Pre-Launch)

**Files:** `src/app.ts` (home CTA `#home-start-cta`, `#home-drills-link`), `src/ui/lesson.ts` (lesson and guide pages), static pages' CTA links.

**Implementation**
- Add `data-cta-id` and `data-cta-placement` attributes to primary CTAs, and one delegated click listener per page type that sends:
  `cta_click` with `cta_id` (for example `home_start_learning`, `home_go_to_drills`, `intro_start_lesson_2`, `lesson_practice_drill`, `guide_try_drill`), `placement` (`hero`, `inline`, `lesson_end`, `footer`, `course_map`), and `destination` (the link path, without query strings that hold personal data).
- Cover at least: the homepage hero CTA and secondary link, the new course map links (SEO-4), lesson "next"/"practice" links, and guide drill links.

**Acceptance criteria**
- Clicking each tagged CTA sends exactly one `cta_click` with non-empty `cta_id`, `placement` and `destination`.
- Register `cta_id` and `placement` as event-scoped custom dimensions in GA4.

### AN-9: Instrument onboarding and `activated_learner` (P0 Pre-Launch)

**Files:** `src/onboarding/onboarding-app.ts`, `src/onboarding/onboarding-manager.ts`, `src/app.ts`, `src/ui/smart-cube-renderer.ts`.

**Implementation**
- Onboarding: send `onboarding_start` (`trigger`: `first_visit`), `onboarding_complete` (`screens_viewed`, `duration_s`) and `onboarding_skip` (`screen_index`). The `onboardingSkip` and `onboardingCompleted` window events in `onboarding-app.ts` are natural hook points.
- `activated_learner`: on the first `training_session_complete` ever in this browser, also send `activated_learner` with `drill_type` and `days_since_first_visit`. Guard with a localStorage flag, for example `bld_activated_learner_sent`. Hook every place that sends `training_session_complete` (`src/app.ts`, three places, and `src/ui/smart-cube-renderer.ts`), ideally through one helper in `analytics.ts`.
- Add `account_state` (`guest` / `signed_in`) to `training_session_start` and `training_session_complete`.
- Mark `activated_learner` and `training_session_complete` as GA4 key events.

**Acceptance criteria**
- A new browser that completes a drill sends `activated_learner` once; later completions in the same browser do not send it again.
- Onboarding start, completion and skip each send their event once per action.

### AN-10: Capture first-touch attribution and store it on the account (P0 Pre-Launch)

**Files:** new `src/services/attribution.ts`; entry points `src/app.ts`, `src/ui/lesson.ts`, `src/auth-pages.ts`, `src/onboarding/onboarding-app.ts`, and the new static analytics script from AN-1; `src/services/api-client.ts`; `backend/src/models/user.py`, `backend/src/core/auth.py`, `backend/src/api/routes/users.py`, `backend/src/schemas/user.py`; new Alembic migration `backend/alembic/versions/006_add_user_attribution.py` (revises `005`).

**Implementation**
1. **Client capture.** On the first page load in a browser, if localStorage has no `bld_first_touch`, save:
   `{ utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer: document.referrer, landing_path: location.pathname, ts }`.
   Run this **before** `router.init()` rewrites the URL. If there are no UTMs, still save referrer and landing path (source stays empty, which reads as direct/organic). Never overwrite an existing first touch.
2. **Events.** Attach `first_utm_source` and `first_utm_campaign` to `sign_up` (AN-4) and later to revenue events.
3. **Backend.** Add nullable columns to `users`: `first_utm_source`, `first_utm_medium`, `first_utm_campaign`, `first_utm_content`, `first_referrer`, `first_landing_path`, `first_touch_at`.
4. **Save once.** Add `PUT /api/v1/users/me/attribution` (authenticated). The frontend calls it after sign-in with the stored first touch. The endpoint writes the values only if `first_utm_source` and `first_landing_path` are both still empty, so later devices or visits cannot overwrite the first touch. Validate lengths (for example 100 characters per UTM field, 500 for referrer) and strip control characters.
5. Update `public/privacy.html` to say that campaign source and landing page are stored with an account.

**Acceptance criteria**
- Visiting `/intro.html?utm_source=reddit&utm_medium=social&utm_campaign=launch-2027-01` stores those values in `bld_first_touch`; a later visit with different UTMs does not change them.
- A new account created after that visit gets the values on its `users` row, and `sign_up` carries `first_utm_source=reddit`.
- A second call to the attribution endpoint does not overwrite stored values.
- `alembic upgrade head` and `alembic downgrade -1` both succeed.

---

## 5. P0: SEO, social share previews and homepage conversion

### SEO-1: One raster share image on every page (P0 Pre-Launch)

**Files:** `public/og-image.jpg` (exists, 1200×630), optionally new `public/og-image.png`; every HTML file in `public/` and `public/guides/` that has `og:image`.

**Current state (26 Dec 2026):** `/og-image.jpg` returns 200 and is 1200×630. Pages still pointing at `/og-image.svg`: `public/index.html` (also JSON-LD `"screenshot"`, line 128), `public/intro.html`, `public/lettering-system.html`, `public/guides/first-blind-solve.html`, `public/guides/parity.html`, `public/guides/practice-and-troubleshooting.html`, `public/guides/solving-corners.html`, `public/guides/solving-edges.html`, `public/guides/speffz-notation.html`, `public/guides/tracing-corners.html`, `public/guides/tracing-edges.html`.

**Implementation**
- Point every `og:image` and `twitter:image` at `https://blindfoldcubing.com/og-image.jpg` (absolute URL). Update the JSON-LD `screenshot` too.
- Add `og:image:width` = `1200`, `og:image:height` = `630`, `og:image:alt`, and `twitter:card` = `summary_large_image` with `twitter:title`, `twitter:description` and `twitter:image` on every indexable page (most lesson pages lack Twitter tags today).
- Optional improvement: the current image says "Free BLD memory trainer". A beginner-oriented version ("Learn to solve a Rubik's cube blindfolded: free 10-lesson course + practice") would match the positioning better. If a new image is made, give it a new file name so social caches refresh.
- Add a check to `src/tests/course-pages.test.ts`: every `og:image`/`twitter:image` ends in `.jpg`, `.jpeg` or `.png`, and the referenced file exists in `public/`.

**Acceptance criteria**
- `grep -rn "og-image.svg" public/` returns no matches in meta tags or JSON-LD.
- The image URL in every page returns 200 with `image/jpeg` or `image/png` and is 1200×630.
- Link previews for `/`, `/intro.html` and `/guides/speffz-notation.html` show the image in the opengraph.xyz checker (or Facebook Sharing Debugger / LinkedIn Post Inspector) and in a Discord or Slack paste.

### SEO-2: Homepage title and description for beginner searches (P0 Pre-Launch)

**File:** `public/index.html` (lines 68–70, plus `og:title`, `og:description`, `twitter:title`, `twitter:description`, and JSON-LD `description`).

**Implementation (proposed copy, edit freely but keep the beginner phrase):**
- `<title>`: `Learn to Solve a Rubik's Cube Blindfolded: Free 3BLD Course & Trainer`
- `meta description`: `Learn blindfold cubing step by step with a free 10-lesson Old Pochmann course, Speffz letter drills, tracing and memorization practice. In your browser, no account needed.`
- Keep the title at about 60 characters or fewer and the description at about 155 characters or fewer.
- Align `og:title`/`twitter:title` with the new title.

**Acceptance criteria**
- View-source of `/` shows the new title and description, and the OG/Twitter titles match.
- The H1 stays readable for beginners (today: "Unlock Your Mind's Eye: Master Blindfold Cubing"; consider "Learn to solve a Rubik's cube blindfolded").

### SEO-3: Lesson titles and descriptions for beginner searches (P0 Pre-Launch)

**Files and proposed titles** (keep "Lesson N" for orientation; update `og:title` and JSON-LD `headline` to match):

| File | Lesson | Current `<title>` | Proposed `<title>` |
|---|---|---|---|
| `public/intro.html` | 1 | How a blind solve works - Blindfold Course, Lesson 1 | How to Solve a Rubik's Cube Blindfolded: Lesson 1, How a Blind Solve Works |
| `public/lettering-system.html` | 2 | Letters - Blindfold Course, Lesson 2 | Speffz Lettering Scheme Explained: Blindfold Cubing Lesson 2 |
| `public/guides/tracing-edges.html` | 3 | Tracing edges - Blindfold Course, Lesson 3 | How to Trace Edges for 3BLD (Old Pochmann): Lesson 3 |
| `public/guides/tracing-corners.html` | 4 | Tracing corners - Blindfold Course, Lesson 4 | How to Trace Corners for 3BLD: Lesson 4 |
| `public/guides/improve-visualization-memory.html` | 5 | Memorization - Blindfold Course, Lesson 5 | Blindfold Cubing Memorization: Letter Pairs and Memory Techniques, Lesson 5 |
| `public/guides/solving-edges.html` | 6 | Executing edges - Blindfold Course, Lesson 6 | Old Pochmann Edges: Setup Moves and Execution, Lesson 6 |
| `public/guides/solving-corners.html` | 7 | Executing corners - Blindfold Course, Lesson 7 | Old Pochmann Corners: Setup Moves and Execution, Lesson 7 |
| `public/guides/parity.html` | 8 | Parity - Blindfold Course, Lesson 8 | Parity in Blindfold Cubing Explained: Lesson 8 |
| `public/guides/first-blind-solve.html` | 9 | Your first blind solve - Blindfold Course, Lesson 9 | Your First Blindfolded Solve: Full 3BLD Walkthrough, Lesson 9 |
| `public/guides/practice-and-troubleshooting.html` | 10 | Practice and troubleshooting - Blindfold Course, Lesson 10 | Blindfold Cubing Practice Plan and Troubleshooting, Lesson 10 |
| `public/guides/speffz-notation.html` | Reference | Speffz Reference Sheet - Letters, Setup Moves and Algorithms | keep, or "Speffz Reference Sheet (Printable): Letters, Setup Moves and Algorithms" |

**Acceptance criteria**
- Each listed page has a unique `<title>` containing its target phrase, and a unique meta description of about 155 characters or fewer.
- `src/tests/course-pages.test.ts` still passes (extend it to assert unique titles if useful).
- Lesson numbering shown on the page ("Lesson N of 10") is unchanged, because `currentLessonNumber()` in `src/ui/lesson.ts` reads it.

### SEO-4: Course map below the hero, and beginners start at Lesson 1 (P0 Pre-Launch)

**Files:** `public/index.html`, `src/app.ts` (`updateHomeStartCta()`, `updateFirstDrillHint()`), `src/services/learning-path.ts` (`COURSE_LESSONS`), `src/ui/tutorials-renderer.ts` (`TUTORIAL_GUIDES`).

**Implementation**
- Directly under the hero (`public/index.html`, after line 263) and before "What This Platform Offers", add a "Your path to a first blind solve" section listing the 10 lessons from `COURSE_LESSONS` (number, title, link), with a short line per lesson and a primary link "Start with Lesson 1" → `/intro.html`. Render it from `COURSE_LESSONS` in `src/app.ts` so titles and links stay in one place, or keep static HTML and add a test that it matches `COURSE_LESSONS`.
- Show lesson completion state for returning learners (from local or synced course progress) without hiding the map.
- Mention the smart-cube drills (Letter Execution, Blind Sequence) in one line, since they are only described on `/features.html` today.
- Fix the beginner hint on the drill picker: `public/index.html` line 318 says `New here? Start with lesson 2: Letters`. Change it to point to Lesson 1: `New here? Start with <a href="/intro.html">lesson 1: How a blind solve works</a>, or try <a href="/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5">five edge letters</a>.`
- Tag the course map links and "Start with Lesson 1" with `data-cta-id` for AN-8 (`placement: course_map`).
- Keep the hero CTA behaviour from `getHomeStartCta()` (returning learners see "Continue: N. Title").

**Acceptance criteria**
- On `/`, a first-time visitor sees all 10 lessons in order directly below the hero, and the first lesson link goes to `/intro.html`.
- `grep -rn "Start with lesson 2" public/ src/` returns no matches.
- On mobile width (375 px) the map is readable without horizontal scrolling.
- Existing home CTA and progress behaviour still passes `tests/e2e/learning-path.spec.ts`.

### SEO-5: Remove duplicate SPA routes from the sitemap (P0 Pre-Launch)

**File:** `public/sitemap.xml`.

**Implementation:** Remove the `<url>` entries for `/drill`, `/stats`, `/tutorials` and `/playground`. They return the homepage HTML with canonical `https://blindfoldcubing.com/`. Keep `/` and all static lesson, guide and reference pages. Update `lastmod` for changed pages. Add new pages (LP-1, AF-2, DP-1) when they ship.

**Acceptance criteria**
- `sitemap.xml` lists no SPA route other than `/`, is valid XML, and every listed URL returns 200 with a canonical equal to itself.
- Resubmit the sitemap in Search Console after deploy.

### SEO-6: Return HTTP 404 for unknown URLs (P0 Pre-Launch)

**Files:** `serve.py` (lines 175–180), new `public/404.html`.

**Implementation**
- Define the known SPA routes explicitly: `/`, `/drill`, `/stats`, `/tutorials`, `/playground`, `/settings` (confirm the full list from `setupRoutes()` in `src/app.ts`).
- For an unknown path that is not a file and not a known SPA route, respond with **404** and a small `public/404.html` (links to `/`, `/intro.html`, `/tutorials.html`), with `<meta name="robots" content="noindex">`.
- Keep serving known SPA routes with 200, and keep missing static assets (`.js`, `.css`, images) returning 404 as today.

**Acceptance criteria**
- `curl -s -o /dev/null -w "%{http_code}" https://blindfoldcubing.com/nonexistent-page-xyz` → `404`.
- `/drill`, `/stats`, `/tutorials`, `/playground`, `/settings` → `200`.
- `/guides/does-not-exist.html` → `404`.
- `/drill?drill=FLASH_PAIRS&lesson=5` → `200`.

### SEO-7: Search engine setup (P0 Pre-Launch, configuration only)

- Confirm the sitemap is submitted in Google Search Console and check coverage for the lesson pages.
- Import the Search Console property into Bing Webmaster Tools.
- Link Search Console to GA4.

---

## 6. P1: Retention, lead capture and organic launch assets

### LC-1: Email capture with a printable Speffz sheet and a 7-day plan (P1 Launch & Revenue v1)

**Files:** new form component (for example `src/ui/lead-capture.ts`), placements in `public/index.html` (below the course map), `public/guides/speffz-notation.html`, and lesson pages; `src/services/api-client.ts`; new backend route `backend/src/api/routes/leads.py`, model `backend/src/models/lead.py`, schema, repository; Alembic migration; `backend/src/main.py` (register router); `public/privacy.html`.

**Implementation**
- Offer: "Get the printable Speffz sheet + 7-day path to your first blind solve." Deliver the sheet right away (link to `/guides/speffz-notation.html`, which already has a print button) and send the plan by email if an email provider is configured.
- Fields: email, optional experience level, hidden first-touch fields (AN-10), and an **unchecked** consent checkbox: "Email me the plan and occasional practice tips. Unsubscribe anytime." Store `consent_at` and the consent text version.
- Backend: `leads` table with `id`, `email` (unique, lowercased), `consent_at`, `consent_version`, `source_page`, `first_utm_source`, `first_utm_medium`, `first_utm_campaign`, `first_landing_path`, `created_at`, `unsubscribed_at`. `POST /api/v1/leads` is public; rate-limit it (nginx/edge `limit_req` or app level), validate email format, and return the same success response for an existing email so the endpoint does not reveal who is subscribed.
- Export: an admin-only CSV export (script or protected endpoint) for the newsletter tool.
- Unsubscribe link in every email.
- GA4: `lead_submit` with `placement`, `source_page`, `first_utm_source`, `first_utm_campaign`. Never send the email address to GA4. Mark `lead_submit` as a key event.
- Update the privacy page: what is stored, why, how to unsubscribe or delete.

**Acceptance criteria**
- Submitting a valid email with consent stores one `leads` row with consent time and first-touch fields, shows the Speffz sheet link, and sends one `lead_submit`.
- Submitting without the consent box checked is rejected with a clear message.
- Invalid emails are rejected; repeated submissions of the same email do not create duplicates.
- The CSV export contains the stored leads.

### SP-1: Social proof on the homepage (P1 Launch & Revenue v1)

**Files:** `public/index.html`, `src/app.ts`; optionally `backend/src/api/routes/stats.py`.

**Implementation**
- Add a social-proof slot below the course map. Fill it only with real data:
  - aggregate counts, if added to the public `/api/v1/stats/population` response (for example total completed drill sessions, which can be counted from `sessions` and `notation_sessions`), shown only above a minimum threshold; or
  - real learner quotes collected with permission.
- Never invent counts or testimonials. Hide the slot when there is no real content.
- Add a "See a first blind solve" media slot (short clip or worked example linking to Lesson 9) as proof of outcome.

**Acceptance criteria**
- The slot renders only when real data or approved quotes exist, and is hidden otherwise.
- Any number shown matches the backend count.

### LP-1: Dedicated practice landing pages with embedded drills (P1 Launch & Revenue v1)

**Files:** new `public/practice/speffz-trainer.html`, `public/practice/letter-pairs.html`, `public/practice/edge-tracing.html` (paths can change, keep them clean and static); `src/app.ts` and drill renderers for embedding or deep-linking; `src/config/drill-config.ts`; `public/sitemap.xml`; `public/tutorials.html`.

**Implementation**
- Each page targets one search theme and embeds or deep-links the matching drill:
  - Speffz trainer → Edge Notation and Corner Notation drills (`EDGE_NOTATION_DRILL`, `CORNER_NOTATION_DRILL`), link to Lesson 2 and the Speffz sheet.
  - Letter pairs practice → `FLASH_PAIRS`, `EDGE_MEMORIZATION`, `CORNER_MEMORIZATION`, link to Lesson 5.
  - Edge tracing practice → `EDGE_TRACING_DRILL`, link to Lesson 3.
- Existing deep links use `/drill?drill=<TYPE>&lesson=<n>`; reuse that pattern if embedding is too costly for v1.
- Unique beginner-oriented title, description, canonical, OG/Twitter tags with the raster image (SEO-1), and a short FAQ. Add the pages to the sitemap and link them from related lessons and `/tutorials.html`.
- Add the email capture (LC-1) at the end of each page.

**Acceptance criteria**
- Each page returns 200, has a unique title and canonical, and starts the matching drill in one click (or shows it embedded).
- `drill_selected` / `training_session_start` fire from these pages with the correct `drill_type`.

### LA-1: Organic launch assets and tracked links (P1 Launch & Revenue v1)

Not code, but part of launch readiness:
- Printable Speffz sheet as the lead magnet (already exists at `/guides/speffz-notation.html`), plus a QR version for clubs and competitions (`utm_medium=qr`).
- Launch posts: SpeedSolving Blindsolving forum feedback thread; r/Cubers (self-promotion allowed once every 7 days) and r/blindsolving leading with the Speffz sheet; Blindfolded Solvers Discord after checking its rules.
- Every link uses the UTM convention from the tracking plan and clean paths, for example `https://blindfoldcubing.com/intro.html?utm_source=reddit&utm_medium=social&utm_campaign=launch-2027-01&utm_content=rcubers-post-v1`. Record each posted URL in the campaign tracker.

**Acceptance criteria:** every posted link opens the intended page, keeps its UTMs, and shows up in GA4 under the expected source/medium/campaign.

---

## 7. P1–P2: Phased revenue channels and revenue tracking

Affiliate commissions in cubing are small (Cubezz lists tiers from 1% base up to 5% for top affiliates; Amazon Toys about 3%; SpeedCubeShop and TheCubicle have no confirmed public affiliate rate). So affiliate links are a low-effort first step, and the paid product and Pro tier are where margin comes from. Paid ads should wait until revenue per activated learner is known.

### 7.1 Phase 1: Affiliate links (P1 Launch & Revenue v1)

#### AF-1: Disclosed affiliate placements on Lessons 9 and 10 (P1)

**Files:** `public/guides/first-blind-solve.html`, `public/guides/practice-and-troubleshooting.html`, new `src/services/affiliate.ts` (or add to `analytics.ts`), `src/ui/lesson.ts`.

**Implementation**
- Lesson 9 "What you need" already says "A blindfold, or a towel if you do not have one." Add a small "Gear for your first blind solve" box: a blindfold (about $2) and, optionally, a Bluetooth smart cube (about $30) for the Blind Sequence drill, noting that smart-cube drills need Chrome or Edge.
- Lesson 10: a short "Optional gear" note next to the smart-cube drill mentions.
- Disclosure next to each box: "Some links are affiliate links. If you buy through them, we may earn a small commission at no extra cost to you."
- Links use `rel="sponsored noopener"` and `target="_blank"`.
- Only link to programs that are confirmed active (apply to Cubezz; ask SpeedCubeShop and TheCubicle).

**Acceptance criteria**
- The disclosure is visible next to the links without clicking.
- Clicking an affiliate link sends `affiliate_click` (AF-3) and opens the partner page with the sub-ID parameter.

#### AF-2: Gear guide page (P1)

**File:** new `public/guides/gear.html`; `public/sitemap.xml`; `public/tutorials.html`; `src/ui/tutorials-renderer.ts`.

**Implementation:** "Blindfold cubing gear: what you actually need" covering a normal cube, a blindfold, paper, and optional smart cubes (with the Chrome/Edge note). Include disclosed affiliate links, beginner-oriented title and description, canonical, raster OG image, and links from Lessons 9 and 10.

**Acceptance criteria:** page returns 200, is in the sitemap, shows the disclosure, and its affiliate links are tracked.

#### AF-3: `affiliate_click` tracking and sub-IDs (P1)

**Files:** `src/services/affiliate.ts`, `src/ui/lesson.ts`; optional backend `backend/src/api/routes/go.py` and `affiliate_clicks` table.

**Implementation**
- One delegated listener sends `affiliate_click` with `partner` (for example `cubezz`, `amazon`, `speedcubeshop`), `partner_program` (`shareasale`, `amazon-associates`, `direct`), `placement` (`lesson-end`, `guide-inline`, `gear-guide`), `page_path`, `product_id` / `product_name`, `affiliate_sub_id`, `first_utm_source`, `first_utm_campaign`, and optional `estimated_commission_usd`.
- **Sub-ID format:** `<placement>_<page-slug>_<campaign>`, lowercase, underscores between parts, hyphens inside parts. Examples: `lesson-end_first-blind-solve_launch-2027-01`, `gear-guide_gear_organic`. `<campaign>` is the first-touch `utm_campaign` (AN-10), or `organic` when none. Respect each network's parameter name and length limit (Amazon uses `ascsubtag`, up to 100 characters).
- Build the sub-ID at click time so it reflects the visitor's first touch, and write it into the outbound URL.
- Optional, survives ad blockers: server redirect `/go/<partner>/<product>?placement=...&page=...` that logs to `affiliate_clicks` and redirects to the partner.
- Mark `affiliate_click` as a GA4 key event. Keep a lookup of sub-ID → partner, placement, page, campaign.

**Acceptance criteria**
- Each affiliate click sends one `affiliate_click` with all required parameters and a sub-ID matching the format.
- The outbound URL contains the same sub-ID in the partner's parameter.
- Non-affiliate outbound links do not send `affiliate_click`.

### 7.2 Phase 2: Paid digital product (P2 Growth & Revenue v2)

#### DP-1: Product, pricing and checkout (P2)

**Files:** new `public/pricing.html` or `public/shop/<product>.html`; backend routes for checkout and webhooks; `orders` table; email delivery or download access.

**Implementation**
- Candidate products: a curated letter-pair image pack, or a printable "First Blind Solve" workbook. Validate demand with the email list (LC-1) before building.
- Use a hosted checkout from a merchant of record or payment provider (for example Stripe, Paddle or Lemon Squeezy). The provider is an open decision (section 10).
- Delivery: a download link sent by email or shown after payment, tied to the order.
- Guest checkout is allowed; if the buyer is signed in, attach `user_id`.

**Acceptance criteria**
- A test-mode purchase completes, the buyer receives access, and one `orders` row is stored with provider transaction ID, amount, currency and first-touch fields.

#### DP-2: Checkout and purchase events (P2)

**Implementation**
- Client: `pricing_view` (`placement`, `plan_shown`), `upgrade_click` or buy click (`plan_id`, `placement`), `begin_checkout` (`currency`, `value`, `items[]`, `plan_id`, `billing_period: one_time`), `add_payment_info` where the provider exposes it.
- **Server:** the payment provider webhook sends `purchase` to GA4 through the Measurement Protocol with `transaction_id`, `currency`, `value`, `items[]`, `plan_id`, `billing_period`, `first_utm_source`, `first_utm_campaign`. Pass the GA4 `client_id` and first-touch data into the checkout session metadata so the webhook can attribute the purchase. `refund` is sent from the refund webhook.
- Webhook handlers verify the provider signature and are idempotent on `provider_txn_id`.
- Mark `purchase` as a key event.

**Backend tables**
- `orders`: `id`, `user_id` (nullable), `email`, `provider`, `provider_txn_id` (unique), `amount_usd`, `currency`, `status`, `plan_id`, `first_utm_source`, `first_utm_campaign`, `created_at`, `refunded_at`.

**Acceptance criteria**
- A test purchase produces exactly one `purchase` in GA4 even if the buyer closes the tab before the success page.
- Replayed webhooks do not create duplicate orders or duplicate `purchase` events.
- A test refund sends `refund` with the same `transaction_id`.

### 7.3 Phase 3: Pro tier (P2 Growth & Revenue v2)

#### PRO-1: Pro waitlist (P2)

**Implementation:** A "Pro: coming later" page or section describing spaced-repetition review of weak letter pairs, custom letter-pair libraries, and deeper analytics. State clearly that the 10-lesson course and core drills stay free. Reuse the `leads` flow (LC-1) with `source_page` or a `list` column = `pro-waitlist`. Send `upgrade_click` (`placement: pro_waitlist`) on the join action and `lead_submit` on success.

**Acceptance criteria:** waitlist joins are stored separately from the Speffz-sheet list, and the free course is unchanged.

#### PRO-2: Subscription lifecycle events (P2, only if Pro is built)

**Implementation:** `subscriptions` table (`user_id`, `plan_id`, `status`, `started_at`, `renewed_at`, `cancelled_at`). Provider webhooks send `subscription_start` (`plan_id`, `billing_period`, `value`, `currency`, `trial`), `subscription_renew` (`renewal_number`), and `subscription_cancel` (`reason`, `months_active`). Entitlements are checked on the backend.

**Acceptance criteria:** test-mode start, renewal and cancellation each update the table and send one matching event.

#### PRO-3: Build decision (P2)

Build Pro only if enough engaged learners join the waitlist. Set the threshold with Gadi before launch.

### 7.4 Revenue reporting

Use the campaign tracker columns and formulas from the tracking plan: revenue = paid + subscription + affiliate + other − refunds; CAC = spend ÷ paying customers; cost per activated learner = spend ÷ activated learners; ROAS = revenue ÷ spend; affiliate EPC = affiliate revenue ÷ affiliate clicks. Affiliate revenue is estimated at click time and replaced with actual commissions by sub-ID when partner statements arrive.

If paid ads run later, import GA4 key events (`purchase`, `sign_up`, `training_session_complete`, `affiliate_click`) into Google Ads.

---

## 8. Event reference (new and changed)

| Event | Phase | Trigger | Key parameters |
|---|---|---|---|
| `page_view` | P0 | Every page load, including static pages in AN-1, and SPA route changes | `page_path`, `page_title`, `page_location` |
| `sign_up` | P0 | New account (email or first Google sign-in) | `method`, `had_guest_sessions`, `first_utm_source`, `first_utm_campaign` |
| `user_sign_in` | P0 | Returning login only | `method` |
| `cta_click` | P0 | Primary CTA click | `cta_id`, `placement`, `destination` |
| `onboarding_start` / `onboarding_complete` / `onboarding_skip` | P0 | Onboarding flow | `trigger`; `screens_viewed`, `duration_s`; `screen_index` |
| `activated_learner` | P0 | First completed drill in this browser | `drill_type`, `days_since_first_visit` |
| `lead_submit` | P1 | Email capture or waitlist success | `placement`, `source_page`, `first_utm_source`, `first_utm_campaign` |
| `affiliate_click` | P1 | Affiliate link click | `partner`, `partner_program`, `placement`, `page_path`, `product_id`, `affiliate_sub_id`, `first_utm_source`, `first_utm_campaign` |
| `pricing_view` | P2 | Pricing or product page view | `placement`, `plan_shown` |
| `upgrade_click` | P2 | Buy, upgrade or waitlist CTA | `plan_id`, `placement` |
| `begin_checkout` / `add_payment_info` | P2 | Checkout started / payment details submitted | `currency`, `value`, `items[]`, `plan_id`, `billing_period` |
| `purchase` / `refund` | P2 | Payment or refund webhook (server) | `transaction_id`, `currency`, `value`, `items[]`, `first_utm_source`, `first_utm_campaign` |
| `subscription_start` / `subscription_renew` / `subscription_cancel` | P2 | Subscription webhooks (server) | `plan_id`, `billing_period`, `value`, `currency` |

Keep all existing event names unchanged so historical data stays comparable. Never send emails, names or free text to GA4.

---

## 9. Verification and QA checklist

### 9.1 Automated
- `npm test` passes, including `src/tests/course-pages.test.ts`. Extend it to check: raster `og:image` on every page, no `index.html?route=` links, unique titles, sitemap contains no SPA routes other than `/`.
- Unit tests for `router.init()` query preservation (AN-6), first-touch capture (AN-10), and sub-ID building (AF-3).
- Backend tests for the attribution endpoint (write-once) and leads endpoint (consent required, duplicates).
- `npm run test:e2e` passes. Suggested new Playwright specs in `tests/e2e/`:
  - `analytics.spec.ts`: stub `window.gtag` (or read `window.dataLayer`) and assert one `page_view` per static page and per SPA route change.
  - `utm-route.spec.ts`: open `/index.html?route=/drill&utm_source=test&utm_medium=qa&utm_campaign=tracking-check` and assert the final URL keeps the UTMs.
  - `seo-status.spec.ts`: use `request.get()` to assert 404 for unknown paths and 200 for SPA routes.
  - `homepage-course-map.spec.ts`: the 10 lessons appear below the hero and link to Lesson 1 first.

### 9.2 Manual, on production after deploy
1. **GA4 DebugView** (append `?debug_mode=1` or use the GA Debugger extension):
   - `/intro.html?utm_source=test&utm_medium=qa&utm_campaign=tracking-check&debug_mode=1` → one `page_view`, session source `test`.
   - `/features.html`, `/tutorials.html`, `/privacy.html`, `/guides/progress-tracking.html`, `/guides/speffz-notation.html` → one `page_view` each.
   - `/` → one `page_view`, and one `gtag/js` request in the Network tab.
   - Navigate `/` → `/drill` → `/stats` → back → forward → one `page_view` per step.
   - New email account → `sign_up`; returning login → `user_sign_in`; `user_id` is the full UID.
2. **UTM preservation:** `/index.html?route=/drill&utm_source=test&utm_medium=qa&utm_campaign=tracking-check` ends with the UTMs in the URL.
3. **Share previews:** paste `https://blindfoldcubing.com/`, `/intro.html` and `/guides/speffz-notation.html` into opengraph.xyz or the Facebook Sharing Debugger, and into Discord or Slack. Each shows the 1200×630 raster image and the new title.
4. **HTTP status checks:**
   ```bash
   curl -sI "https://www.blindfoldcubing.com/intro.html?utm_source=test"   # 301 → https://blindfoldcubing.com/intro.html?utm_source=test
   curl -s -o /dev/null -w "%{http_code}\n" https://blindfoldcubing.com/nonexistent-page-xyz   # 404
   for p in / /drill /stats /tutorials /playground /settings; do curl -s -o /dev/null -w "$p %{http_code}\n" https://blindfoldcubing.com$p; done   # all 200
   curl -s -o /dev/null -w "%{http_code} %{content_type}\n" https://blindfoldcubing.com/og-image.jpg   # 200 image/jpeg
   curl -s https://blindfoldcubing.com/sitemap.xml | grep -c "<loc>"   # no /drill, /stats, /tutorials, /playground
   ```
   Use `GET`, not `HEAD`: the edge returns 404 to `HEAD` requests for some static files.
5. **Homepage:** course map visible below the hero on desktop and mobile; no "Start with lesson 2" text.
6. **Search Console:** resubmit the sitemap; inspect `/` and `/intro.html`.
7. **Revenue (when live):** click each affiliate link and check `affiliate_click` and the sub-ID in the outbound URL; run a test-mode purchase and refund and check `orders`, `purchase` and `refund`.

### 9.3 P0 launch gate
All of AN-1 … AN-10 and SEO-1 … SEO-6 pass on production, a baseline period is recorded, and every planned campaign link uses clean paths with convention-compliant UTMs.

---

## 10. Open decisions for Gadi

1. Primary goal for the first campaign: learners completing Lesson 9, drill usage, or sign-ups?
2. Budget for paid channels or creator sponsorships?
3. Which affiliate programs to join (Cubezz application; ask SpeedCubeShop and TheCubicle), and which regions to target?
4. Email provider for the lead magnet and newsletter.
5. Payment provider for the digital product (merchant of record such as Paddle or Lemon Squeezy, or Stripe).
6. Whether to send the full Firebase UID as GA4 `user_id` or stop sending `user_id` (AN-5).
7. Whether to make a new beginner-oriented share image (SEO-1).
8. Access to GA4 and Search Console to set baselines.
