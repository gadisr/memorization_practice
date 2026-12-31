# Tutorials and onboarding review (logged out)

**Date:** 2026-12-25  
**Site:** https://blindfoldcubing.com  
**State:** Logged out (fresh browser, site storage cleared; header showed Login/Sign Up)  
**Purpose:** Document verified bugs and beginner/UX findings so the owner can write a fix plan. **No application code was changed.**

Code notes below are **observations from this repository**, not implemented fixes.

---

## Context and scope

1. All 10 lessons of the `/tutorials` course plus the Speffz reference sheet (`/guides/speffz-notation.html`), read as a complete beginner who does not know how to solve a Rubik’s cube.
2. End-to-end fresh logged-out onboarding: Homepage → Start learning → Lesson 1 → Lesson 2 interactive puzzle and Skip/Undo → Homepage Continue state → Drills → full Edge Notation drill → Save & Continue → `/stats` → reload persistence → homepage sync nudge.

### Overall health

Every page loaded (HTTP 200) without login walls, console errors, or failed network requests. The only console note was a harmless browser warning about a password field outside a form.

**Observation:** Settings password fields live in `public/index.html` (`#settings-current-password`, `#settings-new-password`) and are not wrapped in a `<form>`. That matches the console note.

### Course map (repo)

| # | Lesson | Live path | Source |
|---|--------|-----------|--------|
| 1 | Introduction | `/intro.html` | `public/intro.html` |
| 2 | Try a tiny blind solve | `/try-blind-solve.html` | `public/try-blind-solve.html`, `src/ui/mini-solve.ts` |
| 3 | Fundamentals | `/lettering-system.html` | `public/lettering-system.html` |
| 4 | Tracing edges | `/guides/tracing-edges.html` | `public/guides/tracing-edges.html` |
| 5 | Tracing corners | `/guides/tracing-corners.html` | `public/guides/tracing-corners.html` |
| 6 | Memorization | `/guides/improve-visualization-memory.html` | `public/guides/improve-visualization-memory.html` |
| 7 | Executing edges | `/guides/solving-edges.html` | `public/guides/solving-edges.html` |
| 8 | Parity and corners | `/guides/solving-corners.html` | `public/guides/solving-corners.html` |
| 9 | Your first blind solve | `/guides/first-blind-solve.html` | `public/guides/first-blind-solve.html` |
| 10 | Practice and troubleshooting | `/guides/practice-and-troubleshooting.html` | `public/guides/practice-and-troubleshooting.html` |
| — | Speffz reference | `/guides/speffz-notation.html` | `public/guides/speffz-notation.html` |

Lesson list and homepage Continue labels: `src/services/learning-path.ts`, `src/ui/tutorials-renderer.ts`, `src/ui/lesson.ts`.

---

## Suggested fix-plan order

| Priority | ID | Finding |
|----------|----|---------|
| High | B1 | Enter submits blank notation answers |
| High | B2 | `/stats` Recent Activity header/cell mismatch |
| Medium | B3 | Top stats cards ignore notation speed (and mix labels with solve metrics) |
| Medium | T1 | No path for true non-solvers |
| Medium | T2 | Incomplete move notation reminder |
| Medium | T3 | Scramble visualization gap |
| Medium | T4 | Diagrams do not highlight moved pieces clearly |
| Medium | T5 | Terms used before they are defined |
| Low | T6 | Memorization leftover + recall method gaps |
| Low | T7 | Speffz “stickers that share a piece” density |
| Low | U1 | Direct `/drill` has no first-drill guidance |
| Low | U2 | Sync nudge only on homepage after a saved session |
| Low | U3 | Older URL slugs / footer About → `/intro.html` |

---

## 1. Bugs (onboarding and drills)

### B1. Enter key submits blank answers in notation drills

- **Priority:** High / Bug
- **Repro:** On `/drill`, start Edge Notation. Submit a wrong answer → Enter shows the correct letter → press Enter again to advance. Pressing Enter slightly quickly submits extra empty `(no answer)` rows for later items, timed at about 0.03–0.20s each.
- **Observed:** Results list shows `(no answer)` with times like 0.07s–0.18s after a burst of Enters during wrong-answer feedback.
- **Suggested fix direction:** Ignore Enter during feedback/transition, debounce Enter between items, and/or refuse empty input.

**Observations (code, not a fix):**

- `#notation-input` keydown in `src/app.ts` always calls `handleNotationSubmit()` on Enter. There is no empty-answer check, in-flight lock, or debounce.
- `handleNotationSubmit()` records `userAnswer` as `input?.value.trim() || ''`, then always schedules the next piece after 1000ms. Extra Enters during that window queue more submits.
- After the timeout, `displayCurrentPiece()` clears the input and focuses it, then restarts the timer. A leftover Enter then submits `''` immediately (matches the 0.07–0.18s rows).
- Results copy `(no answer)` is rendered in `src/ui/notation-renderer.ts` from `attempt.userAnswer || '(no answer)'`.
- Keyboard shortcuts in `src/ui/keyboard-handler.ts` skip `INPUT` targets, so this path is the input listener, not the global handler.

