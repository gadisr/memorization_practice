# blindfoldcubing.com: Marketing Launch Requirements

| | |
|---|---|
| **Status** | Decisions committed 26 Dec 2026 (PR #35); P0 implementation underway |
| **Prepared** | 26 Dec 2026 (Asia/Jerusalem) |
| **Revised** | 26 Dec 2026: committed §10 decisions; P0 implementation can start from this revision |
| **Product** | blindfoldcubing.com: free 10-lesson beginner blindfold (3BLD) course plus drills, Old Pochmann with Speffz letters |
| **Repo** | `gadisr/memorization_practice`, `main` at `8b8d3829` (file paths and line numbers in this revision were re-read from that commit) |
| **Inputs** | Marketing research brief and campaign tracking plan (26 Dec 2026), the repo source on `main`, the live site (re-checked 26 Dec 2026), and `gadisr/edge-proxy` (`master`) for production routing |
| **Scope** | Pre-launch analytics and SEO fixes, lead capture and launch assets, phased revenue channels, revenue tracking, and QA |

This document turns the research brief and the tracking plan into numbered, testable requirements. Every requirement names the files to change, what to change, and how to check it. Requirement IDs (`AN-1`, `SEO-3`, …) are stable and can be used as issue titles.

---

## 1. Goals, positioning and metrics

**Positioning (from the research brief):** *"From zero to your first blind solve, with practice built in."* Suggested message: *"Learn blindfold cubing step by step, and practise every step. Free, in your browser, no account."*

**Launch goal:** grow weekly returning learners through organic channels first (SEO, YouTube, SpeedSolving, Reddit, Discord, short video), then turn on revenue in three phases: affiliate links, a paid digital product, and a Pro waitlist. The 10-lesson course and the core drills stay free for the first wave. Validate the learning path with a small tagged cohort (below) and use those results to prioritize retention work before expanding distribution.

**Metrics (keep activation and retention separate).** Calendar week and “preceding seven days” use the **GA4 property timezone and week-start** (record both in the campaign tracker; intended timezone Asia/Jerusalem). Identity at event time: Firebase UID when `auth.currentUser` is set (`src/services/auth-service.ts`), otherwise the GA4 `client_id` for that browser. One `training_session_complete` in a calendar week is practice **activity**, even if accuracy is 0%. That is not the learning north star, and it is not the same as first-time activation (`activated_learner` in AN-9).

| Metric | Role | Event / rule | Identity | Timezone |
|---|---|---|---|---|
| Weekly drill completers | Activity | Distinct identities with ≥1 `training_session_complete` in the property calendar week (0% still counts) | Firebase UID if signed in, else `client_id` | GA4 property TZ + week-start |
| First-time activation | Acquisition | `activated_learner` once per identity on the first qualifying `training_session_complete` (AN-9; not the same as weekly activity) | Firebase UID if signed in, else `client_id` | GA4 property TZ |
| Weekly returning learners | **Primary learning metric** | Distinct identities with ≥1 `training_session_complete` this calendar week **and** ≥1 `training_session_complete` on a **different calendar day** in the preceding seven days | Firebase UID if signed in, else `client_id` | GA4 property TZ + week-start |
| First blind solves | Outcome (physical cube) | Distinct identities who send `first_blind_solve_report` (self-reported control; not inferred from drills or Lesson 9 page views) | UID preferred; guest `client_id` if unsigned | GA4 property TZ |

Once a revenue channel is live, add **weekly revenue (USD)** and **ROAS by channel** next to these.

**Revenue funnel:** visit → first-time activation → weekly returning learner and/or `sign_up` → `affiliate_click` or `pricing_view` / `upgrade_click` → `begin_checkout` → `purchase` / `subscription_start` (or confirmed affiliate commission) → `subscription_renew`.

No traffic, ranking or conversion numbers are available for the site (no GA4, Search Console or database access during the audit).

**Baseline vs tagged pilot.** A quiet site can spend four weeks collecting almost no evidence, so do **not** block all learning on a full baseline.

1. **Tagged pilot (narrower gate than broad launch):** allowed as soon as P0 tracking and §9.4 pass on that release candidate. Recruit 20–50 sighted solvers who are new to blindfold solving. Tag them separately (`utm_campaign=pilot-YYYY-MM` and a cohort id). Keep the course and core drills free. Allow a full seven days of follow-up. Report **counts and denominators**, not percentages alone (n=20–50: a few people move the rates a lot). Review observed blockers alongside the rates.
2. **Pilot decision criteria (proposed targets, not benchmarks).** Agree these before recruiting. Expand distribution only if the cohort meets them **or** a written decision accepts the miss; otherwise fix the course first.

   | Signal | Proposed target | Denominator |
   |---|---|---|
   | Starts the course | ≥50% of pilot visitors | tagged sessions with `utm_campaign=pilot-YYYY-MM` |
   | Finishes first guided exercise | ≥60% of course starters | identities with `course_start` |
   | Returns another day within 7 days | ≥25% of first-exercise completers | identities with that complete |
   | Reaches lesson 3 within 7 days | ≥20% of course starters | `course_start` |
   | Confusion that blocks progress | ≤15% of surveyed participants | survey responses |

3. **Broader-campaign baseline (2–4 weeks):** starts the day P0 analytics are live on production **and** the GA4 property is receiving events. Use it for organic campaign comparisons, not as a gate on the tagged pilot. Record the start date. Broad campaign also requires a recorded §9.4 pass on the **same** RC that will be advertised (§9.3). If the build changes after the pilot, rerun the affected §9.4 checks.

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
| 4 | SPA route changes send no `page_view`. Load order double-counts legacy `?route=` URLs: `initializeApp()` sends `page_view` with `window.location.pathname` (`/index.html`) **before** `router.init()`. `trackPageView` (`src/services/analytics.ts` lines 71–79) does not send `page_location`. `Router.navigate()` and `popstate` (constructor lines 19–21; `handleRouteChange` lines 80–103) send none. | `src/app.ts` lines 151–171 (`trackPageView` at 158, `router.init()` at 171); `src/services/router.ts`. | AN-3, AN-6 |
| 5 | New accounts are logged as `user_sign_in`. | `src/services/auth-service.ts`: `signUpWithEmailAndPassword()` lines 88–95 and `signInWithGoogle()` lines 73–80 both fire `user_sign_in`. Returning email login (`signInWithEmailAndPassword` lines 104–111) also fires `user_sign_in`. | AN-4 |
| 6 | GA4 `user_id` is truncated to 8 characters plus `"..."`. Restored sessions call `setUserId(user.uid)` from `onAuthStateChanged`. | `src/services/analytics.ts` `setUserId()` lines 109–121 (`substring(0, 8) + '...'`); `src/services/auth-service.ts` lines 207 and 217. | AN-5 |
| 7 | `index.html?route=...` links lose the query string, including UTMs. `init()` currently calls `handleRouteChange(normalizedRoute)` **then** `replaceState` with the path only (drops `utm_*`, `drill`, `lesson`, `count` from the address bar after handlers run). | `src/services/router.ts` `init()` lines 108–118. Links: `public/features.html`, `public/tutorials.html` (rewriter lines 249–265), `public/privacy.html`, `public/login.html`, `public/register.html`, `public/reset-password.html`, `public/guides/progress-tracking.html`. | AN-6 |
| 8 | `https://www.blindfoldcubing.com/` returns 200 instead of a 301 to the apex. HTTP already 301s to the apex. | Live check 26 Dec 2026; `gadisr/edge-proxy` `nginx/conf.d/memorization-practice.conf` HTTPS server. | AN-7 |
| 9 | No CTA or first-touch attribution tracking; no attribution columns on `users`. New learners follow Home `#home-start-cta` → `handleHomeStartCta()` → `window.location.href = homeStartCta.href` (`/intro.html` for kind `learn`; `src/services/learning-path.ts` `getHomeStartCta`). `src/onboarding/onboarding-app.ts` exists (`tsc` emits `dist/onboarding/onboarding-app.js`) but **no public HTML** references it; `public/index.html` line 1000 loads only `../dist/app.js`. Overlay listeners would not record real course starts. | `src/app.ts` `handleHomeStartCta()` lines 786–819; `public/index.html` lines 256–258 and 1000; `backend/src/models/user.py` (id, firebase_uid, email, display_name, … — no UTM columns). | AN-8, AN-9, AN-10 |
| 10 | Share image: the homepage and course pages use `/og-image.svg`, which social platforms do not render. **Update:** `/og-image.jpg` now returns **200** on the live site and is a 1200×630 JPEG (the earlier audit saw a 404). `/features.html`, `/tutorials.html`, `/guides/improve-visualization-memory.html` and `/guides/progress-tracking.html` already use it. | `public/index.html` lines 90, 99, 128; `public/og-image.jpg`, `public/og-image.svg`; live `GET /og-image.jpg` → 200 `image/jpeg`. | SEO-1 |
| 11 | Homepage title targets trainers, not beginners: "Blindfold Cubing Training - Practice Memory & Visualization". Lesson titles are "Letters - Blindfold Course, Lesson 2" and similar. | `public/index.html` line 68 and lesson `<title>` tags. | SEO-2, SEO-3 |
| 12 | Below the hero, the homepage shows "What This Platform Offers" feature cards, not the course. The first-drill hint on `#setup-screen` still points at Lesson 2 (`#first-drill-hint`: lesson 2 Letters + five edge letters). | `public/index.html` lines 265–298 (feature section starts 265) and line 318; `updateFirstDrillHint()` in `src/app.ts` lines 887–900. | SEO-4 |
| 13 | `/drill`, `/stats`, `/tutorials`, `/playground` are in the sitemap and return the homepage HTML with canonical `/`. | `public/sitemap.xml`. | SEO-5 |
| 14 | Unknown URLs return 200 with the homepage (soft 404). | Live `GET /nonexistent-page-xyz` → 200; `serve.py` lines 175–180. | SEO-6 |
| 15 | No email capture, no social proof, no revenue channel. | Live pages and repo; `/api/v1/stats/population` is public but returns averages, not counts. | LC-1, SP-1, AF-1 … PRO-3 |
| 16 | Tracing starts are tracked, completions are not. `handleStartTracingSession()` sends `training_session_start`; `TracingRenderer.handleTracingSubmission()` grades via `scrambleAndValidate` / `scrambleAndValidateCorners` and `displayTracingResults()` with no `trackEvent`. Empty sequence returns early. `handleCancelTracing()` navigates to `/drill` with no complete. LP-1 edge-tracing landings would never count toward weekly completers. Completes that **do** fire today: `src/app.ts` 1247 (flash/recall save), 1637 (color memo save), 2047 (notation save); `src/ui/smart-cube-renderer.ts` 214 (after `saveSession`). | `src/app.ts` lines 1377–1414; `src/ui/tracing-renderer.ts` lines 186–221 and 227–237. | AN-9 |

---

## 3. Phases and priority

| Phase | Meaning | Exit condition |
|---|---|---|
| **P0 Pre-Launch** | Must ship before any **broad** campaign link is posted. | §9.3: AN-1…AN-10, SEO-1…SEO-7, **and a recorded §9.4 pass** on the RC used for that campaign (desktop and 375px). Tagged pilot (§1) may start on a narrower gate: tracking + §9.4 on that RC only. |
| **P1 Launch & Revenue v1** | Organic launch wave, lead capture, affiliate revenue. | Launch posts live with tracked links; affiliate links disclosed and tracked; LC-1 delivers the 7-day plan. |
| **P2 Growth & Revenue v2** | Paid digital product, Pro waitlist, later subscriptions. | Checkout and webhook revenue tracking verified with a test purchase **and** two distinct partial refunds. |

Suggested order inside P0: AN-1 … AN-7 and SEO-1 … SEO-6 first (they fix broken measurement and previews), then AN-8 … AN-10, then SEO-7 evidence.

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
- A visit to `/features.html?utm_source=test&utm_medium=qa&utm_campaign=tracking-check` in a **clean** session appears in GA4 with `campaign_source=test`, `campaign_medium=qa`, `campaign_name=tracking-check` (AN-3 / AN-6 campaign mapping). Exactly one `page_view`. Query values other than the allowlist must not appear in telemetry.

### AN-2: Remove the duplicate GA4 snippet on the SPA shell (P0 Pre-Launch)

**File:** `public/index.html`.

**Implementation:** Keep the snippet in `<head>` (lines 172–181). Delete the second copy before `</body>` (lines 1002–1011, comment "Google Analytics - moved to end for non-blocking"). `gtag/js` is already `async`.

**Acceptance criteria**
- The served HTML for `/`, `/drill` and `/stats` contains exactly one `googletagmanager.com/gtag/js?id=G-0S54NJRN55` tag and one `gtag('config'` call.
- One `page_view` per load in DebugView.

### AN-3: Send `page_view` on SPA route changes (P0 Pre-Launch)

**Files:** `src/services/router.ts`, `src/app.ts`, `src/services/analytics.ts`.

**Implementation**
- Capture first-touch attribution (AN-10) **before** `router.init()` (`src/app.ts` line 171). Then give the **router sole ownership** of the initial SPA `page_view` and of later route changes. Remove the load-time `trackPageView(window.location.pathname, document.title)` in `initializeApp()` (line 158). That call runs while the path is still `/index.html`; a later listener on `handleRouteChange` would send `/drill` as a second view.
- Add `router.onRouteChange(cb)` (or equivalent) fired at the end of `handleRouteChange()` (`src/services/router.ts` lines 80–103), including the `?route=` branch of `init()` (lines 113–116) and `popstate` (lines 19–21). Send **one** `trackPageView` with `page_path` = the **resolved** route (`normalizePath`).
- Extend `trackPageView` (`src/services/analytics.ts` lines 71–79): add sanitized `page_location` = origin + pathname only (no query, no fragment). Do not pass raw `location.href`.
- **Current-session campaign (required, not optional).** Because `page_location` has no query string, GA4 will not infer UTMs from the URL. Before the **first** `page_view` on each entry (static script from AN-1 **and** the router-owned SPA landing view), map **this landing’s** validated UTMs onto the [GA4 config campaign fields](https://developers.google.com/analytics/devguides/collection/ga4/reference/config):

  | Landing query (allowlist) | GA4 field |
  |---|---|
  | `utm_source` | `campaign_source` |
  | `utm_medium` | `campaign_medium` |
  | `utm_campaign` | `campaign_name` |
  | `utm_content` | `campaign_content` |
  | `utm_term` | `campaign_term` |

  Set them on `gtag('config', measurementId, { send_page_view: false, campaign_source, … })` or on that first `page_view`. Later SPA navigations in the same session must not overwrite them. **Account first touch** (AN-10 `first_utm_*`) is a separate stored record; do not copy it onto `campaign_*` for this session.
- In GA4 Admin, keep enhanced measurement's "page changes based on browser history events" **off**.

**Acceptance criteria**
- Starting at `/` and clicking Drills → History → Tutorials → Playground → Home sends one `page_view` per screen, with `page_path` `/drill`, `/stats`, `/tutorials`, `/playground`, `/` (`setupRoutes()` registers those paths in `src/app.ts` lines 706–757).
- Browser Back and Forward each send one `page_view`.
- The initial load of a clean SPA path sends exactly one `page_view` for that path.
- Opening `/index.html?route=/drill&utm_source=test&utm_medium=qa&utm_campaign=tracking-check&drill=EDGE_NOTATION_DRILL&lesson=2&count=5` in a **clean** session sends **exactly one** `page_view` with `page_path` `/drill` (never `/index.html`), GA4 `campaign_source=test` / `campaign_medium=qa` / `campaign_name=tracking-check`, no `email`/`token` in telemetry, first-touch stored separately, `#drill-select` = `EDGE_NOTATION_DRILL`, `#pair-count` = `5` (`updateDrillDescription` in `src/ui/renderer.ts` lines 81–83; `notationCountFromUrl()` in `src/app.ts` lines 1825–1827), and `captureLessonFromUrl()` (`src/ui/lesson-practice.ts` lines 23–35) stores lesson 2. A matching **clean** static landing (`/intro.html?utm_source=test&utm_medium=qa&utm_campaign=tracking-check`) has the same campaign fields and one `page_view`.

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

**Implementation:** **Committed (§10):** send the full opaque Firebase UID. Today `setUserId` shortens (`userId.substring(0, 8) + '...'`, lines 114–117). Callers: Google/email sign-in and sign-up (`src/services/auth-service.ts` lines 80, 95, 111), `onAuthStateChanged` restore (line 207), logout (lines 151 and 217). Change to `window.gtag('set', 'user_id', userId)` with the full UID. Do not hash or shorten. Do not assume 28 characters. Document in `public/privacy.html` that an opaque account identifier is sent to GA4 (never email or `displayName`). Keep a **disabled-branch regression test** that would fail if `user_id` were omitted, so a future privacy change is explicit; do not ship the disabled path.

**Acceptance criteria** (enabled; §9.2 matches)
- For a signed-in user, the `user_id` sent to GA4 equals `auth.currentUser.uid` exactly (opaque, no `"..."`, no length assumption).
- Restored sign-in on a lesson page (`/dist/ui/lesson.js` plus `onAuthStateChanged` in `src/auth-pages.ts` / auth UI) sets the same `user_id`.
- Switching accounts (`identity-changed` / `handleIdentityChange` in `src/app.ts` lines 437–440 and 471+) replaces `user_id` with the new UID.
- After sign-out, `user_id` is cleared (`null`).
- `public/privacy.html` states that a non-email account id may be sent to Google Analytics.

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
   Rewrite the URL **before** `handleRouteChange`, so `selectDrillFromUrl()` (`src/app.ts` lines 913–923), `captureLessonFromUrl()` (`src/ui/lesson-practice.ts` lines 23–35), and `updateDrillDescription()` (`src/ui/renderer.ts` lines 81–83, which reads `count`) still see `?drill=`, `?lesson=` and `?count=` on `window.location.search`. Do not keep those values only in memory while stripping them from the bar if they are needed for a reload.
2. Replace internal `index.html?route=X` links with clean paths: `index.html?route=/` → `/`, `index.html?route=/drill` → `/drill`, `index.html?route=/stats` → `/stats`, `index.html?route=/playground` → `/playground`. In `public/guides/progress-tracking.html` the links are `../index.html?route=/`.
3. In `public/tutorials.html` (lines 249–265) remove or update the script that rewrites links containing `route=` into `index.html?route=...`.
4. Campaign links must always use clean paths (tracking plan section 5).

**Acceptance criteria**
- Opening `/index.html?route=/drill&utm_source=test&utm_medium=qa&utm_campaign=tracking-check` (clean session) ends on `/drill?utm_source=test&utm_medium=qa&utm_campaign=tracking-check`. GA4 shows **one** `/drill` `page_view` with `campaign_source=test`, `campaign_medium=qa`, `campaign_name=tracking-check`. First-touch storage (AN-10) records the same allowlist **separately**. An extra `email=` or `token=` query param must not appear in `page_location` or campaign fields.
- Opening `/index.html?route=/drill&utm_source=test&drill=EDGE_NOTATION_DRILL&lesson=2&count=5` sends exactly one `/drill` `page_view` (AN-3), keeps campaign data, and preselects five Edge Notation questions.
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

### AN-9: Instrument the live course path, tracing completions, and `activated_learner` (P0 Pre-Launch)

**Files:** `src/app.ts`, `src/ui/lesson.ts`, `src/ui/tracing-renderer.ts`, `src/ui/smart-cube-renderer.ts`, `src/services/analytics.ts`. Do **not** treat `src/onboarding/onboarding-app.ts` as the public course entry. Verified: no `onboarding-app` string in any `public/*.html`; `public/index.html` line 1000 loads `../dist/app.js` only. The live path is the Playwright spec `tests/e2e/learning-path.spec.ts` (“new user reads lesson 1 and reaches the letter drill”): `#home-start-cta` → `/intro.html` → `2. Letters` → `Five edge letters`. If the overlay is wired later, keep its events separate from course-path events.

**Implementation — course path (what learners actually enter)**
- Define events on the **current** path:
  - `course_start`: first Lesson 1 (`/intro.html`) view for this identity. `trigger`: `home_cta` when `handleHomeStartCta()` navigated (`src/app.ts` lines 786–791), `course_map` from the new SEO-4 map, `direct` for a campaign URL on Lesson 1. Once per identity. Hook `trackLessonPage()` in `src/ui/lesson.ts` lines 143–165 (`currentLessonNumber()` reads `.lesson-top span` “Lesson N of 10”).
  - `course_skip`: only an **explicit** jump. The live control is `public/intro.html` lines 57–63 (`<summary>Already know some of this?</summary>` links to lesson 5, 6, `/drill`, `/tutorials`). **A direct campaign landing on Lesson 2 (`/lettering-system.html`) must not send `course_skip`.**
- Test Home → Lesson 1 → Letters → five edge letters (same steps as `learning-path.spec.ts`), plus `/lettering-system.html?utm_source=test&utm_campaign=launch-2027-01` (no skip).

**Implementation — completion (every drill family)**
- Send `training_session_complete` through **one** helper in `analytics.ts`. **Completion = the attempt was graded**, not that it was saved, and not that every answer was correct (0% still qualifies). Saving to `sessions` / `notation_sessions` stays a separate persistence step (today flash/memo/notation couple grade+save in one handler).
  | Family | Start today | Grade / complete today | Required complete |
  |---|---|---|---|
  | Notation | `handleStartNotationSession` (`src/app.ts` ~1353) | `handleSaveNotation` line 2047 **after** `finalizeNotationSession` | Same helper after the set is graded (`showNotationResults`); fire even if save fails |
  | Flash / color memo | start handlers | lines 1247 and 1637 after `finalizeSession` / `finalizeColorMemorizationSession` | Same helper after recall is graded |
  | Tracing | `handleStartTracingSession` line 1386 `training_session_start` | **none** — `handleTracingSubmission` (tracing-renderer.ts 186–221) displays score only | Call the helper from `handleTracingSubmission` after a non-empty sequence is validated (correct or incorrect). Empty sequence (line 193–196) is invalid: no complete. `handleCancelTracing` (app.ts 1405–1414) and Back: no complete. New scramble that is graded again: one additional complete |
  | Smart cube | start in `smart-cube-renderer.ts` | line 214 after `saveSession` | Same helper; still fire if save throws (today the complete is inside the `try` with save, lines 212–223) |
- Weekly drill completers and `activated_learner` use this graded complete event, **including tracing**, so LP-1 `/practice/edge-tracing.html` landings count.
- Add `account_state` (`guest` / `signed_in`) and `drill_family` (`notation` | `memorization` | `tracing` | `smart_cube`).

**Implementation — first-time activation (guest → account is one learner)**
- On the first qualifying `training_session_complete` for this **learner**, send `activated_learner` once (`drill_type`, `days_since_first_visit`). Independent localStorage and server flags would double-count a guest who later signs up. Use one activation record:
  - Guest: `bld_activation` in localStorage `{ sent: true, first_visit_ts, first_complete_ts, client_id }`.
  - On a **successful** AN-10 claim of that guest session, **atomically** copy `sent`, `first_visit_ts`, and `client_id` onto `users` (`activated_at`, `first_visit_at`, `activation_client_id`). Then clear the guest copy. The signed-in complete must **not** emit a second `activated_learner`.
  - If the guest never completed, the first signed-in complete emits `activated_learner` as usual.
- **Seven-day return stitch.** Completions before and after sign-up belong to `users.id`. AN-5 is **enabled**: after claim, GA4 User-ID is the Firebase UID. Still persist `activation_client_id` so warehouse reports can stitch a guest day-1 complete to a day-2 complete on another browser if User-ID is missing on one event.
- Mark `activated_learner` and `training_session_complete` as GA4 key events.
- Add `first_blind_solve_report` on an explicit learner action (for example a control on Lesson 9 / 10). Do not infer it from drills.

**Acceptance criteria**
- Home → Lesson 1 → Letters → five edge letters sends `course_start` (once), the expected `lesson_view`s, `training_session_start` / `training_session_complete` for the edge drill, and `activated_learner` on that first complete if it is the identity’s first.
- A direct campaign landing on Lesson 2 sends `lesson_view` and does **not** send `course_skip`.
- First-ever graded edge trace and first-ever graded corner trace each send `training_session_complete` (and `activated_learner` only on the first of them per identity).
- An invalid tracing submission and a cancelled drill send no complete. A graded retry sends exactly one additional complete.
- A new identity that completes a drill sends `activated_learner` once; later completions for that identity do not.
- **Guest → account:** complete as a guest on day 1, sign up, then complete again on day 2 from **another browser**. Expect two `training_session_complete`, **one** `activated_learner`, and **one** weekly returning learner (the two days stitch). An unrelated account created on the original browser remains independent (no inherited activation or first touch).

### AN-10: Capture first-touch attribution and store it on the account (P0 Pre-Launch)

**Files:** new `src/services/attribution.ts`; entry points `src/app.ts`, `src/ui/lesson.ts`, `src/auth-pages.ts`, and the new static analytics script from AN-1; `src/services/api-client.ts`; `backend/src/models/user.py`, `backend/src/core/auth.py`, `backend/src/api/routes/users.py`, `backend/src/schemas/user.py`; new Alembic migration `backend/alembic/versions/006_add_user_attribution.py` (revises `005`).

Keeping query parameters in the **browser URL** (AN-6) does not mean every value belongs in GA4, account storage, or an affiliate sub-ID. Follow [Google Analytics PII guidance](https://support.google.com/analytics/answer/6366371?hl=en).

**Implementation**
1. **Campaign-field allowlist (client and server).** Persist and forward only:
   `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`.
   Validate: max 100 characters, charset `[A-Za-z0-9._~-]`, strip control characters. Drop unknown keys. Never copy `email`, `token`, `code`, `state`, `password`, or other query values into telemetry, `users`, leads, or sub-IDs.
2. **Sanitize URLs and referrers.** For `page_location`, `page_path`, `first_landing_path`, and `first_referrer`: origin + pathname only. Strip query strings and fragments. If a referrer host is this site, store path only. Drop the referrer if it still looks like an identifier (contains `@` or a JWT-shaped token).
3. **Guest capture.** On the first page load with no signed-in user and no **pending** guest record, create a pending record (allowlisted UTMs, sanitized referrer, landing path, `created_at`, optional `expires_at` = created + 30 days, plus activation fields from AN-9). Run this **before** `router.init()`. If there are no UTMs, still save referrer and landing path. Never overwrite a pending record in that guest session.
4. **Guest record lifecycle (one state at a time).**

   | State | Meaning | Local copy | Next step |
   |---|---|---|---|
   | `pending` | Guest attribution (+ optional activation) not yet written to an account | Keep | Expire at `expires_at`, or move to `claim_in_progress` on `sign_up` |
   | `claim_in_progress` | PUT attribution in flight, **bound to that Firebase UID** | Keep until success or abandon | Retry only for the **same** UID |
   | `claimed` | Server accepted the atomic write | **Delete** the guest copy immediately | Stop; later guests on this browser start a new `pending` only after logout |
   | `abandoned` | Logout, account switch, expiry, or a claim that will not be retried | **Discard** | Do not attach to the next user |

   - **Successful claim:** new account (or `sign_up` with empty `first_landing_path`) + pending record from this session → atomic `UPDATE` → `claimed` → clear local copy (AN-9 activation travels in the same write).
   - **Failed claim then a different account:** mark `abandoned`, discard the guest copy, do **not** send it with the second account’s sign-in. The original UID may retry while still `claim_in_progress`.
   - **Existing accounts with empty attribution:** do **not** backfill from a later `pending` guest on a shared browser.
   - First write is **atomic**: `UPDATE users SET … WHERE id = :id AND first_landing_path IS NULL` returning the row. Concurrent claims: one write wins.
5. **Events.** Attach allowlisted `first_utm_source` and `first_utm_campaign` to `sign_up` (AN-4) and later to revenue events. Affiliate sub-IDs (AF-3) use the same allowlist.
6. **Backend columns** (nullable) on `users` (`backend/src/models/user.py` today has no UTM fields): `first_utm_source`, `first_utm_medium`, `first_utm_campaign`, `first_utm_content`, `first_referrer` (sanitized), `first_landing_path`, `first_touch_at`, plus activation stitch fields from AN-9 (`activated_at`, `first_visit_at`, `activation_client_id`). Use `User.id` (UUID PK) in the atomic `UPDATE`, keyed from `firebase_uid`. Attribution and activation for a new account should travel in **one** write when both are present.
7. **Save once.** `PUT /api/v1/users/me/attribution` (authenticated) applies the atomic write above.
8. Update `public/privacy.html`: campaign source and landing **path** (not raw URLs with query strings) may be stored with an account.
9. **Migration tests** run on a **disposable** database in CI (`alembic upgrade head` and `alembic downgrade -1`). Do **not** make rollback of production attribution data part of launch verification.

**Acceptance criteria**
- Visiting `/intro.html?utm_source=reddit&utm_medium=social&utm_campaign=launch-2027-01` stores those allowlisted values as guest first touch; a later visit with different UTMs does not change them in the same guest session.
- A URL that also has `email=` or `token=` still stores only allowlisted UTMs. GA4 `page_location` / referrer and the `users` row contain no email or token.
- A new account created in that guest session gets those values; `sign_up` carries `first_utm_source=reddit`. After claim, a second account created in the same browser does **not** receive the first learner’s campaign.
- Two competing first writes for one account: exactly one set of values persists.
- An existing account with empty attribution that later signs in on a browser with a guest record is **not** backfilled.
- A second call to the attribution endpoint does not overwrite stored values.
- A **failed** claim followed by a **different** account signing in on the same device does not copy the first guest campaign onto the second account; the local guest copy is discarded.
- Migration upgrade/downgrade succeeds on a disposable database in CI.

---

## 5. P0: SEO, social share previews and homepage conversion

### SEO-1: One raster share image on every page (P0 Pre-Launch)

**Files:** `public/og-image.jpg` (exists, 1200×630), optionally new `public/og-image.png`; every HTML file in `public/` and `public/guides/` that has `og:image`.

**Current state (26 Dec 2026):** `/og-image.jpg` returns 200 and is 1200×630. Pages still pointing at `/og-image.svg`: `public/index.html` (also JSON-LD `"screenshot"`, line 128), `public/intro.html`, `public/lettering-system.html`, `public/guides/first-blind-solve.html`, `public/guides/parity.html`, `public/guides/practice-and-troubleshooting.html`, `public/guides/solving-corners.html`, `public/guides/solving-edges.html`, `public/guides/speffz-notation.html`, `public/guides/tracing-corners.html`, `public/guides/tracing-edges.html`.

**Implementation**
- Point every `og:image` and `twitter:image` at `https://blindfoldcubing.com/og-image.jpg` (absolute URL). Update the JSON-LD `screenshot` too.
- Add `og:image:width` = `1200`, `og:image:height` = `630`, `og:image:alt`, and `twitter:card` = `summary_large_image` with `twitter:title`, `twitter:description` and `twitter:image` on every indexable page (most lesson pages lack Twitter tags today).
- **Committed (§10):** P0 uses the existing live 1200×630 `/og-image.jpg` on every page. Do not block P0 on a new beginner-focused visual. Revisit a custom image later only if share CTR warrants it; a new file name would then be required so social caches refresh.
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
- Fix the beginner hint on the drill picker: `public/index.html` line 318 is `New here? Start with <a href="/lettering-system.html">lesson 2: Letters</a>, or try <a href="/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5">five edge letters</a>.` Point the lesson link at Lesson 1 (`/intro.html`).
- Tag the course map links and "Start with Lesson 1" with `data-cta-id` for AN-8 (`placement: course_map`).
- Keep the hero CTA behaviour from `getHomeStartCta()` (returning learners see "Continue: N. Title").

**Acceptance criteria**
- On `/`, a first-time visitor sees all 10 lessons in order directly below the hero, and the first lesson link goes to `/intro.html`.
- `grep -rn "lesson 2: Letters" public/ src/` returns no matches.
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

This is **in the P0 gate**. Record configuration evidence (date, operator, screenshot or console note) in the campaign tracker; it is not a code change.

- Confirm the sitemap is submitted in Google Search Console and check coverage for the lesson pages.
- Import the Search Console property into Bing Webmaster Tools.
- Link Search Console to GA4.

**Acceptance criteria:** Gadi confirms and links GA4 (`G-0S54NJRN55`), Google Search Console, and Bing Webmaster Tools, and files verification evidence in the campaign tracker. SEO-7 stays open until that evidence exists; P0 / §9.3 is not closed without it. This is an operational action, not a code change.

---

## 6. P1: Retention, lead capture and organic launch assets

### LC-1: Email capture with a printable Speffz sheet and a 7-day plan (P1 Launch & Revenue v1)

**Files:** new form component (for example `src/ui/lead-capture.ts`), placements in `public/index.html` (below the course map), `public/guides/speffz-notation.html`, and lesson pages; `src/services/api-client.ts`; new backend route `backend/src/api/routes/leads.py`, model `backend/src/models/lead.py`, schema, repository; Alembic migration; `backend/src/main.py` (register router); `public/privacy.html`.

**Implementation**
- Offer: "Get the printable Speffz sheet + 7-day path to your first blind solve." **Always** render the full 7-day plan on the confirmation page (static HTML is enough) so delivery does not wait on email. **Committed (§10):** keep the mailer behind a thin backend interface (Resend, Brevo free tier, or equivalent). Email the plan when that provider is configured; never block showing the offer on email setup.
- Deliver the Speffz sheet right away (link to `/guides/speffz-notation.html`, which already has a print button).
- Fields: email, optional experience level, hidden first-touch fields (AN-10 allowlist only), and an **unchecked** consent checkbox: "Email me the plan and occasional practice tips. Unsubscribe anytime." Store `consent_at` and the consent text version.
- Backend: `leads` table with `id`, `email` (unique, lowercased), `consent_at`, `consent_version`, `source_page`, `first_utm_source`, `first_utm_medium`, `first_utm_campaign`, `first_landing_path`, `created_at`, `unsubscribed_at`. `POST /api/v1/leads` is public; rate-limit it (nginx/edge `limit_req` or app level), validate email format, and return the same success response for an existing email so the endpoint does not reveal who is subscribed. Do not send a second marketing email on duplicate submit.
- Export: an admin-only CSV export (script or protected endpoint) for the newsletter tool. **Exclude** rows with `unsubscribed_at` set.
- Unsubscribe link in every email; honour it before the next send and in the export.
- GA4: `lead_submit` with `placement`, `source_page`, `first_utm_source`, `first_utm_campaign`. Never send the email address to GA4. Mark `lead_submit` as a key event.
- Update the privacy page: what is stored, why, how to unsubscribe or delete.

**Acceptance criteria**
- Submitting a valid email with consent stores one `leads` row with consent time and first-touch fields, shows the Speffz sheet link, **shows or emails the 7-day plan**, and sends one `lead_submit`.
- If email delivery fails, the confirmation page still contains the 7-day plan, and the failure is logged; the learner is not told the plan was emailed.
- Submitting without the consent box checked is rejected with a clear message.
- Invalid emails are rejected; repeated submissions of the same email do not create duplicates and do not send another marketing email.
- The marketing CSV export contains subscribed leads only (unsubscribed addresses are suppressed).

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

Affiliate commissions in cubing are small (Cubezz lists tiers from 1% base up to 5% for top affiliates; Amazon Toys about 3%; SpeedCubeShop and TheCubicle have no confirmed public affiliate rate). Affiliate links are a low-effort first step; the paid product and Pro tier are where margin comes from. **Committed (§10):** $0 paid ads for the initial organic + tagged-pilot wave. Revisit small paid tests only after the Phase 2 digital product is live.

### 7.1 Phase 1: Affiliate links (P1 Launch & Revenue v1)

#### AF-1: Disclosed affiliate placements on Lessons 9 and 10 (P1)

**Files:** `public/guides/first-blind-solve.html`, `public/guides/practice-and-troubleshooting.html`, new `src/services/affiliate.ts` (or add to `analytics.ts`), `src/ui/lesson.ts`.

**Implementation**
- Lesson 9 "What you need" already says "A blindfold, or a towel if you do not have one." Add a small "Gear for your first blind solve" box: a blindfold (about $2) and, optionally, a Bluetooth smart cube (about $30) for the Blind Sequence drill, noting that smart-cube drills need Chrome or Edge.
- Lesson 10: a short "Optional gear" note next to the smart-cube drill mentions.
- Disclosure next to each box: "Some links are affiliate links. If you buy through them, we may earn a small commission at no extra cost to you."
- Links use `rel="sponsored noopener"` and `target="_blank"`.
- Only link to programs that are confirmed active. **Committed (§10):** apply to Cubezz (global) and reach out to SpeedCubeShop and TheCubicle; target English-speaking cubing regions (US / EU / global).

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
- **Committed (§10):** hosted checkout via a **merchant of record** (Paddle or Lemon Squeezy) so global VAT / sales tax is handled by the provider. Do not use Stripe as the merchant of record for v1.
- Delivery: a download link sent by email or shown after payment, tied to the order.
- Guest checkout is allowed; if the buyer is signed in, attach `user_id`.

**Acceptance criteria**
- A test-mode purchase completes, the buyer receives access, and one `orders` row is stored with provider transaction ID, amount, currency and first-touch fields.

#### DP-2: Checkout and purchase events (P2)

**Implementation**
- Client: `pricing_view` (`placement`, `plan_shown`), `upgrade_click` or buy click (`plan_id`, `placement`), `begin_checkout` (`currency`, `value`, `items[]`, `plan_id`, `billing_period: one_time`), `add_payment_info` where the provider exposes it.
- **Server:** the payment provider webhook sends `purchase` to GA4 through the Measurement Protocol with `transaction_id` (provider transaction id), `currency`, `value`, `items[]`, `plan_id`, `billing_period`, `first_utm_source`, `first_utm_campaign`. Pass the GA4 `client_id` and first-touch data into the checkout session metadata so the webhook can attribute the purchase.
- **Separate order identity from webhook idempotency.** A transaction can have one purchase and several **partial** refunds. Do not deduplicate all analytics events solely by transaction ID (that would drop legitimate refunds).
  - Orders are unique on `(provider, provider_txn_id)`.
  - Webhook **deliveries** are unique on `(provider, provider_event_id)`: persist each delivery, skip if that event id was already processed.
  - Each refund is its own row, unique on `(provider, provider_refund_id)`, with `amount_usd` and a `refund` Measurement Protocol event (`transaction_id` = original purchase, `value` = this refund, `refund_id` = provider refund id).
- Webhook handlers verify the provider signature.
- Mark `purchase` as a key event.

**Backend tables**
- `orders`: `id`, `user_id` (nullable), `email`, `provider`, `provider_txn_id` (unique per provider), `amount_usd`, `currency`, `status`, `plan_id`, `first_utm_source`, `first_utm_campaign`, `created_at`.
- `refunds`: `id`, `order_id`, `provider`, `provider_refund_id` (unique per provider), `amount_usd`, `currency`, `created_at`.
- `webhook_events`: `id`, `provider`, `provider_event_id` (unique per provider), `type`, `processed_at`.

**Acceptance criteria**
- A test purchase produces exactly one `orders` row and one `purchase` in GA4 even if the buyer closes the tab before the success page.
- One purchase plus two **distinct** partial refunds stores two `refunds` rows; GA4 shows one `purchase` and two `refund` events; net amount (`order.amount_usd` − sum of refunds) reconciles with the provider.
- Replaying the purchase webhook and each refund webhook does not create duplicate rows or duplicate analytics events.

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

Use the campaign tracker columns and formulas from the tracking plan: revenue = paid + subscription + affiliate + other − refunds; CAC = spend ÷ paying customers; cost per first-time activation = spend ÷ `activated_learner` count; cost per weekly returning learner as the learning CAC analogue; ROAS = revenue ÷ spend; affiliate EPC = affiliate revenue ÷ affiliate clicks. Affiliate revenue is estimated at click time and replaced with actual commissions by sub-ID when partner statements arrive.

If paid ads run after Phase 2, import GA4 key events (`purchase`, `sign_up`, `training_session_complete`, `affiliate_click`) into Google Ads.

---

## 8. Event reference (new and changed)

| Event | Phase | Trigger | Key parameters |
|---|---|---|---|
| `page_view` | P0 | Every static page (AN-1) and each **resolved** SPA route (router-owned; AN-3) | `page_path`, `page_title`, `page_location` (path only) |
| `sign_up` | P0 | New account (email or first Google sign-in) | `method`, `had_guest_sessions`, `first_utm_source`, `first_utm_campaign` |
| `user_sign_in` | P0 | Returning login only | `method` |
| `cta_click` | P0 | Primary CTA click | `cta_id`, `placement`, `destination` |
| `course_start` | P0 | First Lesson 1 view for this identity | `trigger`: `home_cta` \| `course_map` \| `direct` |
| `course_skip` | P0 | Explicit jump only (`public/intro.html` “Already know some of this?”); **not** a Lesson 2 deep link | `from_lesson`, `to_path` |
| `activated_learner` | P0 | First qualifying `training_session_complete` per identity | `drill_type`, `days_since_first_visit` |
| `training_session_complete` | P0 | Graded attempt, including tracing | `drill_type`, `drill_family`, `account_state` |
| `first_blind_solve_report` | P0 | Learner self-reports a first blind solve | `placement` |
| `lead_submit` | P1 | Email capture or waitlist success | `placement`, `source_page`, `first_utm_source`, `first_utm_campaign` |
| `affiliate_click` | P1 | Affiliate link click | `partner`, `partner_program`, `placement`, `page_path`, `product_id`, `affiliate_sub_id`, `first_utm_source`, `first_utm_campaign` |
| `pricing_view` | P2 | Pricing or product page view | `placement`, `plan_shown` |
| `upgrade_click` | P2 | Buy, upgrade or waitlist CTA | `plan_id`, `placement` |
| `begin_checkout` / `add_payment_info` | P2 | Checkout started / payment details submitted | `currency`, `value`, `items[]`, `plan_id`, `billing_period` |
| `purchase` | P2 | Payment webhook (server), once per order | `transaction_id`, `currency`, `value`, `items[]`, `first_utm_source`, `first_utm_campaign` |
| `refund` | P2 | Each refund webhook (server), once per `refund_id` | `transaction_id`, `refund_id`, `currency`, `value` |
| `subscription_start` / `subscription_renew` / `subscription_cancel` | P2 | Subscription webhooks (server) | `plan_id`, `billing_period`, `value`, `currency` |

Keep existing drill event **names** (`training_session_start`, `training_session_complete`, …) so historical data stays comparable. Do not attach unused `onboarding_*` overlay events to the P0 gate. Never send emails, names, tokens or raw query strings to GA4.

---

## 9. Verification and QA checklist

### 9.1 Automated (CI / disposable database)
- `npm test` passes, including `src/tests/course-pages.test.ts`. Extend it to check: raster `og:image` on every page, no `index.html?route=` links, unique titles, sitemap contains no SPA routes other than `/`.
- Unit tests for `router.init()` query preservation (AN-6), first-touch allowlist and claim rules (AN-10), and sub-ID building (AF-3).
- Backend tests for the attribution endpoint (atomic write-once, no backfill of existing empty accounts, two competing writes) and leads endpoint (consent required, duplicates, unsubscribed excluded from export).
- Alembic `upgrade head` and `downgrade -1` on a **disposable** database only. Not part of production launch verification.
- `npm run test:e2e` passes. Suggested new Playwright specs in `tests/e2e/`:
  - `analytics.spec.ts`: stub `window.gtag` (or read `window.dataLayer`) and assert one `page_view` per static page and per resolved SPA route.
  - `utm-route.spec.ts`: open `/index.html?route=/drill&utm_source=test&drill=EDGE_NOTATION_DRILL&lesson=2&count=5` and assert exactly one `/drill` `page_view`, retained campaign data, and five preselected edge questions. Also assert that an extra `email=` query param does not appear in telemetry.
  - `seo-status.spec.ts`: use `request.get()` to assert 404 for unknown paths and 200 for SPA routes.
  - `homepage-course-map.spec.ts`: the 10 lessons appear below the hero and link to Lesson 1 first.
  - `course-path.spec.ts` (or extend `tests/e2e/learning-path.spec.ts`): Home → Lesson 1 → Letters → five edge letters fires `course_start` once; `/lettering-system.html?utm_campaign=x` does not fire `course_skip`.
  - `tracing-complete.spec.ts`: first graded edge trace and first graded corner trace send `training_session_complete`; empty submit and `#back-to-menu` / Escape cancel do not; a second graded submit sends one more complete.

### 9.2 Manual, on production after deploy
Keep these checks on production. Do not run migration downgrades against production.

1. **GA4 DebugView** (append `?debug_mode=1` or use the GA Debugger extension):
   - `/intro.html?utm_source=test&utm_medium=qa&utm_campaign=tracking-check&debug_mode=1` → one `page_view`, session source `test`.
   - `/features.html`, `/tutorials.html`, `/privacy.html`, `/guides/progress-tracking.html`, `/guides/speffz-notation.html` → one `page_view` each.
   - `/` → one `page_view`, and one `gtag/js` request in the Network tab.
   - Navigate `/` → `/drill` → `/stats` → back → forward → one `page_view` per step.
   - Legacy URL in AN-3/AN-6: exactly one `/drill` view.
   - New email account → `sign_up`; returning login → `user_sign_in`.
   - **User-ID (AN-5 enabled):** `user_id` equals the live opaque Firebase UID (lesson-page restore, account switch, logout clears).
2. **UTM preservation:** `/index.html?route=/drill&utm_source=test&utm_medium=qa&utm_campaign=tracking-check` ends with the UTMs in the URL; telemetry has allowlisted fields only.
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
6. **Search Console / Bing / GA4 link (SEO-7):** file evidence that the sitemap is submitted, Bing imported the property, and Search Console is linked to GA4.
7. **Revenue (when live):** click each affiliate link and check `affiliate_click` and the sub-ID in the outbound URL; run a test-mode purchase and two partial refunds plus replays (DP-2).

### 9.3 P0 launch gate (broad campaign)
All of AN-1 … AN-10 and SEO-1 … **SEO-7** pass on production (SEO-7 as recorded configuration evidence). **§9.4 has a recorded pass** on the **same** release-candidate SHA that will be advertised, including desktop and 375px (file date, SHA, operator, and viewport in the campaign tracker). If the build changes after the tagged pilot, rerun the affected §9.4 checks before any broad link is posted.

Every planned **broad** campaign link uses clean paths with convention-compliant UTMs. The 2–4 week baseline **start date** is recorded; it is not a gate on the tagged pilot in §1. The tagged pilot still uses the **narrower** gate in §1 (tracking + §9.4 on that RC) and does not wait for the baseline.

Migration rollback is **not** in this gate.

### 9.4 Learner readiness (release candidate, before a broader campaign)

Proposed regression checks for the **current** build (not simulated accounts). `tests/e2e/signed-in-*.spec.ts` used fake accounts; course and identity code has moved since (`handleIdentityChange`, `bld_course_progress_v3`). Verify on the release candidate at **desktop and 375px**. Wave 1: the 10-lesson course and core drills stay free. A recorded pass of this list is a **§9.3 prerequisite for a broad campaign**. The tagged pilot in §1 may start after this list passes on that RC; expanding distribution still waits on the §1 decision table and a fresh §9.4 pass if the build moved.

- [ ] **First guided exercise, guest, no smart cube.** Repeat `tests/e2e/learning-path.spec.ts` “new user reads lesson 1 and reaches the letter drill” on a cleared guest profile: `#home-start-cta` (“Start learning”) → `/intro.html` (Lesson 1 of 10) → Letters → “Five edge letters” → `#drill-select=EDGE_NOTATION_DRILL` and `#pair-count=5` → finish the five-piece set. Do this on a wide viewport and at 375px. Do not use Letter Execution / Blind Sequence (`src/ui/smart-cube-renderer.ts` / GAN).
- [ ] **Weak vs strong notation, new sticker.** After a five-edge set, `recommendNextAction()` (`src/services/notation-recommendation.ts` lines 22–58) must show review below 60% (`#notation-review-panel`, `pickTransferEdge` so the highlighted pair is a **different** missed sticker) and continue at ≥80% (`#notation-recommendation`). Confirm both with a newly generated sticker pair, not the same example twice.
- [ ] **Resume and account switch.** After completing Lesson 1, Home CTA is “Continue: …” (`getHomeStartCta` in `src/services/learning-path.ts`; covered in the same e2e file). Sign in as user B (or `identity-changed`): `handleIdentityChange` (`src/app.ts` lines 471–495) calls `writeActiveAccountId`, `clearAccountDependentView()` (`src/ui/renderer.ts` line 806), and `cancelUnsavedPractice` so user A’s history, notation, and course progress are not shown.
- [ ] **Failed save / history + report.** Today save failures only `showNotification('Error saving session', 'error')` (`src/app.ts` lines 1263–1267, 1655–1656, 2072–2073) with no retry. Add a recovery action (retry save or keep the graded result on screen). Add a “this lesson is confusing” control on lesson pages (`src/ui/lesson.ts`) that does **not** send free text to GA4. Neither exists on `main` yet; this box fails until they do.
- [ ] **Campaign dashboard.** A GA4 Exploration or the campaign tracker must show four separate series: `training_session_start`, `training_session_complete`, weekly returning learners (§1), and `first_blind_solve_report`. Starting a drill is not completing it; returning is not first-time activation.

---

## 10. Committed decisions

Locked in 26 Dec 2026 (Gadi). P0 implementation proceeds from these choices.

| # | Topic | Decision |
|---|---|---|
| 1 | Primary broad-campaign goal | **Weekly returning learners** (primary learning metric, §1). First-time activation (`activated_learner`) is tracked separately as acquisition. |
| 2 | Paid / sponsorship budget | **$0 paid ads** for the initial organic + tagged-pilot wave. Revisit small paid tests only after the Phase 2 digital product is live. |
| 3 | Affiliates and regions | Apply to **Cubezz (global)** and reach out to **SpeedCubeShop** and **TheCubicle**. Target English-speaking cubing regions (US / EU / global). |
| 4 | Email provider (LC-1) | Keep the mailer behind a **thin backend interface** (e.g. Resend or Brevo free tier). **Always** deliver the 7-day plan on the confirmation page so launch is not blocked on email setup. |
| 5 | Payment provider (DP-1 / DP-2) | **Merchant of record** (Paddle or Lemon Squeezy) so global VAT / sales tax is handled automatically. |
| 6 | GA4 `user_id` (AN-5) | **Enabled:** send the full Firebase UID as GA4 `user_id`. Document in `public/privacy.html`. Keep a disabled-branch regression test ready; do not ship the disabled path. |
| 7 | Share image (SEO-1) | P0 uses the existing live 1200×630 `/og-image.jpg` on every page. Revisit a custom beginner-focused visual later if share CTR warrants it. |
| 8 | GA4 and Search Console (SEO-7) | **Operational:** Gadi confirms and links GA4 (`G-0S54NJRN55`), Google Search Console, and Bing Webmaster Tools, and files verification evidence before the broad-launch gate (§9.3). |
