/**
 * Writes guest first-touch and activation onto the signed-in account (AN-10 / AN-9).
 */

import { putUserAttribution } from './api-client.js';
import {
  ACTIVATION_KEY,
  abandonGuestAttribution,
  discardGuestAttribution,
  markAccountActivated,
  markClaimInProgress,
  readActivation,
  readGuestAttribution,
  toAttributionPayload,
  type KeyValueStore
} from './attribution.js';

function browserStore(): KeyValueStore {
  return window.localStorage;
}

export async function claimGuestAttribution(uid: string, store: KeyValueStore = browserStore()): Promise<boolean> {
  const record = markClaimInProgress(uid, store);
  if (!record) return false;
  try {
    await putUserAttribution(toAttributionPayload(record, readActivation(store)));
    if (record.activation?.sent || readActivation(store)?.sent) markAccountActivated(store);
    discardGuestAttribution(store);
    store.removeItem(ACTIVATION_KEY);
    return true;
  } catch (error) {
    console.error('Attribution claim failed:', error);
    return false;
  }
}

export function abandonClaimForOtherUser(uid: string, store: KeyValueStore = browserStore()): void {
  const record = readGuestAttribution(store);
  if (!record) return;
  if (record.status === 'claim_in_progress' && record.boundUid && record.boundUid !== uid) {
    abandonGuestAttribution(store);
  }
}

export function abandonPendingOnExistingSignIn(store: KeyValueStore = browserStore()): void {
  const record = readGuestAttribution(store);
  if (!record) return;
  if (record.status === 'pending' || record.status === 'abandoned') {
    abandonGuestAttribution(store);
  }
}