**Primary files:** `src/app.ts` (`handleNotationSubmit`, `displayCurrentPiece`, notation `keydown`), `src/ui/notation-renderer.ts`, `src/services/notation-session-manager.ts`.

---

### B2. Recent Activity table columns are misaligned on `/stats`

- **Priority:** High / Display bug
- **Repro:** Complete a notation drill logged out → Save & Continue → land on `/stats`.
- **Observed:** Four headers (`DRILL TYPE`, `DATE`, `TIME`, `RESULT`) vs seven cells per row (`Today`, `Edge Notation`, `24`, `0.54s`, `12.97s`, `0%`, `-`). Date sits under Drill Type, drill name under Date, count under Time, avg time under Result; the last three cells spill past the header.

**Observations (code, not a fix):**

- Static header in `public/index.html` `#stats-sessions-table-container` has four `<th>`: Drill Type, Date, Time, Result.
- Row builder `renderStatsPageSessionsTable` in `src/ui/renderer.ts` appends seven `<td>` in this order: date, drill name, pair/piece count, average time, total time, accuracy, quality. That order also disagrees with the four headers (JS puts date first; HTML puts Drill Type first).
- Screenshot cells match the JS order: `Today` / `Edge Notation` / `24` / `0.54s` / `12.97s` / `0%` / `-`.
- Save & Continue for a non-lesson notation session navigates to `/stats` via `handleSaveNotation()` in `src/app.ts`.

**Primary files:** `public/index.html` (stats table markup), `src/ui/renderer.ts` (`renderStatsPageSessionsTable`), `src/app.ts` (`handleSaveNotation`, `/stats` route).

---

### B3. Top stats summary cards do not reflect notation drills as solve metrics

- **Priority:** Medium / Display bug
- **Repro:** Same `/stats` page after one Edge Notation session.
- **Observed:** Cards still show Average Solve Time `0.00s`, Success Rate `0.0%`, Best Time `N/A` (Drills Completed may still increment).

**Observations (code, not a fix):**

- Cards are `#avg-solve-time`, `#success-rate`, `#best-time`, `#total-sessions` in `public/index.html`, filled by `renderDashboardStats()` in `src/ui/renderer.ts` from `calculateUserStats()`.
- In `src/services/stats-calculator.ts`, `avgSpeed` and `bestSpeed` use only regular `sessions` (full-solve / pair drills). They ignore `notationSessions`. With only a notation session, average stays `0` and best time stays `N/A`.
- `avgAccuracy` **does** mix notation `accuracy` with regular `recallAccuracy`. After a 0% Edge Notation session, Success Rate `0.0%` can be that drill’s accuracy, not a missing-data path. Labels still say “Solve Time” / “Success Rate” as if they were full solves.
- `totalSessions` counts both session types.

**Primary files:** `src/services/stats-calculator.ts`, `src/ui/renderer.ts` (`renderDashboardStats`), `public/index.html` (stats cards), `src/services/chart-data-processor.ts` (charts already special-case notation vs flash pairs).

---

## 2. Tutorial review (beginner / non-solver)

### What works well (preserve)

- Consistent lesson shell: goal → content → practice → expand-to-reveal “Check yourself” → prev/next. Shared by `public/*.html` lesson pages, `public/course.css`, and `src/ui/lesson.ts`.
- Lesson 2 tiny blind solve (`public/try-blind-solve.html` + `src/ui/mini-solve.ts`) works. Course-map Skip/Undo (`data-mark-skill`) updates `/tutorials` cards (`Skipped` / `Next` in `src/ui/tutorials-renderer.ts`).
- Lesson 3 (`public/lettering-system.html`): 3D cube viewer, Hide Letters toggle, logged-out drill links with `?drill=...&lesson=N`.
- Lesson 6 (`public/guides/improve-visualization-memory.html`): worked story (`vh` = viking with a hat) and Flash Pairs drill work logged out.
- Lessons 7–8 animation players (`cube-anim` / AnimCube in `src/ui/lesson.ts`). Lesson 8 reverse-to-solve (`d` → parity → `P`, then reverse) in `public/guides/solving-corners.html` is a strong self-check.
- Lesson 9 (`public/guides/first-blind-solve.html`) is the strongest end-to-end walkthrough.
- Lesson 10 troubleshooting table (symptom / cause / fix) in `public/guides/practice-and-troubleshooting.html`; drill links load logged out.
- Smart-cube needs are flagged: Bluetooth in Lessons 7 and 9; Chrome/Edge on Lesson 9 (`public/guides/first-blind-solve.html`). Lesson 7 (`public/guides/solving-edges.html`) mentions Bluetooth for the drill but not Chrome/Edge.

