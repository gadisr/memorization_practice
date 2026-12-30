# Retention measurement

Internal notes for the first-party return metrics. This is not a public learner report.

## Invocation

From `backend/`, with `DATABASE_URL` pointing at the database to read:

```sh
python -m scripts.retention_report --as-of 2026-12-28 --cohort-from 2026-12-21 --cohort-to 2026-12-27
```

Optional cleanup of expired events, then the same report:

```sh
python -m scripts.retention_report --as-of 2026-12-28 --cohort-from 2026-12-21 --cohort-to 2026-12-27 --cleanup --retain-days 400
```

The command prints JSON with `status`, `metrics`, `eligible`, `exclusions`, `coverage` and an additive `growth` section. When no learner is eligible for first-week return, `status` is `insufficient data` and shares are `null`. Empty growth rates are also `null`.

`--as-of` is the last local date included. Events dated after that day are ignored. A first-week window is mature when `--as-of` is at least six days after activation. D1 needs one full day, D7 needs seven. Day 7 sits outside the first-week window.

The published fixture is `src/tests/fixtures/three-learner-cohort.json`. Three mature learners yield first-week return `2/3`, D1 `1/3` and four-day habit `1/3`. A fourth learner first seen yesterday is immature for first-week reporting. Those first-week, D1, D7, habit, activation, discard and suppression definitions are unchanged.

## Ordered funnel and repeat-day section

`growth.version` is `1`. The same command above prints it. There is still no public `/measurement/report` or `/measurement/growth` route.

The hand-calculated fixture is `src/tests/fixtures/growth-reporting.json`. With `--as-of 2026-12-28 --cohort-from 2026-12-21 --cohort-to 2026-12-28` it yields visit `7`, optional selection `4`, start `6`, first answer `5`, completion `5`, direct starts `2`, weekly two-day completers `2/4`, drill D1 `1/4` and one pending immature learner.

Funnel rules:

- Count distinct learners, never completions or GA user totals.
- A learner enters the funnel at the first eligible `visit` whose local date sits in the cohort window.
- Selection is optional. `drill_setup` is not a selection. Direct starts without `drill_select` are reported separately.
- Start, first answer and completion link on the same `attempt_id` when those IDs exist.
- Losses, attempts, cancellations, incomplete attempts and unmatched observations stay in their own fields.
- Do not infer a visit, start or person from a later unmatched event.
- Guest history joins an account only after a confirmed binding.

Timing uses event timestamps. Time to first answer is the median seconds from the first visit to the first submitted answer. Completion within 24 hours uses mature visitors only. A visitor whose 24-hour window is still open on `--as-of` is pending and stays out of that denominator.

Repeat-day rules:

- The weekly metric is unique learners with graded drill completions on at least two distinct local dates in the last completed Monday–Sunday week, divided by weekly completers.
- Drill D1 and D7 start at the first eligible graded drill completion, including discarded grades that keep their date.
- Repeat later-day drill return is a graded drill on any later local date.
- Site return uses `visit` dates. Learning-day return also counts lessons, solves and journal facts. Neither replaces drill return.
- Corrections do not create a return. Duplicate activity IDs count once.
- Recorded `local_date` and the zone at activity survive later travel, midnight and DST.

Splits are aggregate only: guest or account, coarse acquisition, entry source, drill family and home variant. Missing `entry_source` is `unknown` or counted in coverage. Acquisition for a signed-in learner uses a sanitized first UTM source. Guest acquisition stays `unknown` because campaign values are not stored on measurement events.

Home-variant eligibility and attribution:

