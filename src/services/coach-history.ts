/**
 * Loads the full paged history the coach needs. Never assumes the latest 100 sessions are complete.
 */

import { getAllNotationSessions, getAllPracticeActivities, getAllSessions } from '../storage/storage-adapter.js';
import { getAllSessions as getLocalSessions } from '../storage/session-storage.js';
import { getAllNotationSessions as getLocalNotationSessions } from '../storage/notation-storage.js';
import { mergeOwnerSessions, readAccountSessions } from '../storage/account-session-local.js';
import { readActiveAccountId } from '../storage/course-progress-local.js';
import { browserStore, readStoredActivities } from '../storage/practice-activity-local.js';
import { readAttempts, readSkillEvidence } from '../storage/attempt-journal-local.js';
import { readReviewEvents } from '../storage/sticker-review-local.js';
import { readTracingResults } from '../storage/tracing-evidence-local.js';
import { readFeedback } from '../storage/drill-feedback-local.js';
import { readActiveCourseProgress } from '../storage/course-progress-local.js';
import { reduceReviewEvents } from './review-reducer.js';
import { currentOwner } from './practice-activity-sync.js';
import { localDateString, observeTimeZone } from '../utils/local-date.js';
import type { DailyPlanInput } from './daily-plan.js';
import { loadReviewEvents } from './sticker-review-sync.js';
import { syncTracingResults } from './tracing-evidence-sync.js';

function emptyCoachInput(owner: string | null, localDate: string, now: Date, zone: ReturnType<typeof observeTimeZone>): DailyPlanInput {
  return {
    owner,
    localDate,
    now,
    zone,
    progress: { started: false, completedLessons: [], lastVisitedLesson: null, lastVisitedAt: null },
    sessions: [],
    notationSessions: [],
    reviewRecords: [],
    attempts: [],
    skillEvidence: [],
    tracingResults: [],
    activities: [],
    feedback: []
  };
}

/** Local evidence only. Used to paint the daily plan before the async history load finishes. */
export function readLocalCoachInput(): DailyPlanInput {
  const owner = currentOwner() ?? readActiveAccountId();
  const zone = observeTimeZone();
  const now = new Date();
  const localDate = localDateString(now, zone.timeZone);
  try {
    return {
      owner,
      localDate,
      now,
      zone,
      progress: readActiveCourseProgress(),
      sessions: mergeOwnerSessions(getLocalSessions(), readAccountSessions(owner, 'session'), 'session'),
      notationSessions: mergeOwnerSessions(getLocalNotationSessions(), readAccountSessions(owner, 'notation'), 'notation'),
      reviewRecords: reduceReviewEvents(readReviewEvents(owner)),
      attempts: readAttempts(owner, browserStore, { includeAll: true }),
      skillEvidence: readSkillEvidence(owner, browserStore),
      tracingResults: readTracingResults(owner, browserStore),
      activities: readStoredActivities(owner).map(entry => entry.activity),
      feedback: readFeedback(owner, browserStore).filter(row => !row.deleted)
    };
  } catch {
    return emptyCoachInput(owner, localDate, now, zone);
  }
}

export async function loadCoachInput(): Promise<DailyPlanInput> {
  const owner = currentOwner() ?? readActiveAccountId();
  const zone = observeTimeZone();
  const now = new Date();
  const localDate = localDateString(now, zone.timeZone);
  try {
    if (owner) await syncTracingResults().catch(() => false);
    const [sessions, notationSessions, activities, reviewEvents] = await Promise.all([
      getAllSessions().catch(() => mergeOwnerSessions(getLocalSessions(), readAccountSessions(owner, 'session'), 'session')),
      getAllNotationSessions().catch(() => mergeOwnerSessions(getLocalNotationSessions(), readAccountSessions(owner, 'notation'), 'notation')),
      getAllPracticeActivities().catch(() => readStoredActivities(owner).map(entry => entry.activity)),
      loadReviewEvents().catch(() => readReviewEvents(owner))
    ]);
    return {
      owner,
      localDate,
      now,
      zone,
      progress: readActiveCourseProgress(),
      sessions,
      notationSessions,
      reviewRecords: reduceReviewEvents(reviewEvents),
      attempts: readAttempts(owner, browserStore, { includeAll: true }),
      skillEvidence: readSkillEvidence(owner, browserStore),
      tracingResults: readTracingResults(owner, browserStore),
      activities,
      feedback: readFeedback(owner, browserStore).filter(row => !row.deleted)
    };
  } catch {
    return readLocalCoachInput();
  }
}
