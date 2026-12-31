# A practice plan for the first blind solve

**blindfoldcubing.com · Retention and habit strategy · Revision 2 · 29 December 2026**

A returning learner should see what to practice, why it matters and how to start in one tap. A learner who misses a solve should leave with a concrete way to try again. The first release succeeds if more beginners practice on a second day and eventually solve a cube blindfolded.

**Decision.** Fix misleading feedback and establish a baseline. Then build sticker review, the attempt journal and a short daily practice plan. Add weekly progress, optional registration and reminders once there is useful progress to show. Keep the ten Old Pochmann / Speffz lessons, all manual choices and a complete guest experience. A regular cube is sufficient throughout.

**Follow-up revision.** The original nine stages have completed. The interaction changes in [the retention UX follow-up](retention-ux-followup.md) refine §§3, 5 and 6. Run the new follow-up campaign against the implemented branch, preserving the existing records and verification evidence.

## 1. What to measure

**Primary early indicator** — Of learners completing a first graded drill, how many complete another on a different local date during days 1–6? Day 0 is the activation date. Report numerator, denominator and share. A learner who drills 20 times on day 0 counts once in the denominator and has yet to return. A learner who returns on day 3 counts once in both.

**Longer-term outcome** — Among activated beginners, how many report an independent first blind solve within days 0–29? Record beginner status through an optional “I’m working toward my first solve” choice at activation. Existing solvers and unknown experience stay separate. Show the unknown count. Treat reported solves as self-reports.

| Metric | Counting rule |
| --- | --- |
| Activation | First unique graded practice completion per learner. Also show activated learners / first observed visitors within seven days when comparable visit data exists. Preserve the existing attribution definition separately. |
| D1 and D7 | Practice on exactly day 1 or day 7, each divided by activations observed through that full day. Day 7 sits outside the first-week window. |
| First-week return and habit | At least two or four distinct practice dates respectively during D0–6, divided by mature activations. |
| Course progression | Unique learners reaching each lesson / learners starting the course, by D29 from course start. Report direct lesson entrants separately. A navigation click is no proof of skill. |
| First attempt and first solve | Beginners with a logged blind attempt or independent success / activated beginners through D29. Count an assisted walkthrough separately. |
| Recovery | Learners practicing or attempting again on days 1–7 after their first unsuccessful blind attempt / learners with that attempt and a full follow-up window. Also show same-day retries separately. |
| Registration | Activated guests with a confirmed linked account by D6 / mature activated guests. Unlinked identities remain unknown. |
| Recommendation effectiveness | Shown → started → finished for one plan ID, plus the next-day review accuracy on previously missed stickers. Split lesson practice from free practice. |

### Measurement contract

- Use a calendar date in the learner’s IANA zone, with local midnight as the boundary. Store UTC time, observed zone and derived date at occurrence. Validate zones, fall back to UTC and record that fallback. Keep historical dates stable through travel and sync. Use date arithmetic across daylight-saving changes. Exclude future events from counts.
- A **practice day** requires a graded drill, completed targeted review set or logged independent blind attempt. A **learning day** additionally includes a newly completed lesson or a confirmed physical exercise. Use learning days for the friendly weekly display. Keep practice metrics separate. Page views, opening a plan, sending email and account sync never grant credit.
- Keep the legacy `training_session_complete` signal for continuity. Add a stable activity ID at the grading boundary. Use one qualifying fact per logical completion, even if saving fails or is retried. Explicitly distinguish graded, saved, discarded and correction-only events. A discarded session retains no answers. An inline correction advances sticker scheduling once without creating a fresh full drill, record or activation. Keep a separate saved-session count.
- Capture minimal first-party facts for permitted measurement. Record coarse event kind, version, pseudonymous learner key, event ID, date, source category, drill or lesson and plan ID where needed. Never export emails, Firebase IDs, raw attempts, scramble text, free text or per-sticker histories to GA4. Respect existing choices. Local practice works with analytics off.
- For guests with permitted measurement, use a browser-scoped random identifier and a deduplicated event queue. Bind only confirmed imports, rotate guest identity across account boundaries, and never infer identity from email or device properties. Derive account ownership on the server. Use scoped uniqueness and an explicit import mapping. A replay with conflicting payload must leave the original intact. Report unlinked browser counts and missing coverage separately. Preserve guest-only operation when offline.
- Provide a reproducible **internal** aggregate command with an as-of date, cohort date range, eligible counts, exclusions and source coverage. Use a first-observed label for preexisting histories with unknown first grade. Keep them outside the new-learner baseline. Omit immature cohorts from denominators and return “insufficient data” for zero eligible learners. Document retention and deletion for newly stored events. No public learner report.
- Review weekly using counts and privacy-safe summaries. Compare at least one fully observed baseline cohort with later cohorts of the same age, annotate release dates and acquisition changes, and avoid causal claims at low volume. Watch first-drill completion, failed sync, opt-outs and recommendation skips. If starts rise but completions fall, shorten the plan before increasing reminders.

