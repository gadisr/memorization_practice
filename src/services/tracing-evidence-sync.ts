/**
 * Sends an account's waiting tracing results to the API. Guests stay on this device.
 */

import { DrillType } from '../types.js';
import { getAuthState, getCurrentUser, waitForAuthInit } from './auth-service.js';
import { getTracingResults, putTracingResults } from './api-client.js';
import {
  applyTracingSyncResults,
  mergeRemoteTracingResults,
  readStoredTracingResults
} from '../storage/tracing-evidence-local.js';
import { collectPagedRecords } from './session-paging.js';

let queue: Promise<unknown> = Promise.resolve();

export function syncTracingResults({ includeRemote = true } = {}): Promise<boolean> {
  const result = queue.then(() => runSync(includeRemote)).catch(error => {
    console.error('Tracing evidence sync failed:', error);
    return false;
  });
  queue = result;
  return result;
}

async function runSync(includeRemote: boolean): Promise<boolean> {
  await waitForAuthInit();
  const uid = getAuthState().user?.uid;
  if (!uid || getCurrentUser()?.uid !== uid) return false;

  const pending = readStoredTracingResults(uid).filter(entry => entry.sync === 'pending');
  if (pending.length) {
    const results = await putTracingResults(pending, uid);
    applyTracingSyncResults(uid, pending.map(entry => entry.result.id), results);
  }

  if (includeRemote) {
    const remote = await collectPagedRecords((skip, limit) => getTracingResults(skip, limit, uid));
    mergeRemoteTracingResults(uid, remote.flatMap(result => {
      if (result.drillType !== 'EDGE_TRACING_DRILL' && result.drillType !== 'CORNER_TRACING_DRILL') return [];
      return [{
        ...result,
        drillType: result.drillType === 'EDGE_TRACING_DRILL' ? DrillType.EDGE_TRACING_DRILL : DrillType.CORNER_TRACING_DRILL
      }];
    }));
  }
  return readStoredTracingResults(uid).every(entry => entry.sync !== 'pending');
}
