# Signed-in learner experience

26 December 2026 · [Frontend revision 47e4dc0](https://github.com/gadisr/memorization_practice/commit/47e4dc0fd015f0adfc567961d42ab6b12a5d8769) · Desktop Chrome

**Fix account switching first.** In the browser test, a saved drill stayed visible in History after the learner signed out and a different learner signed in. The next priority is continuity. A learner who moved to a fresh browser could find their drill in History, but Home had lost their place in the course.

## Scope and confidence

The learner can solve a 3×3 sighted and is learning blindfold solving on an ordinary cube. They want to save a short exercise, understand what to practice next and resume on another device.

- **Public production check.** The [homepage](https://blindfoldcubing.com/) and [lesson 1](https://blindfoldcubing.com/intro.html) were accessible through a web reader. Following the course link opened [lesson 2](https://blindfoldcubing.com/lettering-system.html) of the ten-lesson course. An independent retrieval returned an older eight-lesson page, so the reader alone cannot establish the deployed build.
- **Browser tests.** Playwright drove headless Chrome with the repository’s HTML, compiled TypeScript, drill data and local styles. Synthetic sign-in events and account-specific in-memory API responses replaced Firebase and production storage. Separate browser contexts represented different devices. External chart rendering, analytics, fonts and CDN styling were outside the test. The findings cover interactions and application state. They do not assess pixel layout or mobile usability.
- **Production limit.** The interactive browser could not resolve the production domain. No production credentials were submitted, no live account records were accessed and no live sessions were saved. Confirm the findings with designated test accounts before claiming production impact.

## What happened on the learning path

| Step | Observed in Chrome | Learner impact |
| --- | --- | --- |
| Sign in with an empty account | Home offered “Start learning.” | A clear first step. |
| Open Letters and choose five edge letters | The five exercises ran. Saving created one notation record and kept the results open. | The learner can review their work without losing the lesson. |
| Deliberately miss all five | The primary action still offered corner notation. Retry was secondary. | A beginner can interpret the most prominent action as a signal of readiness. |
| Continue from the drill to lesson 3 | Home offered “Continue: 3. Tracing edges” in the same browser. | The local return path worked. |
| Return with one saved session in a fresh browser | Home offered “Start Your Drills Now.” History showed the saved exercise. | The learner must rediscover the relevant lesson. |
| Sign in from an empty History screen | The empty state remained on screen. Selecting History again loaded the account’s rows. | Successful login looked like missing progress. |

## 1. Refresh every account-dependent screen when identity changes

**Priority 1 · Same-tab account isolation**

With one saved five-piece Edge Notation result, the header’s Sign Out control switched to the signed-out state. The table remained visible. After a different, empty account signed in, the same result was still displayed. Selecting History again showed the empty state. This is evidence of stale client display. The test did not establish cross-account access by the backend.

The reverse case also failed. A guest looking at empty History signed in to an account with saved results and saw no change until reopening History.

**Recommended change.** On logout or account switch, clear account-specific rows, details, chart data, filters and cached results immediately. Discard late responses associated with the previous identity. Refresh the active route once the new account is ready. Render a loading state while fetching.

**Acceptance test.** Use two synthetic accounts with distinguishable histories. Switch between them with History open, including a sign-out interval. The former learner’s rows must disappear immediately. The next learner’s own results must appear without another click. Repeat with a delayed response and browser Back.

[Auth listener](../../src/ui/auth-ui.ts#L37-L91) · [Route refresh](../../src/app.ts#L402-L410) · [History state](../../src/ui/renderer.ts#L288-L361)

## 2. Make course position follow the learner

**Priority 1 · Return visits**

On the same browser, the second account inherited the first learner’s lesson 2 shortcut. On a fresh browser, the original account had its session but no lesson shortcut. Practice sessions use the account API while lessons use a shared browser storage key.

**Recommended change.** Keep separate guest and account progress. Sync the last intentional lesson visit and completed lessons for each signed-in learner. Offer to import guest work when appropriate, especially on shared devices. Preserve the distinction between visiting a lesson and completing it.

For an account with session history and no known lesson position, offer **Find my lesson** alongside **Choose a drill**. One saved exercise gives little evidence that a learner can choose the right drill independently.

**Acceptance test.** Visit Tracing edges as learner A, sign in on a second browser and resume there. Learner B on the original browser must see B’s own starting point. Guest progress should remain separate unless imported.

[Home decision and progress](../../src/services/learning-path.ts#L170-L266) · [Lesson visits](../../src/ui/lesson.ts#L140-L156) · [Session persistence](../../src/storage/storage-adapter.ts)

## 3. Make the next exercise respond to performance

**Priority 2 · Learning quality**

Keep the short drills and the post-save results screen. The page already identifies four correct answers out of five as a useful milestone. Use that advice to order the learner’s options.

| Result | Suggested primary action | Keep available |
| --- | --- | --- |
| 0–2 correct | Review one missed edge with both stickers highlighted | Retry mistakes or continue |
| 3 correct | Retry missed stickers | Review the example or continue |
| 4–5 correct | Continue to corner notation | Review any mistake |

These thresholds are a teaching hypothesis. Validate them with sighted solvers new to blindfold methods. Measure whether they can identify a **different** two-color edge correctly, including which sticker determines the letter. A repeated answer to the same prompt gives weaker evidence.

**Example after a difficult set**

> You finished five edge letters. Let’s review one edge before trying corners. The white and green stickers belong to the same piece. Which side are you naming?

**Acceptance test.** Compare controlled 0/5 and 5/5 results. The first recommends guided review, the second recommends progression, and both allow a learner to continue freely. A retry should leave the original session count unchanged.

[Result controls](../../public/index.html#L565-L574) · [Decision logic](../../src/app.ts#L1617-L1643)

## 4. Repair the account entry points

**Priority 2 · Account controls**

| Browser observation | Expected behavior |
| --- | --- |
| “Sign in to sync” opened Create Account. Switching to Sign In then successfully transferred one synthetic guest session and removed its local copy. | Open Sign In directly and keep registration one click away. Confirm the number of imported sessions. |
| Settings displayed placeholder user information. Selecting Preferences left Profile open. | Populate the current identity and expose only functional sections. |
| The Settings logout control left the user signed in. The header logout control changed the identity. | Use a single logout action and complete the state reset from section 1. |
| Opening Settings as a guest and completing login left Home visible. | Return to the requested Settings screen after authentication. |

No password-change or account-deletion operation was attempted.

[Sync invitation](../../src/ui/renderer.ts#L1083-L1095) · [Modal selection](../../src/app.ts#L729-L737) · [Settings route](../../src/app.ts#L627-L637) · [Settings controls](../../public/index.html#L839-L942)

## 5. Keep History trustworthy when data is incomplete

**Priority 2 · Reporting accuracy**

- **Unavailable history.** A simulated HTTP 503 on notation history made the app show “No training sessions yet” for an account with a saved result. Show a retryable error for the affected section. Reserve the empty message for successful reads with zero records.
- **All time.** With 101 synthetic notation sessions and an API that honored the requested page size, the All time card showed 100. The client loaded 100 records. Use a full-range aggregate for the summary and fetch additional pages for the table. Check this against the real API contract before release.
- **Start learning during an outage.** The home button handler awaits both session requests before opening a lesson. Let a known course destination open independently of statistics availability. This last item comes from source inspection.

**Acceptance test.** Compare zero, one and 101 records. Exercise failed reads and retries separately. The learner should be able to distinguish an empty account, an unavailable service and a partially loaded history.

[API defaults](../../src/services/api-client.ts#L91-L185) · [History error handling](../../src/app.ts#L531-L573) · [Home action](../../src/app.ts#L655-L666) · [Range calculation](../../src/app.ts#L1809-L1828)

## Production verification checklist

Use designated test profiles and synthetic exercises only. Keep credentials and session data out of issue attachments.

- [ ] Sign in from Home, Settings and empty History. Verify the requested destination and identity each time.
- [ ] Save one five-letter set. Confirm it appears once after a reload. Check the feedback after a weak set and a strong set.
- [ ] Open the same learner on a second browser. Compare the next lesson and saved session.
- [ ] Verify both logout controls, account switching and browser Back with History open.
- [ ] Repeat on a narrow phone viewport. Check that the learner can reach the next action and sign out without horizontal scrolling.

**Release order.** Address identity changes and course ownership together. Then improve drill recommendations, Settings and history reliability. Preserve the short drill, same-browser resume and successful guest-session transfer.