**Regression fixture.** Three fully observed new learners practice on D0 only, D0/D3 and D0/D1/D2/D6. The first-week result is 2/3, D1 is 1/3 and four-day habit is 1/3. A fourth learner first seen yesterday is ineligible for first-week reporting. Replaying the import and converting a guest must leave all three counts unchanged.

## 2. Repair the feedback learners already see

These integration points refer to `gadisr/memorization_practice` at `deed252`. Recheck them against the branch being implemented.

| Existing behavior | Required change |
| --- | --- |
| Both `src/services/stats-calculator.ts` and `backend/src/repositories/stats_repository.py` count backward from the last session even after a long gap. | Return zero current streak after a gap of more than one calendar date. Preserve historical best. Share fixtures for yesterday, duplicate dates, DST and long breaks. |
| The public population route counts accounts, mixes drills and includes hardcoded improvement claims. Lower times are compared with an ascending p90 first. | Remove placeholder claims. Suppress comparisons, badges and derived encouragement until valid. Preserve the independently gated aggregate session count used by the home page. Test the API and all consumers. |
| Home already has a Continue action. Lesson-based notation already recommends review, retry or continue. | Extend `learning-path.ts` and `notation-recommendation.ts`. Preserve deep links, lesson context and manual selection. Avoid competing primary actions. |
| `session-ranker.ts` already ranks sessions. Short sets and full tests differ. | Compare like drill, size and mode. Rank by accuracy, then speed on comparable timed runs. A first attempt establishes a baseline. A clean record means 100% correct. Exclude corrections and untimed sets from speed comparisons. |
| Course progress stores lesson numbers and the last visit. Guest course import is an explicit choice in `src/app.ts`. | Add dated completion facts going forward. Never assign historical lessons to the most recent visit or import date. Keep Import and Keep separate, including on shared devices. |
| The Lesson 9/10 success button in `src/ui/lesson.ts` only reports an analytics event. | Save a durable first-solve milestone immediately. Never infer success from completing Lesson 9. |

For later community statistics, require at least **30 distinct active learners in the same drill and configuration** over 28 days. Compute one representative value per learner before deriving the distribution. Use the lower tail for fast times, declare tie handling and test against known samples. Until the cohort definition and tests are in place, return an explicit unavailable state. Do not expose small-cohort distributions.

## 3. What the learner sees

**First visit.** Keep “Start learning” and the existing direct route to drills. Ask no setup questions before practice. After the first graded set, offer an optional goal. Existing solvers can choose consistency practice. Unknown experience never blocks course access.

**Returning learner.** Use the same saved plan on home and `/drill`: Home links to the plan, the drill catalog recommends the next step, and `/drill?activity=daily-plan` shows the full plan. Let a lesson deep link take precedence. Keep “Continue lesson” and “Choose a drill” within reach.

> **Today’s practice · about 8 minutes**
> You missed two edge stickers yesterday. Start with those, then try a short corner trace.
> 1. Review eight edge stickers · 2 min
> 2. Trace one corner scramble · 3 min
> 3. Recall four pairs · 2 min
> 4. Retry any misses · 1 min
>
> **Start practice** · Continue Lesson 6 · Choose another drill

**After practice.** Show one evidenced improvement, one useful next step, an optional repeat and optional drill-specific feedback on the result itself. Keep feedback linked to the saved session, never count it as a new practice day, and never use free text for analytics or automated diagnosis. Example copy when supported by the history follows.

> You got M and Q right today. Yesterday both needed a retry. Tomorrow they’ll appear in a mixed set.

Never invent a gain, due date or time delta. Show “First set saved” when there is no baseline. Use “Completed on this device” when account sync remains pending. Keep results actions within thumb reach, keyboard accessible and readable at 360 px. Use text as well as color, preserve focus and announce results once.

### Daily plan selection

