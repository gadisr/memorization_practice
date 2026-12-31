# Guided beginner course implementation handoff

## Start here

Implement all four phases in order in gadisr/memorization_practice. This document is the specification. The planning pass changed documentation only. The reviewed baseline is develop at 1d56bdc (PR #48). Fetch the latest develop, read any applicable AGENTS.md and compare changes since that baseline. Start a feature branch from current origin/develop, bring this document along if needed and preserve unrelated work. The original checkout is ~/dev/memorization_practice. Use a writable clone if necessary.

Make one reviewable commit per work package, with tests. After each phase record completed tasks, test results and outstanding issues in the PR description or a short work log. Resume at the first unmet acceptance check. Run the full release checks at the end. Target develop for staging review. If authorized to merge, merge after green CI and verify the deployed commit. Leave main, production, Firebase reviewer access and analytics settings unchanged.

**Outcome.** A learner who can solve a cube sighted can independently trace a new scramble, memorize two lists, execute them in order and identify the next skill to practice after a failed attempt. A normal cube and a guest session must suffice. Keep the ten existing routes, lesson numbers, navigation and progress. The suggested thresholds below are guidance. Never lock the next lesson.

## Shared implementation decisions

- Keep the existing static HTML and TypeScript architecture. Paths below are repository-relative. Route registry lives in `src/services/learning-path.ts`. Lesson 1 is `public/intro.html`, Lesson 2 is `public/lettering-system.html`, and 3–10 live under `public/guides/`. Use existing filenames listed below.
- Mount page-specific widgets from `src/ui/lesson.ts` using scoped data attributes. Keep reusable state transitions pure and DOM rendering separate. Use `public/course.css` with narrowly scoped selectors. Check `public/site.css` and `public/styles.css` overrides. Keep the compact feedback form once per lesson, lead capture, nav, attempt journal, skill evidence, sharing and attribution. Preserve deep links, canonical tags, structured data and drill URLs. Update summaries if content changes.
- Prefer a short problem, visual demonstration, guided attempt, independent attempt, conceptual question and a clear next practice action. Keep reference tables searchable and printable. Preserve readable examples and answers in native details if JavaScript fails. No duplicate practice cards or extra dashboard.
- Keep white up and green front. Show positions in words before introducing Speffz. Edges use lowercase, buffer b/m. Corners use uppercase, buffer A/E/R. A position is fixed. Its occupying sticker changes. Color names, borders, labels and step numbers must carry essential meaning without relying on color alone.
- Use native controls, visible focus, keyboard operation, generous touch areas with compact visuals, polite feedback and reduced-motion support. No autoplay. At 320, 390, 768 and 1280 px check wrapping, diagram labels, focus and overflow. Position a text alternative beside every visual exercise. Preserve printable content without controls. Lazy-initialize heavy cubes as needed.
- Keep drafts, guesses and stories in memory. Clear them on reset, identity change and starting a new attempt. Never send these or scrambles, raw memos, comments or identifiers to analytics. Use existing progress and attempt services for deliberate learner actions only. No new account requirement or database schema expected.

## Work package 0 — Shared examples and baseline

Run the existing course, intro, tracing and feedback tests before editing. Capture the baseline failures separately. Read `src/tests/course-pages.test.ts` before changing markup. It currently reads section strings, class names, color squares, memo markup and setup rows. Preserve its semantic coverage when adapting selectors.

Create a typed fixture registry, e.g. `src/services/course-examples.ts`. Give each position a stable ID, start moves, edge targets, corner targets, expected parity and special teaching purpose. Bind printed moves, diagrams, animations, hints and tests to the same data. If static fallback duplicates a value, assert agreement in tests. Use `cube-facelets.ts`, `execution-tracker.ts` (getLetterMoves, applyLetter), `move-applier.ts` (MoveApplier and algorithms), `src/models/cube-models.ts`, `src/ui/cube-diagram.ts` and `src/ui/animcube-view.ts`. Do not create a second move engine.

### Verified reference positions

The planning pass replayed each row from solved with the existing engine and confirmed the indicated solution returns all 54 facelets to solved. These are reference solutions. Other valid cycle choices can work. In the **letter operations** rows, each character means a complete setup, algorithm and undo. The symbol ! means the full parity algorithm. Expand operations with getLetterMoves and PARITY_ALGORITHM for real move playback. Never present operation strings as face turns. Prefer short ordinary face-turn scrambles for learners. For a replacement scramble assert exact starting facelet equality, including orientation and side effects.

| ID | Start from solved | Encoding | Edges | Fix | Corners |
|---|---|---|---|---|---|
| edge-3 | F D B U R U' B' D' F' R' | face turns | cj | no | — |
| edge-5 | R F D R D' U F' U' F' R' | face turns | jvkc | no | — |
| corner-3 | KN | letter operations | — | no | NK |
| combined | KNjc | letter operations | cj | no | NK |
| short-odd | P!d | letter operations | d | yes | P |
| full-even | F R2 B' D2 F' B | face turns | vxcnpc | no | BVMDOB |
| full-odd | F R2 B D' F' B' | face turns | vhxpcnc | yes | KNCSDOD |
| flipped | ic | letter operations | ci | no | — |
| twist-one | JC | letter operations | — | no | CJ |
| twist-two | MC | letter operations | — | no | CM |
| break-only | cnc | letter operations | cnc | no | — |

The last row demonstrates an isolated edge task. Its starting corners carry the compensating swap. Solving those edges with cnc restores both groups. Do not present it as an independently traced full memo with an odd edge count and zero corner count. Use full-odd for the complete parity lesson. For twist and flip rows show the compensating buffer orientation. Verify each named sticker, highlighted destination, intermediate state and moved piece count independently of the final round trip. A sequence and its inverse alone cannot prove the explanation.

## Phase 1 — Make tracing understandable, Lessons 2–4

### 1A. Build the guided trace in Lesson 3 first (tracing-edges.html)

- Start with edge-3. Show one line at a time. At b the white sticker of white-green belongs at c. At c the green sticker of green-red belongs at j. At j the white sticker of white-red belongs at b. Choose “Back to the buffer” and finish with c j. Do not append b. Ask why the final edge comes home. Repeat with edge-5 and less help.
- Present a fixed scrambled cube, current sticker highlight, ordered colors with the current sticker first, one destination question, memo so far and a visited-piece checklist. Tracing leaves the puzzle untouched. On a correct answer advance once. On a wrong answer retain the step and offer a color/center hint. Reveal explains and advances as assisted. Include Back and Reset. Derive all displayed state from the committed step history so Back restores memo, visited pieces and highlights together.
- Group positions by physical piece, e.g. c/i counts once. Track 12 edges or 8 corners. Distinguish visited from solved. Allow a legal closing sticker on a previously visited piece. On buffer closure prompt a scan for remaining unsolved pieces. If the buffer is initially solved, begin with that scan.
- Show break-only, then full-odd. Use the term “cycle break” and explain why the chosen opening target is written and revisited. Demonstrate c n c, then closure on another sticker of the same piece. Add an engine-checked example for the latter. Explain flipped edges with flipped, including the buffer. End with the existing independent scramble and Edge Tracing drill.
- Guided examples may prescribe a specific opening for teaching. Label it clearly. In independent mode validate by outcome. Use the existing edge/corner tracers and `src/services/tracing-grader.ts` applyTrace and inspectPieces. Normalize compact and space-separated input to the expected case and separated letters before grading. Reject invalid or buffer letters with a specific explanation. Grade each piece group from the original state. Check orientation and permutation. Accept alternate valid cycle breaks. Do not reveal all destinations in annotations before an answer.

### 1B. Prepare the learner in Lesson 2

Introduce only a/b/c/d clockwise on white, from top-back through top-right, top-front and top-left. Ask the learner to find one. Show c and i on the same edge, then flip it and ask what remains fixed. Reveal other faces progressively with a fixed orientation reference and a “Show all” action. Repeat for C/J/M and A/E/R. Distinguish rotating a diagram to inspect it from physically rotating the cube during a solve. Revisit edge-3 with a position, colors and destination table. Keep one short practice link per piece type and optional full drills. Remove the duplicate short edge link.

### 1C. Reuse the trace for Lesson 4 (tracing-corners.html)

Show the same white-green-red piece in three orientations. Its white, green and red stickers belong at C, J and M respectively. Ask which sticker is being followed before requesting its letter. Start with corner-3, then full-odd including D O D. Demonstrate closure on another sticker and both twist fixtures side by side. State the viewing direction before naming clockwise/counterclockwise. Explain why CJ and CM differ. Follow with a fresh independent trace.

**Phase exit.** A learner can do edge-3 and corner-3 without seeing answers, retry a wrong orientation, recognize a solved buffer with other work remaining and complete a break. Test reset, back, hints, both twist directions, flips, alternative cycle starts and a wrong closing sticker. Verify both existing tracing drills still work.

## Phase 2 — Teach execution in small steps, Lessons 6–8

### 2A. Shared execution viewer and Lesson 6 (solving-edges.html)

Start with a move reminder, including clockwise as seen facing the turning face, prime, half-turn and Lw/Dw. Teach d with no setup. Run it twice from solved, highlighting the buffer and d plus temporary B/C corner swap. Then show x with L2, l with L' and undo L, v with D2 L2 and undo L2 D2. Explain reverse order and inverse direction.

Build a reusable setup → swap → undo viewer using existing animation support. Show current target and move group, allow previous/next, pause, replay and reset. Derive snapshots from the starting state and move prefix. Skip empty setup groups gracefully. Follow with edge-3, edge-5 and full-even. Keep full setup tables in a disclosure with letter lookup, the fixed swap, setup and inverse visible together. A normal cube gets a complete practice route. Bluetooth remains optional.

### 2B. Lesson 7 (solving-corners.html)

Compare edge and corner buffers, fixed targets d/P, allowed setup families L/D including wide turns versus R/F/D, and protected side effects B/C versus a/d. Explain that setups protect the buffer and the side-effect pair while moving the target sticker into the working position. Replace the instruction that forbids moving every piece touched by the swap. Highlight protected layers and show one invalid setup. Practice P twice, O twice, K twice, corner-3, then resume full-even after its edges. Provide a restart path for people opening this page directly.

### 2C. Lesson 8 (parity.html)

Lead with the rule. Count individual targets before blindfolding, including repeated cycle-break letters. Both totals must have matching parity for a complete legal trace. If they disagree, recheck both traces. Even means edges then corners. Odd means edges, one fix, corners. Show the B/C side effect toggling after 0–4 edge letters and the a/d handoff after the fix. Replace the self-link at #parity-decision with an actual exercise, preserving the anchor. Use 2, 3, 6, 7 target counts and a mismatched case. Give a reason after each answer. Teach short-odd before full-odd. Keep the parity marker in the edge story.

**Phase exit.** Compare every setup table row and viewer endpoint against the engine. Check intermediate protected pieces, inverse order, empty setup and wide turns. Test even, odd, mismatch, skipped and doubled fixes. Verify an independent normal-cube learner can complete both example solves without navigating away for algorithms.

## Phase 3 — Recall and first success, Lessons 5 and 9

### 3A. Lesson 5 (improve-visualization-memory.html)

Offer a short recall experiment with vhxpcnc. Provide self-paced hide/reveal and an optional 15-second timer. Regroup as vh · xp · cn · c. Teach several image techniques, including any familiar language and personal associations. Build a vocabulary gradually. Use “xylophone made of pancakes” consistently for xp. Show how px reverses it. Keep the final single letter separate and never pair across edge/corner lists.

Contrast an unordered list of pictures with one linked action story. Demonstrate decoding in reverse from images to pairs to the original sequence. Supply a second complete story for KN · CS · DO · D. For example, a knight drops a net on a cat riding a skateboard, which crashes into a dancing octopus holding a drum. Label the associations and show the last D separately. Explain memorizing corners first, refreshing edges last, then executing edges first. Include the parity marker and explicitly exclude it from letter recall.

Let learners create an image, hide the list, type recall and compare. Highlight the first missing, extra or reversed pair. Provide another attempt and a fresh sequence. Grade exact order for recall, unlike equivalent tracing solutions. Keep both stories local and ephemeral. Preserve Flash Pairs and both memorization drill links.

### 3B. Lesson 9 (first-blind-solve.html)

Implement a single guided sequence, with stage selection and no locked stages.

| Stage | Fixture | Learner achievement |
|---|---|---|
| 1 | edge-3 | First blind edge execution |
| 2 | corner-3 | First blind corner execution |
| 3 | combined | Both lists, no fix |
| 4 | short-odd | One parity decision and fix |
| 5 | full-odd, optional full-even retry | Guided full solve |
| 6 | New scramble from existing cube scrambler | Independent attempt |

1. Show a reproducible scramble, fixed orientation, playback and final cube. Keep the same scramble through retries. Confirm before discarding an active attempt.
2. Collect edge and corner traces separately from the unchanged original cube. Skip empty groups in partial exercises. Hide worked answers until requested. Reuse phase 1 validation. Keep the learner's accepted targets for all later steps, even when they differ from the reference.
3. Ask the parity question for combined/full attempts. Explain a mismatch. Reject a wrong decision before continuing in guided mode. Simulate the complete submitted sequence with the chosen fix and require a solved cube before reporting the plan as valid.
4. Rehearse both lists with the phase 3A controls. Allow a sighted walkthrough with inline setup lookup and optional hints. Re-scramble from solved before a blind retry.
5. Enter blind mode only on explicit action. Hide all memos, diagrams, hints and answers from display and assistive technology. Provide an accessible finish or stop action. Revealing help ends the unaided attempt. Never claim a physical result from a successful simulation.
6. Ask the learner what happened. Offer repeat, targeted troubleshooting or the next challenge. Use the existing journal and `src/ui/first-solve-report.ts` on Lessons 9/10. Celebrate practice wins separately. Only explicitly self-reported full blind success qualifies for the existing first-solve milestone. Preserve idempotency, guest storage and signed-in sync. Avoid duplicate buttons or duplicate writes.

Move gear recommendations below the exercise, retain disclosures and tracking, and remove time pressure. Make clear when paper is useful for sighted practice and when to put it away.

**Phase exit.** Run all six stages. Test wrong trace, alternate valid trace, reversed recall, odd final letter, mismatched parity, no spoilers, reveal during blind mode, retry of same scramble, new scramble, failed attempt and full success. No partial attempt may set the full-solve flag. Verify reload, account change and back navigation do not expose another learner's input.

## Phase 4 — Course consistency and troubleshooting

### 4A. Lesson 1 and Lesson 10

- Lesson 1: move sighted-solve prerequisite above the first scramble. Keep the broad subtitle, no sticker letters, the color-pair arrows and both examples. Add optional scramble playback using the existing data-moves animation, keeping the draggable final cube. Offer start, first swap and second swap with highlighted pieces and a short caption. Show the holding spot (also known as the buffer) and the last edge coming home automatically. Use a clearly labeled conceptual edge-only view for intermediate steps or explicitly identify temporary corner effects if rendering actual algorithms. Preserve the four-target five-edge exercise and concept-based quiz.
- Lesson 10 (practice-and-troubleshooting.html): start with a same-scramble diagnostic. Validate a fresh trace by outcome, compare recall to intended memo, replay the verified moves sighted with parity in the correct position, then retry blind. A different valid trace is acceptable. Present leftover-piece patterns as clues with multiple possible causes. Replace advice to identify color by touch with fixed grip and orientation practice.
- Map sticker mistakes to Notation, cycle mistakes to Tracing, missing images to Flash Pairs, order mistakes to Memorization, setup mistakes to manual practice or optional Letter Execution, parity to #parity-decision and orientation to slow sighted practice. Link to the existing daily plan using the repository's current route. Verify destinations actually open the indicated activity. Keep one primary next step for the selected symptom.

### 4B. All-lesson teaching checks

Each “Check yourself” should include at least one new situation and an explanation revealed after the learner tries. These are suggested prompts and advisory milestones.

| Lesson | Transfer question | Ready to continue when |
|---|---|---|
| 1 | Does closing one path solve every piece? | Explain the buffer and trace a short path |
| 2 | What changes when the edge flips? | Identify about 90% of sampled stickers |
| 3 | What if the buffer is solved but other edges remain? | Two correct edge traces |
| 4 | Which of three stickers determines the next letter? | Two correct corner traces |
| 5 | How would swapping xp with px affect recall? | Recall eight letters three times |
| 6 | Why reverse the order of an undo? | Execute a short edge list |
| 7 | Why does L work for edge setups but fail for corners? | Execute a short corner list |
| 8 | What do different odd/even totals tell you? | Five correct parity decisions |
| 9 | Should you retrace corners after executing edges? | Complete a guided blind attempt and understand the result |
| 10 | How do you separate recall and execution errors? | Select a targeted next exercise |

Do not invent learner scores or automatically mark a lesson complete from these thresholds. Retain the existing progress contract. Preserve review access disabled. For substantial new lesson content, increment the affected feedback version once at release in both `src/services/lesson-feedback.ts` and `backend/src/schemas/lesson_feedback.py` per docs/lesson-feedback-review.md. Current baseline is 1. Preserve historical responses and test old-version handling, reviewer filters, CSV and stale-client behavior. Update tests that assume version 1 intentionally. Do not change the course progress storage version.

### 4C. Measurement

Audit existing analytics and measurement functions first. Reuse next-lesson, drill, rating and first-solve events. Add only missing guided exercise start/completion and assisted versus independent outcomes with bounded lesson, exercise and stage labels. Fire once per transition. Respect existing consent, offline behavior and environment isolation. Document denominators for next-lesson progression, drill starts per lesson viewer, guided completions per start, first full solve per eligible learner and feedback reasons per response by lesson version. Avoid claiming improvement without data. Keep GA4 disabled on staging and test events with a local spy.

## Verification and release

- [ ] Add pure tests for fixtures, physical-piece grouping, next-step logic, memo normalization, legal alternate traces, wrong orientation, setup playback, parity, recall and first-solve eligibility. Wire new tests into npm test. Include negative tests with a changed target, reversed setup, skipped fix and a correct permutation with wrong orientation.
- [ ] Add Playwright coverage under tests/e2e/guided-lessons.spec.ts. Cover keyboard operation, mobile touch, all ten routes, no spoilers, repeated initialization, error recovery, direct entry, guest and signed-in isolation, compact feedback and progression. Stub all writes in automated browser tests. Keep product feedback independent.
- [ ] Check .github/workflows/lesson-feedback-tests.yml. Its current grep selects a subset. Explicitly run the new spec in CI and check the test count. Use an isolated port if localhost:3000 already serves another checkout. When a local browser cannot launch, use the supported Ubuntu CI runner and inspect the results.
- [ ] Run from the repo root with Node 22 and a clean install. Use the current repository configuration if updated.

```sh
npm ci
npm run build
npm run test:course
npm run test:fix-intro
npm run test:tracing
npm run test:lesson-feedback
npm test
npx playwright install chromium
API_BASE_URL=/api/v1 npx playwright test tests/e2e/guided-lessons.spec.ts tests/e2e/lesson-feedback.spec.ts --project=chromium
git diff --check
```

- [ ] For backend version changes run the full backend pytest suite against disposable PostgreSQL using the environment from the feedback workflow. Verify registry alignment, old feedback retention and guest/signed-in API access. Do not run destructive tests against staging or production.
- [ ] Inspect the actual rendered diagrams and text at desktop and mobile widths. Walk a guest from the first three edges to an independent attempt using only a normal cube. Verify both parity paths, feedback after a low rating, direct lesson links, drill routing, printed reference tables and reduced motion. Keep generated test results, private data and screenshots out of Git.
- [ ] Prepare a PR against develop describing each phase, test counts, screenshots where useful, remaining limitations and any new analytics. Follow docs/staging.md. After an authorized merge verify the Deploy staging workflow for the exact merge SHA. Check https://staging.blindfoldcubing.com/intro.html and all nine other routes from COURSE_LESSONS against the new assets. Confirm existing progress survives, versioned feedback loads, the reviewer API remains restricted and no staging analytics are sent. Use disposable staging identities for writes and clean up.
- [ ] Report commit, PR, CI and staging links. Separate tests actually run from unverified checks. If a rollout fails, identify the failing change, fix on the feature branch or use a follow-up PR against develop. Preserve historical feedback and user progress. Do not force-push shared branches.

## Prompt for the implementation model

Read docs/guided-beginner-lessons-plan.md in full. Implement work package 0 and all four phases in order. Begin with the guided Lesson 3 trace and use it in Lessons 2 and 4. Keep working through tests and regression fixes. Preserve the ten lesson routes, compact feedback, guest access, existing learner progress and disabled reviewer access. Open a PR against develop. When authorized, merge after checks pass, verify the exact staging deployment and report results. Leave production unchanged.

## Implementation notes

- Guided tracing uses a fixed position and derived destination steps, including a separate cycle returning via another sticker. The independent grader accepts alternative memos by solved piece outcome.
- The execution viewer advances in setup/swap/undo groups and offers optional timed playback of those snapshots. It is not a second cube animation engine. Scramble playback for the first solve uses individual face-turn snapshots.
- Full attempt results use the existing journal and measurement service. Partial exercises never create a full attempt or set the first-solve milestone. Guided full attempts are recorded as guided; the existing explicit first-solve report remains available. A successful independent random attempt can qualify through the journal.
- Feedback version 2 starts a fresh response for revised content. Version 1 data stays available through historical filters. Current-version endpoints reject stale clients.
- Guided exercise events contain only bounded exercise/example/outcome labels. For a reporting period, compute next-lesson visits per current-lesson viewer, drill starts per lesson viewer, exercise completions per exercise start, first full solve reports per eligible learner and confusion reasons per response in each lesson version. Treat repeated sessions and hints separately. These are prospective measurement definitions, not observed improvement.
