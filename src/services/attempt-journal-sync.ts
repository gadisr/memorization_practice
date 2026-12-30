/**
 * Sends an account's waiting journal rows to the API. Guests stay on this device.
 */

import { getAuthState, getCurrentUser, waitForAuthInit } from './auth-service.js';
import {
  ApiError,
  getSkillEvidence,
  getSolveAttempts,
  putSkillEvidence,
  putSolveAttempts
} from './api-client.js';
import {
  applyAttemptSyncResults,
  markAttemptRefused,
  mergeRemoteAttempts,
  mergeRemoteEvidence,
  readStoredAttempts,
  readStoredEvidence
} from '../storage/attempt-journal-local.js';
import { syncPracticeActivities } from './practice-activity-sync.js';

const HTTP_UNPROCESSABLE = 422;

let queue: Promise<unknown> = Promise.resolve();

export function syncAttemptJournal({ includeRemote = true } = {}): Promise<boolean> {
  const result = queue.then(() => runSync(includeRemote)).catch(error => {
    console.error('Attempt journal sync failed:', error);
    return false;
  });
  queue = result;
  return result;
}

async function runSync(includeRemote: boolean): Promise<boolean> {
  await waitForAuthInit();
  const uid = getAuthState().user?.uid;
  if (!uid || getCurrentUser()?.uid !== uid) return false;

  const pending = readStoredAttempts(uid).filter(entry => entry.sync === 'pending');
  if (pending.length) {
    try {
      const results = await putSolveAttempts(pending, uid);
      if (!applyAttemptSyncResults(uid, pending.map(entry => entry.attempt), results)) {
        throw new Error('Journal sync result not stored');
      }
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== HTTP_UNPROCESSABLE) throw error;
      pending.forEach(entry => markAttemptRefused(uid, entry.attempt.id));
    }
  }

  const pendingEvidence = readStoredEvidence(uid).filter(entry => entry.sync === 'pending');
  if (pendingEvidence.length) {
    await putSkillEvidence(pendingEvidence, uid);
  }

  if (includeRemote) {
    const remote = await getSolveAttempts(uid);
    mergeRemoteAttempts(uid, remote.attempts, remote.tombstones);
    mergeRemoteEvidence(uid, await getSkillEvidence(uid));
  }
  await syncPracticeActivities({ includeSolves: true });
  return readStoredAttempts(uid).every(entry => entry.sync !== 'pending');
}