1. Resume the unfinished item for this local date and identity. A lesson or drill URL opened intentionally remains authoritative. On a new date, keep old work in history and offer a fresh plan.
2. Use an unresolved attempt symptom to choose one corrective exercise. Otherwise prioritize due stickers, then the current course skill. With no history, suggest Lesson 1 or a five-edge sample.
3. Add the weakest eligible core skill below 85% over recent comparable graded sets only when supported by at least two independent sets. Use up to ten recent sets per skill, weight by attempted items, prefer the lower score and break ties by oldest practice then stable drill ID. Do not compare raw speeds across drills. With sparse data, follow the course.
4. Fill at most four steps within the selected budget, normally 5–8 minutes. Offer a two-minute option. Deduplicate activities and skip prerequisites the learner has not studied. Keep manual overrides, Skip, Run again and Resume. A skip earns no completion and an all-skipped plan is never a completed plan.
5. Snapshot step IDs, reasons, counts and version once per learner/date. Tie completion to one matching activity ID. Restore after reload, delayed save or sign-in without replaying awards. Prioritize a newly logged failure as an optional immediate action and in tomorrow’s unfinished work. Keep completed steps immutable.

| Course stage | Suggested next action |
| --- | --- |
| 1–2 | Five edge stickers, then corner notation with existing guided review |
| 3–4 | One matching edge or corner trace, including a cycle break when relevant |
| 5 | Flash Pairs or color memo, starting with a short supported count |
| 6–7 | On a physical cube, execute the written edge or corner example with eyes open |
| 8 | Decide whether the parity fix is needed on one even and one odd example |
| 9–10 | Attempt, log, troubleshoot and try again |

Honor validated counts for notation **and** pair drills. Currently the URL count helper in `src/app.ts` is notation-specific. Unsupported values should fall back to the drill’s safe default. Never auto-launch a Bluetooth flow. Optional smart-cube practice cannot be required for progress or eligibility.

## 4. Spaced review for Speffz stickers

Store a review record per owner, scheme version, edge or corner and **oriented sticker**. The same letter on a corner and an edge has a different history. Use a stable piece and asked-side identifier from the generator or validator. A change of scheme cannot silently transfer mastery.

Use the recorded answer, correctness and valid response time from notation attempts. Keep the next due date, last reviewed instant, comfortable streak, last miss and last processed attempt ID. Store minimal review events with unique IDs so out-of-order sync can be replayed by occurrence time then ID. Keep correction practice out of full-session rankings. Unsaved inline retries in `src/app.ts` need their own review update. Honor explicit discard by removing any tentative answer evidence.

| Evidence | Action |
| --- | --- |
| Incorrect | Reset comfortable streak. Reinsert after two other prompts if possible, at most once in this set. Remain due by tomorrow if unfinished. |
| Correct on a correction, slow or missing reliable timing | Review tomorrow. Do not advance the comfortable streak. Start over at zero after a slow answer. |
| First comfortable independent answer | Review tomorrow. |
| Second, third, fourth and fifth or later comfortable answers | Review after 3, 7, 14 and 30 calendar days respectively. |

Treat three seconds as a provisional review threshold, never a requirement for a first solve. Count at most one comfortable advancement per sticker per local day. A later miss still resets it. Timing on interrupted or untimed sets cannot produce speed records.

For eight prompts, take up to six due stickers, most overdue first, breaking ties by recent errors then stable key. Fill remaining slots from a seeded shuffled pool of other eligible stickers, preferring unseen ones. With no due items show “Mixed practice” and the next real due date. Avoid duplicates except explicit corrections. Repeating the same plan must reproduce the same set.

## 5. Readiness, attempts and recovery

### Six skills to work on

Show one recommended next step on the drill catalog and an expandable skill-evidence checklist in History. All thresholds are teaching hypotheses. Show evidence and missing coverage, allow attempts at any point, and avoid a percentage that implies a guaranteed solve.

| Skill | Initial evidence | Next step if missing |
| --- | --- | --- |
| Letters | At least 95% on each of the last 48 independent edge and 48 corner answers, covering at least 20 distinct stickers of each kind | Review misses and uncovered stickers |
| Edge tracing | Three different correct edge scrambles among the last five independent traces | Repeat Lesson 3 with a fresh scramble |
| Corner tracing | Same rule for corners | Repeat Lesson 4 with a fresh scramble |
| Memorization | Correctly recall a complete short sequence of at least six pairs without hints | Rehearse smaller groups in Lesson 5 |
| Execution | Learner confirms executing both a written edge and corner memo with eyes open on a normal cube | Repeat the worked examples in Lessons 6–7 |
| Parity | Correctly decide one odd and one even case and confirm practicing the fix | Try Lesson 8’s examples |