---

### Gaps and issues

### T1. No starting point for true non-solvers

- **Priority:** Medium / Content
- Lesson 1 (`public/intro.html`) states you must already solve sighted (“anyone who already solves the cube”, “You can solve the cube with your eyes open”) and offers no primer or external link for people who cannot.
- Lesson 2 repeats the same starting point in the skill map.

**Suggested direction:** Keep the BLD course aimed at sighted solvers, but add a short “can’t solve yet?” box with one or two trusted beginner resources.

**Primary files:** `public/intro.html`, `public/try-blind-solve.html`.

---

### T2. Incomplete move notation coverage

- **Priority:** Medium / Content
- Lesson 1 collapsible “Need a short reminder of the moves?” covers `R`, `R'`, `R2`, `Lw`, `Dw` and the idea that “a letter turns that face”, but never names `U`, `F`, `L`, `D`, `B`.
- Lessons 7–8 assume prime, double, wide moves, and setups such as `R D'` / `Lw2` without a recap.

**Suggested direction:** Complete the Lesson 1 reminder (all six faces) and/or add a compact notation box in Lesson 7.

**Primary files:** `public/intro.html`, `public/guides/solving-edges.html`, `public/guides/solving-corners.html`. Optional: `public/guides/speffz-notation.html`.

---

### T3. Scramble visualization gap

- **Priority:** Medium / UX / content
- Lessons 4 and 9 use the worked scramble `F R2 B D' F' B'`. Diagrams are flat unfolded nets from `figure[data-cube]` via `src/ui/lesson.ts` → `src/ui/cube-diagram.ts`.
- **Observation:** Lesson 4 and Lesson 9 *do* tell the reader to scramble a solved cube (white up, green front). There is still no interactive scramble helper, 3D “apply this scramble” viewer, or step-through of the scramble moves—only the net after the scramble is applied in `diagramState()`.

**Suggested direction:** Add an AnimCube (or similar) that plays the scramble, or a “copy scramble / apply on a solved cube” helper next to the net.

**Primary files:** `public/guides/tracing-edges.html`, `public/guides/first-blind-solve.html`, `src/ui/lesson.ts`, `src/ui/cube-diagram.ts`. Same scramble also appears in `public/guides/tracing-corners.html`.

---

### T4. Diagrams do not visually highlight moved stickers / pieces

- **Priority:** Medium / Visual
- Lesson 2: red left face and red edges against red/orange on yellow can look like wrong colors; nothing says they are the swapped edge pieces. Cube is drawn in `src/ui/mini-solve.ts` (`renderCubeDiagram`).
- Lesson 7: “After one swap” (`data-edges="d"`) and “After v” (`data-edges="v"`) show letters on solved-looking colors. `data-highlight` marks buffer/target letters, not “this sticker just moved.”

**Suggested direction:** Highlight swapped stickers (outline, flash, or before/after color callouts) and add a one-line caption that the red/orange pieces are the ones being swapped.

**Primary files:** `public/try-blind-solve.html`, `src/ui/mini-solve.ts`, `public/guides/solving-edges.html`, `src/ui/cube-diagram.ts`, `src/ui/lesson.ts`.

---

### T5. Terms introduced before they are defined

- **Priority:** Medium / Content
- Lesson 1 names T-perm, modified Y-perm, R-perm, and parity before those algorithms appear (Lesson 7–8).
- Lesson 2 assumes the buffer idea in the interactive solve; Lesson 3 is where buffers are taught (`public/lettering-system.html`).
- Lesson 4 uses “circuit breaking” and “flipped” in headings/body before the dedicated sections fully explain them (`public/guides/tracing-edges.html`).
- Lesson 8’s corner/edge side effects (swap `a`/`d` after parity; edge alg also swaps `B`/`C`) is dense for a first read (`public/guides/solving-corners.html`, also `public/guides/solving-edges.html`).

**Suggested direction:** One-line glosses or “you will learn this in lesson N” links; name algorithms when they are first shown; delay buffer jargon on Lesson 2 until after the picture.

**Primary files:** `public/intro.html`, `public/try-blind-solve.html`, `public/lettering-system.html`, `public/guides/tracing-edges.html`, `public/guides/solving-edges.html`, `public/guides/solving-corners.html`.

---

### T6. Memorization edge cases and recall method

- **Priority:** Low / Content
- Lesson 6 groups 7 edge letters as `vh xp cn c` and says to add a parity marker (e.g. a red sunset over the whole story). It does not say whether the leftover letter and the parity image merge into one scene.
- No mention of audio vs visual memo, or recalling the story out loud.

**Primary files:** `public/guides/improve-visualization-memory.html`.

---

