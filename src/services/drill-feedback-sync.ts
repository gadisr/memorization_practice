/**
 * Sends an account's waiting drill feedback to the API. Guests stay on this device.
 */

import { getAuthState, getCurrentUser, waitForAuthInit } from './auth-service.js';
import { getDrillFeedback, putDrillFeedback } from './api-client.js';
import {
  applyFeedbackSyncResults,
  mergeRemoteFeedback,
  readStoredFeedback,
  type DrillFeedback
} from '../storage/drill-feedback-local.js';
import { collectPagedRecords } from './session-paging.js';

let queue: Promise<unknown> = Promise.resolve();

export function syncDrillFeedback({ includeRemote = true } = {}): Promise<boolean> {
  const result = queue.then(() => runSync(includeRemote)).catch(error => {
    console.error('Drill feedback sync failed:', error);
    return false;
  });
  queue = result;
  return result;
}

async function runSync(includeRemote: boolean): Promise<boolean> {
  await waitForAuthInit();
  const uid = getAuthState().user?.uid;
  if (!uid || getCurrentUser()?.uid !== uid) return false;

  const pending = readStoredFeedback(uid).filter(entry => entry.sync === 'pending');
  if (pending.length) {
    const results = await putDrillFeedback(pending, uid);
    applyFeedbackSyncResults(
      uid,
      pending.map(entry => ({ sourceKind: entry.feedback.sourceKind, sourceId: entry.feedback.sourceId })),
      results
    );
  }

  if (includeRemote) {
    const remote = await collectPagedRecords((skip, limit) => getDrillFeedback(skip, limit, uid));
    mergeRemoteFeedback(uid, remote as unknown as DrillFeedback[]);
  }
  return true;
}