When evidence is insufficient use “Try this next”. Distinguish self-confirmed work from automatically graded work. A learner who solves before completing the checklist still achieves the milestone.

### A journal that helps after a miss

Offer a dedicated “Blindfold Solve Practice” activity on the Drills screen, reachable at `/drill?activity=blindfold-solve`. Link to it from Lessons 9–10, the relevant daily plan step, and the homepage when the learner reaches the physical solving lessons or has existing solve history. Remove the standalone logging form from the homepage. History displays past attempts with edit/delete; the dedicated activity is the entry point for new solve records. The activity remains accessible from the drill chooser at any experience level. Support an ordinary cube without a timer. Collect the outcome in one tap, then an optional symptom. Separate guided examples, independent blind attempts and eyes-open practice. Outcomes include solved, almost solved, unsuccessful, stopped during memo and stopped during execution. Keep recording a miss as easy as recording a success.

| What the learner reports | Offer next |
| --- | --- |
| Lost the memo | Rehearse a shorter story, then a short recall set |
| Lost the trace | Replay the trace on paper and compare cycle breaks |
| Flipped edges or twisted corners | Check sticker orientation and cycle closure in the matching trace lesson |
| Two edges and two corners swapped | Check parity, skipped or repeated targets, then try the odd/even exercise |
| Cube still scrambled | Rehearse setup, swap and undo from a written memo with eyes open |
| Unsure | Repeat the same scramble eyes open and use the Lesson 10 troubleshooting table |

Describe possible causes as hypotheses. Retain the symptom, next action and resolution status. “Try now”, “Save for tomorrow” and “Resolved” must work offline. A saved recommendation remains visible until resolved or superseded. Offer edit and delete for mistakes. Never require the learner to share their scramble or enter free text. Allow optional private comments and memo/execution durations on physical solve records. Keep them out of analytics and reports; distinguish self-reported durations from graded drill timings.

Persist the earliest valid independent success per learner. The existing success button and the journal must use the same idempotent operation. Save a timestamp and source, show one celebration, retain it on another device after sync and allow correction. If a success is withdrawn, recompute from remaining evidence. Emit the first-solve metric once per learner, and use corrected state in reports. Preserve original milestone-only records when the journal arrives.

**After the first solve**, offer consistency first. Show successes among the last ten independent attempts with sample size, common failure symptoms and an optional goal of three successful solves in five attempts. Only compare memo and execution times when learners choose timing and provide comparable completed attempts. Keep course and slow practice available.

## 6. Habits, registration and communication

### Weekly practice

For unregistered users, hide the weekly calendar and weekly target controls until two distinct learning days have been recorded on this device. On the first learning day, show a compact achievement with no registration pressure; on day two, show the weekly calendar and local-only storage explanation. Count prior learning dates across week boundaries. Registered users retain the full calendar and configurable goal from the start. Show Monday–Sunday learning-day markers and a default four-day goal, configurable from one to seven. Count each date once. Show total days, calendar history and consecutive weeks meeting the goal. A partial current week does not erase a run of completed weeks. Count it when the target is reached. Apply goal edits next week and keep each week’s target snapshot. Show a new learner joining on Friday the days they practiced without labeling their first partial week a failure. Defer daily grace rules, a 3 AM cutoff and streak repair.

### Earned registration and the optional challenge

After three independent graded sets, two learning days or a genuine improvement over a comparable baseline, show one dismissible invitation. Use actual evidence such as “You practiced on two days. Sign in to back up your progress.” Do not interrupt a set or bypass a previous dismissal. Keep the existing sign-in controls accessible. Explicitly explain what imports and what remains on this device. Confirm backup only after success.

Offer an optional personal challenge after activation. Default to 30 days including today. Let learners edit the date, pause, resume or leave. On a missed deadline, preserve progress and offer a new date. A campaign link may preselect this offer but cannot enroll someone. Keep deadlines private and independent of marketing consent. No public rankings or hardcoded creator dates.

### Three optional emails

Use one authoritative subscription and suppression record per normalized address. Reuse the existing lead system, preserve all existing unsubscribe links and separate identity from permission. A Firebase account alone grants no permission. Offer unchecked preferences after registration and in account settings, including Google sign-in. Require a verified address for personalized mail, a recorded scope, version, time and source. Never widen prior consent or reverse an unsubscribe on login, import or address change. Resolve ambiguous shared addresses by withholding personal content.