- A learner enters a home-variant arm only after an eligible cohort `visit` and the first valid visible `home_exposure` at or after that visit. Valid means `variant` is `control` or `treatment`.
- The qualifying visit still counts for the arm when it happened before exposure, including a catalog or lesson visit that later showed home.
- Catalog-only visitors, visit-only learners and anyone without a post-visit exposure stay out of `home_variant`. Exposure is never inferred from a catalog page, a hidden home card, or a later unmatched event.
- Attribute each learner once, to the first valid exposure. Later revisits, duplicate exposures and a crossover variant do not create a second arm assignment.
- Arm `visit`, `start`, `first_answer` and `completion` count unique learners. Start, first answer and completion require a valid attempt that starts at or after the assigned exposure. A completion that finished before exposure stays in the global funnel and does not convert the arm.
- `completion_within_24h` is mature first linked completion within 24 hours of the assigned exposure, inclusive. The window is pending while `--as-of` is still the exposure local date. Empty denominators publish `share: null`, with explicit `numerator`, `denominator` and `pending`.
- Global funnel, timing, weekly and return counts stay unchanged. Guest history joins an account only after a confirmed binding. Unbound guests stay separate. A later owner does not inherit another learner’s exposure.
- QA `home_preview`, measurement opt-out, internal traffic, a home card that is not the visible fresh-home surface, and delayed auth before the owner is known do not record an experiment exposure. Preview may still paint a variant for review. The public default remains course-first control, and `home_config=split` stays off unless a later review enables it.
- Historic rows created before revision `018` can lack `entry_source`, `attempt_id` and `variant`. Those gaps stay explicit: missing source is `unknown` or counted in coverage, and a missing variant cannot be reconstructed. Do not backfill an exposure from a later visit or catalog start.

Coverage limitations to read with every run:

- Internal and non-production traffic is denied before ingest, so excluded internal visits are not observed here.
- Opted-out guests stay out of funnel counts.
- Completions without `attempt_id`, and account practice without measurement events, are missing instrumentation.
- Unlinked guests stay separate until a confirmed bind.

## Query-to-URL measurement matrix

Organic search snippets and first-party landings use these canonical URLs. Keep campaign UTMs in attribution. Journey `entry_source` stays a coarse label (`lesson` or `guide`). Do not send the query text to GA.

| Query family | Canonical URL | Practice destination |
| --- | --- | --- |
| Speffz lettering scheme, edge and corner maps | `/lettering-system.html` | Five-sticker edge quiz `/drill?drill=EDGE_NOTATION_DRILL&count=5` |
| Speffz trainer, edge and corner drills | `/practice/speffz-trainer.html` | Immediate five-sticker quiz, with full edge and corner drills still available |
| Speffz lettering chart, printable reference | `/guides/speffz-notation.html` | Same five-sticker quiz. The page itself stays the print-ready chart, not a PDF |
| Memory techniques, letter pairs lesson | `/guides/improve-visualization-memory.html` | Flash Pairs with three pairs |
| Letter pair practice | `/practice/letter-pairs.html` | Flash Pairs with five pairs |
| Tracing edges lesson | `/guides/tracing-edges.html` | Edge Tracing with one scramble |
| Edge tracing practice | `/practice/edge-tracing.html` | Edge Tracing with one scramble |
| Parity | `/guides/parity.html` | On-page odd-or-even decision. No Bluetooth drill |

A start is recorded only after an explicit click. Paste, reload, Back, crawlers and a plain `/drill` visit stay on setup.

### Deployment annotation and SEO branch reconcile

Annotate the Speffz snippet deploy separately from later retention UX deploys. Compare matching full 28-day Search Console windows by query, URL, device and position after recrawl. Do not combine partial periods or sum URL impressions as distinct searches.

The parallel SEO branch `seo/speffz-search-snippets` commit `73551a964c62f96b470f2e068450176c60c896fe` owns the same title and description strings. Reconcile that branch exactly once: if those titles are already present, reuse them; otherwise apply the values above. Do not fetch, merge or replace retention templates to complete the reconcile, and do not apply the snippet change a second time after it lands.

## Production-host GA4 comparison

Compare only production HTTPS apex and www after the isolation guard. Do not subtract independent GA4 user totals from this first-party funnel, and do not treat GA4 `users` as distinct learners.

Suggested checks, using the same calendar window:

1. Confirm local, preview, staging, IP and `bld_internal_traffic` pages emit no GA hits.
2. On production, compare coarse GA events `drill_selected`, `training_session_start` and `training_session_complete` with first-party `drill_select`, `drill_start` and `graded_practice` counts. Differences can come from consent, opt-out, offline queues or URL preselection.
3. Keep campaign UTMs in the existing attribution record. Journey `entry_source` is a separate coarse label.
4. An optional Search Console comparison uses an exported aggregate of clicks, impressions, CTR and position for matching full periods. Do not fetch Search Console from this command, and do not sum URL impressions as distinct searches.

No live GA, Search Console or production database access is required to run the report tests. Use the SQLite fixtures.

