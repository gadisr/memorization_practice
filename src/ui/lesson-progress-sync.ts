/**
 * Loaded on a lesson page only when this browser last had a signed-in learner.
 * Guests never download Firebase from a lesson page.
 */

import { syncAccountCourseProgress } from '../services/course-progress-sync.js';
import { syncPracticeActivities } from '../services/practice-activity-sync.js';
import { syncAttemptJournal } from '../services/attempt-journal-sync.js';

/** Resolves true once the account has this lesson page's dated activities. */
export async function syncLessonAccount(): Promise<boolean> {
  await syncAccountCourseProgress();
  const journal = await syncAttemptJournal();
  const practice = await syncPracticeActivities({ includeSolves: true });
  return journal && practice;
}