| Message | Eligibility and content |
| --- | --- |
| Welcome | Once on explicit opt-in, respecting an earlier welcome. Let imports finish before personalizing. Include the printable sheet, next open lesson or a safe generic fallback. |
| Practice reminder | Check hourly during local daytime. Send once in the 48–72 hour inactivity window after meaningful practice, at most once per 14 days. Mention only genuinely due work. |
| Progress recap | Sunday around 18:00 local time, once for a week with learning activity. Show actual learning days and comparable gains if available. Omit empty or unsupported claims. |

Cap the three messages together at two in any rolling seven days. Prioritize welcome, then recap, then reminder. Suppress stale reminders. Stop after 30 inactive days. Handle one-click and in-app unsubscribe across all entry points, include list-unsubscribe headers and check preferences again immediately before delivery. No dedicated success or separate win-back email.

Use an atomic unique claim per subscription, message and eligibility window, provider idempotency when available, and a delivery log with pending, sent, failed and uncertain states. Serialize per-address eligibility and cap checks. Reconcile ambiguous timeouts before retrying. Never claim that a log alone guarantees delivery exactly once. Keep scheduling disabled by default, support an offline dry run with synthetic recipients and document a possible hourly timer. No production scheduler, credentials or messages belong in this implementation campaign.

## 7. Engineering boundaries

- **State and sync.** Extend the current TypeScript storage adapters, signed-in FastAPI routes, SQLAlchemy models and Alembic history. Prefer additive migrations and versioned payloads. Keep original session IDs and dated evidence. Use paged reads or compact projections rather than assuming the latest 100 sessions are a complete history. Keep guest and account stores isolated. A pending retry after logout must never attach to the next account.
- **Mutations.** Require an authenticated owner for account writes. Scope reads, edits and deletes to that owner. Use stable IDs for retries, idempotent import, versioned updates and deletion markers for offline replay. Merge immutable evidence deterministically. For conflicting mutable edits, return the server version and request a deliberate resolution instead of silently losing progress.
- **Operational limits.** New features degrade to the existing course, dashboard and manual drills when data, storage or the network are unavailable. Surface unsaved state without false confirmation. Keep old clients usable. Avoid tracking answers or sensitive account data in logs. Test migrations on an isolated database and retain a rollback path per stage.
- **Accessibility.** Test keyboard and touch, narrow and desktop screens, offline reload, visible focus, long labels and reduced motion. No essential status may depend on color. Keep an explicit path to practice without creating an account or receiving email.

## 8. Implementation order and release decisions

The original implementation campaign lives in `workflows/retention/retention.campaign.yaml`. The subsequent UX improvements live in `workflows/retention-followup/retention-followup.campaign.yaml` and run on the existing implementation. Each row is a separately verifiable change. The order reflects shared data dependencies. Observe a baseline before enabling coaching for everyone. A successful coding campaign does not authorize deployment.

| Priority | Item | Completion evidence |
| --- | --- | --- |
| P0 | 01 trust | Correct dates and comparable records. Suppressed invalid population feedback. |
| P0 | 02 activity | Durable grade, lesson and first-solve facts. Explicit guest import, retry and account isolation. |
| P0 | 03 metrics | Aggregate command, measurement dictionary, mature-cohort fixture and baseline instructions. |
| P1 | 04 review | Stateful sticker schedule and a reproducible two-minute mixed set. |
| P1 | 05 attempts | Correctable journal, ordinary-cube exercises, actionable recovery and post-solve experience. |
| P1 | 06 coach | Six evidence checks and one resumable plan shared by home and drills. |
| P2 | 07 habits | Weekly history, earned registration and editable challenge. |
| P2 | 08 mail | Scoped subscriptions, three dry-run templates and scheduling safeguards. Delivery remains off. |
| Release | 09 acceptance | Full automated checks, migration round trip, mobile and desktop journeys, documented rollout and reversal. |

**Review decisions.** Release the corrections and measurement first. After observing a mature baseline, test the daily plan with a small group. If users start but abandon plans, inspect per-step drop-off. If they finish but do not return, check whether tomorrow’s recommendation is relevant. If attempts increase while recovery falls, prioritize troubleshooting. Check sign-in failures and data loss before expanding any rollout. Disable new surfaces independently and preserve recorded progress during rollback.

**Later experiments.** Revisit fixed Bronze, Silver, Gold and Master tiers only after measuring whether supported skill evidence guides practice. Calibrate accuracy and coverage before speed. Consider opt-in weekly boards around 100 weekly active drillers only if enough learners actually opt in to each comparable drill. Use pseudonyms, weekly resets, capped consistency points and validated clean-run categories. Defer leagues, sharing and community challenges until there is sustained participation. Exclude these experiments from the current campaign.