## Event dictionary

Every stored event has version `1`, a stable `event_id`, a coarse `kind`, a pseudonymous `learner_key`, UTC `occurred_at`, the observed IANA `time_zone`, `is_time_zone_fallback`, the derived `local_date`, and `source_category` (`guest` or `account`).

| Kind | Counts as a practice day | Extra fields | Notes |
| --- | --- | --- | --- |
| `visit` | No | optional `entry_source` (`home`, `daily`, `lesson`, `guide`, `catalog`, `share`, `unknown`) | Deduplicated per learner and local date. Unknown stays unknown. Campaign UTMs stay in attribution, not in this field. |
| `graded_practice` | Yes, when the drill was graded | `drill_type`, `outcome` (`graded`, `saved`, `discarded`), optional `activity_id`, optional `attempt_id` | Activation is the first such completion. Discarded drills keep the grade date and keep no answers. Grade evidence stays on this kind. |
| `correction` | No | `drill_type`, optional `activity_id` | Does not activate and does not create a return. |
| `lesson` | No | `lesson` | A learning-day fact for later weekly display. |
| `solve` | Yes | optional `activity_id` | Independent first-solve reports. |
| `opt_out` | No | — | Stops later measurement for that key. |
| `plan_exposure` | No | optional `plan_id` | A daily plan was shown. |
| `plan_started` | No | optional `plan_id` | The learner started the shown plan. |
| `plan_finished` | No | optional `plan_id` | Every remaining step was completed. A skipped plan is not finished. |
| `journal` | Yes, for a logged independent attempt | optional `activity_id` | One event per independent journal entry. |
| `first_attempt` | Yes | optional `activity_id` | The learner’s first independent blind attempt. |
| `recovery` | No | optional `activity_id` | A later attempt or a Try now action after a miss. |
| `corrected_success` | No | optional `activity_id` | A success that was edited or deleted. Reports use the remaining evidence. |
| `drill_select` | No | `drill_type`, optional `entry_source` | The learner explicitly chose a drill. |
| `drill_setup` | No | `drill_type`, optional `entry_source` | Automatic setup from a URL, lesson link or daily preview. This is not a start. |
| `drill_start` | No | `drill_type`, `attempt_id`, optional `entry_source` | The learner actually began the attempt. A lesson link or smart-cube setup is not a start. |
| `first_action` | No | `drill_type`, `attempt_id` | First meaningful action on recall, tracing or a smart cube. Connection, hint, reveal and navigation are not actions. |
| `first_answer` | No | `drill_type`, `attempt_id` | First submitted answer on that attempt. One per attempt. |
| `drill_cancel` | No | `drill_type`, `attempt_id` | The learner cancelled a started attempt. |
| `drill_retry` | No | `drill_type`, `attempt_id` | An intentional retry. The next start uses a new `attempt_id`. |
| `home_exposure` | No | `variant` (`control` or `treatment`), optional `entry_source` | Eligible fresh home was shown. Returning learners are not exposed. Preview, opt-out, internal traffic, a hidden home card and delayed auth do not record this event. The first visible variant at or after the eligible visit stays the attribution value after the learner becomes returning. |

The server derives `local_date` from `occurred_at` and the submitted zone. An unusable zone falls back to UTC and is flagged. Historical dates stay as recorded after travel.

Never stored or sent to GA4 from these events: email, Firebase ID, raw attempts, scramble text, free text, per-sticker history, full URLs, query values, answers, moves or notes.

GA4 still receives the legacy `training_session_complete`, `training_session_start`, `training_session_cancel`, `drill_selected` and `activated_learner` signals. Journey `attempt_id` values stay in first-party measurement only. First-touch attribution in `attribution.ts` is unchanged. Measurement uses a separate browser key, `bld_measurement_guest_id`.

### Journey examples

A lesson link that only preselects edge notation:

```json
{ "version": 1, "event_id": "setup_EDGE_NOTATION_DRILL_ab12cd34", "kind": "drill_setup", "drill_type": "EDGE_NOTATION_DRILL", "entry_source": "lesson" }
```

The same learner then starts, answers and grades one attempt:

