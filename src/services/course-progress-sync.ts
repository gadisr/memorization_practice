/**
 * Sync the signed-in learner's lesson position with the account API.
 * If the API is unavailable, the account's local copy stays in use and the next page load retries.
 */

import { getAuthState, getIdentityVersion, waitForAuthInit } from './auth-service.js';
import { getCourseProgress, putCourseProgress } from './api-client.js';
import {
  mergeCourseProgress,
  progressFromApi,
  progressToApi,
  type CourseProgress
} from './learning-path.js';
import {
  readActiveAccountId,
  readActiveCourseProgress,
  writeActiveAccountId,
  writeActiveCourseProgress
} from '../storage/course-progress-local.js';

const PENDING_PREFIX = 'bld_course_progress_pending:';

function pendingKey(uid: string): string {
  return `${PENDING_PREFIX}${uid}`;
}

export async function syncAccountCourseProgress(): Promise<CourseProgress | null> {
  await waitForAuthInit();
  const version = getIdentityVersion();
  const auth = getAuthState();
  const uid = auth.user?.uid ?? null;
  if (!auth.isAuthenticated || !uid) {
    // Keep the last account key until Firebase finishes restoring a session on a lesson page.
    return null;
  }
  writeActiveAccountId(uid);

  const local = readActiveCourseProgress();
  try {
    const remote = progressFromApi(await getCourseProgress());
    if (getIdentityVersion() !== version || getAuthState().user?.uid !== uid) return null;
    const merged = mergeCourseProgress(local, remote);
    writeActiveCourseProgress(merged);
    const saved = progressFromApi(await putCourseProgress(progressToApi(merged)));
    if (getIdentityVersion() !== version || getAuthState().user?.uid !== uid) return null;
    writeActiveCourseProgress(saved);
    localStorage.removeItem(pendingKey(uid));
    return saved;
  } catch (error) {
    console.error('Course progress sync failed:', error);
    localStorage.setItem(pendingKey(uid), '1');
    return local;
  }
}

export function accountProgressNeedsRetry(uid: string | null = readActiveAccountId()): boolean {
  return Boolean(uid && localStorage.getItem(pendingKey(uid)) === '1');
}
