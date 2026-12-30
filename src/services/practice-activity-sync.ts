/**
 * Records practice for whoever is using the app and sends an account's waiting activities to the API.
 * Anything the API does not confirm stays on this device, and the next call tries again.
 */

import type { ActivityDetails, DrillOutcome, PracticeActivity } from '../types.js';
import { getAuthState, getCurrentUser, waitForAuthInit } from './auth-service.js';
import { ApiError, getPracticeActivities, putPracticeActivities } from './api-client.js';
import { readActiveAccountId } from '../storage/course-progress-local.js';
import {
  applySyncResults,
  browserStore,
  cacheAccountSolve,
  markRefused,
  readStoredActivities,
  recordActivity,
  settleDrill,
  type RecordOptions,
  type StoredActivity
} from '../storage/practice-activity-local.js';
import { currentJourneyAttempt, recordJourneyGrade } from './journey.js';
import { recordMeasurementFromActivity } from './measurement.js';

const BATCH_SIZE = 100;
const HTTP_UNPROCESSABLE = 422;

/** The signed-in learner, or null for a guest. Uses the last account until Firebase answers. */
export function currentOwner(): string | null {
  const { user, isLoading } = getAuthState();
  return isLoading ? readActiveAccountId(browserStore) : user?.uid ?? null;
}

/** Record practice that just happened. Never throws, so a full browser cannot block a drill. */
export function recordPractice(details: ActivityDetails, options?: RecordOptions): PracticeActivity {
  const owner = currentOwner();
  const { activity } = recordActivity(owner, details, options);
  currentJourneyAttempt();
  recordMeasurementFromActivity(activity, owner);
  if (activity.kind === 'drill') {
    recordJourneyGrade({ activityId: activity.id, drillType: activity.drillType });
  }
  void syncPracticeActivities();
  return activity;
}

export function settlePractice(id: string, outcome: Exclude<DrillOutcome, 'graded'>): void {
  settleDrill(currentOwner(), id, outcome);
  void syncPracticeActivities();
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Send what is waiting, one caller at a time. Resolves true only when the signed-in account has
 * confirmed everything. includeSolves also reads a solve reported on another device.
 */
export function syncPracticeActivities({ includeSolves = false } = {}): Promise<boolean> {
  const result = queue.then(() => runSync(includeSolves)).catch(error => {
    console.error('Practice activity sync failed:', error);
    return false;
  });
  queue = result;
  return result;
}

async function runSync(includeSolves: boolean): Promise<boolean> {
  await waitForAuthInit();
  const uid = getAuthState().user?.uid;
  if (!uid || getCurrentUser()?.uid !== uid) return false;

  const pending = readStoredActivities(uid).filter(entry => entry.sync === 'pending');
  for (let start = 0; start < pending.length; start += BATCH_SIZE) {
    await sendBatch(uid, pending.slice(start, start + BATCH_SIZE));
  }
  if (includeSolves) {
    const [solve] = await getPracticeActivities(0, 1, { kind: 'solve', expectedUid: uid });
    if (solve) cacheAccountSolve(uid, solve);
  }
  return readStoredActivities(uid).every(entry => entry.sync !== 'pending');
}

/** Throws when the batch must wait. One invalid activity does not hold back the others. */
async function sendBatch(uid: string, batch: StoredActivity[]): Promise<void> {
  try {
    const results = await putPracticeActivities(batch, uid);
    if (!applySyncResults(uid, batch.map(entry => entry.activity), results)) throw new Error('Sync result not stored');
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== HTTP_UNPROCESSABLE) throw error;
    if (batch.length === 1) {
      markRefused(uid, batch[0].activity.id);
      return;
    }
    for (const entry of batch) await sendBatch(uid, [entry]);
  }
}