### T7. Speffz reference sheet formatting

- **Priority:** Low / Display
- “Stickers that share a piece” is two `<p>` lines of adjacent `<code>` pairs (`a q`, `b m`, …) with no separators. On the page they read as one dense string.

**Suggested direction:** Group as `a–q | b–m | …` (and triples for corners).

**Primary files:** `public/guides/speffz-notation.html`.

---

## 3. Onboarding UX (logged-out flow)

### What worked

- Homepage fresh CTAs: “Start learning” and “I already solve blind: go to drills” (`public/index.html`, `src/services/learning-path.ts`, `src/app.ts` `updateHomeStartCta` / `handleHomeStartCta`).
- Progress in browser storage (`COURSE_PROGRESS_KEY` in `src/services/learning-path.ts`): Continue labels such as “Continue: 1. Introduction”, “Continue: 2. Try a tiny blind solve”.
- Lesson 2 Skip/Undo updates `/tutorials` (`src/ui/mini-solve.ts`, `src/ui/tutorials-renderer.ts`).
- Local drill persistence across reload (`src/storage/notation-storage.ts` and related session storage).
- Dismissible “Sign in to sync across devices” banner on the homepage (`src/ui/renderer.ts` `renderRegistrationPrompt`, `#registration-prompt-container` in `public/index.html`). Shown only after at least one saved session (`hasSavedSession`).

### Friction

### U1. Direct `/drill` has no guided first drill

- **Priority:** Low / UX
- Lesson links pass `?drill=...&lesson=N` (`src/app.ts` `selectDrillFromUrl`, `src/services/learning-path.ts`). Direct `/drill` opens `setup-screen` with “Select a drill…” (`public/index.html`) and no beginner recommendation.

**Primary files:** `src/app.ts` (`/drill` route, `selectDrillFromUrl`, `renderSetupScreen`), `public/index.html` (`#setup-screen`, `#drill-select`), `src/config/drill-config.ts`.

---

### U2. Sync nudge timing

- **Priority:** Low / UX
- After Save & Continue, `/stats` has no sign-in banner. The nudge appears later on `/` once a session exists (`renderHomeDashboard` in `src/ui/renderer.ts`). Notation results (`#notation-results-screen` in `public/index.html`) also have no sync CTA.

**Primary files:** `src/ui/renderer.ts` (`renderRegistrationPrompt`, `renderHomeDashboard`), `public/index.html` (home container vs stats / notation results), `src/app.ts` (`handleSaveNotation`).

---

### U3. Older URL slugs (hygiene, not broken)

- **Priority:** Low / Routes
- Lesson 6 lives at `/guides/improve-visualization-memory.html` while the course title is “Memorization”.
- Footer “About” on the SPA points to `intro.html` (`public/index.html`). Same pattern on `public/tutorials.html` and auth pages.

**Primary files:** `src/services/learning-path.ts` (`COURSE_LESSONS`), `src/ui/tutorials-renderer.ts`, `public/index.html`, `public/tutorials.html`.

---

## 4. End-to-end flow → files (for the fix plan)

```
/ (homepage)
  public/index.html                 # home-dashboard-screen, CTAs, registration-prompt-container
  src/app.ts                        # /, updateHomeStartCta, handleHomeStartCta
  src/services/learning-path.ts     # Start learning / Continue / already-solve labels
  src/ui/renderer.ts                # renderHomeDashboard, renderRegistrationPrompt

/tutorials  + static lessons
  public/tutorials.html             # static shell (also used when JS grid is not the entry)
  src/ui/tutorials-renderer.ts      # SPA tutorials grid, SKIPPED / NEXT
  public/intro.html … practice-and-troubleshooting.html
  src/ui/lesson.ts                  # diagrams, animations, visit tracking
  src/ui/mini-solve.ts              # Lesson 2 puzzle + Skip/Undo

/drill
  public/index.html                 # setup-screen, notation screens, results
  src/app.ts                        # /drill, selectDrillFromUrl, handleNotationSubmit, handleSaveNotation
  src/config/drill-config.ts
  src/ui/notation-renderer.ts       # (no answer) rows

/stats
  public/index.html                 # 4-column Recent Activity header, summary cards
  src/ui/renderer.ts                # 7-cell rows, renderDashboardStats
  src/services/stats-calculator.ts  # avg/best speed from regular sessions only
```

---

## 5. Out of scope / not implemented

This document is review-only. Do not treat the “observations” as a patch. Suggested next work:

1. B1 debounce / ignore-Enter-during-feedback + reject empty answers.
2. B2 align `#stats-sessions-table-container` headers with the seven cells (or drop unused cells).
3. B3 decide whether top cards are “solve-only” (relabel) or include notation speed/accuracy.
4. Tutorial content (T1–T7) as a separate copy pass.
5. Onboarding polish (U1–U3).