```json
{ "kind": "drill_start", "drill_type": "EDGE_NOTATION_DRILL", "attempt_id": "att9f3c1a2b4d5e6f70", "entry_source": "lesson" }
{ "kind": "first_answer", "drill_type": "EDGE_NOTATION_DRILL", "attempt_id": "att9f3c1a2b4d5e6f70" }
{ "kind": "graded_practice", "drill_type": "EDGE_NOTATION_DRILL", "outcome": "graded", "activity_id": "note-1", "attempt_id": "att9f3c1a2b4d5e6f70" }
```

A privacy page visit with no campaign match:

```json
{ "kind": "visit", "entry_source": "unknown" }
```

Downgrading revision `018` drops `entry_source`, `attempt_id` and `variant` from `measurement_events`.

## Deduplication

- Guest events are unique on `(learner_key, event_id)`.
- Account events are unique on `(user_id, event_id)`. The server assigns the account key; the client key cannot override it.
- A replay with the same payload is a `duplicate`.
- A replay with a conflicting payload returns `conflict` and leaves the original row unchanged.
- A graded outcome may still become `saved` or `discarded`.
- Confirmed guest import writes `measurement_guest_bindings` and attaches those guest events to the account. A second account receives HTTP 409. Replaying the import does not change cohort counts.
- Guest identity rotates after a confirmed bind and when leaving an account, so the next person on the device is a new key.

## Cleanup and deletion

New measurement events are kept for 400 days so a D29 window and a later review still have the source rows. `--cleanup` deletes events whose `occurred_at` is older than `--retain-days` before `--as-of`.

A guest opt-out records the learner key in `measurement_opt_outs` and rejects later events for that key. Local practice continues with analytics off. Account practice activities remain the functional history for signed-in learners; they are not GA4 exports.

Downgrading revision `009` drops `measurement_events`, `measurement_guest_bindings` and `measurement_opt_outs`.

## Telemetry isolation

Historical GA4 totals mixed production learners with local and preview traffic. The old loaders skipped only `localhost` and `127.0.0.1`. Opening the same HTML on a LAN IP, a preview host, staging, or a test hostname still requested `googletagmanager.com`. Direct static pages used `public/ga-init.js` independently of the SPA wrapper. `index.html` also preconnected to Tag Manager before any host check. First-party measurement could post to the production API when a non-production page inherited that base URL.

Current emitters:

- `public/ga-init.js` on static and SPA documents. It still creates a local `dataLayer` stub. It loads gtag.js only on `https://blindfoldcubing.com` and `https://www.blindfoldcubing.com`.
- `src/services/analytics.ts` and `src/analytics-static.ts` share `src/services/telemetry-policy.ts`. Real script load and dispatch stay default-deny.
- `src/services/measurement.ts` flushes the guest queue only when first-party send is allowed. A production API URL is not contacted from local, IP, preview, staging or test pages.
- `serve.py` does not inject Tag Manager. Offline `sw.js` leaves analytics requests untouched.
- Test fixtures inject a collector or keep the localhost `dataLayer` stub. They intercept analytics hosts before page scripts. They do not call live GA.

Allow real telemetry only on production HTTPS apex and www, and only when the existing analytics preference is on. Deny local, IP, preview, staging, test, opt-out and the `bld_internal_traffic` switch before initialization and queued flush. The Settings switch is reversible and survives navigation. Campaign query strings do not write a persistent opt-out.

Localhost keeps the previous in-memory guard so existing page-view tests can observe mocked events without a network request. Functional saves, guest progress, offline retry, consent withdrawal and account sync stay independent of whether a telemetry request is allowed.

## Coverage limitations

- Guests appear only when measurement is permitted and the browser can reach the API. Offline or opted-out guests are missing from guest counts.
- Unlinked guest browsers are reported in `coverage.unlinked_guests` and stay out of the account baseline until a confirmed import.
- Signed-in practice is counted from dated `practice_activities`, including learners who turned analytics off. `coverage.account_practice_without_events` shows that gap.
- Preexisting histories with a session earlier than the first dated grade are labeled first-observed and kept out of the new-learner baseline.
- Immature activations stay out of the matching denominator.
- There is no public `/measurement/report` route. Guest ingest is rate-limited (30 batches per hour per client, 50 events per batch).
- Plan exposure and journal events are accepted so later stages can emit them. They are not required for this baseline.
- Existing attribution activation (`activated_learner`) is a separate definition and is not redefined here.
