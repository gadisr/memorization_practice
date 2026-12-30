/**
 * Sticker review events kept in this browser, one store per owner.
 * Guest history stays on this device until it is claimed by one account.
 */

import type { KeyValueStore } from '../services/learning-path.js';
import type { ReviewEvent } from '../services/review-reducer.js';
import { reduceReviewEvents, type ReviewRecord } from '../services/review-reducer.js';
import { browserStore } from './practice-activity-local.js';

const STORE_KEY = 'bld_sticker_review_v1';
const STORE_VERSION = 1;

export type ReviewSyncState = 'local' | 'pending' | 'synced' | 'refused';

export interface StoredReviewEvent {
  event: ReviewEvent;
  sync: ReviewSyncState;
  guestKey?: string;
  importedBy?: string;
}

interface ReviewStore {
  version: number;
  guestKey?: string;
  entries: StoredReviewEvent[];
}

function storeKey(owner: string | null): string {
  return owner ? `${STORE_KEY}:${owner}` : STORE_KEY;
}

function isStoredReviewEvent(value: unknown): value is StoredReviewEvent {
  const event = (value as StoredReviewEvent | null)?.event;
  return typeof event?.id === 'string' && typeof event.sessionId === 'string'
    && !Number.isNaN(Date.parse(event.occurredAt));
}

function readStore(owner: string | null, store: KeyValueStore): ReviewStore {
  const empty: ReviewStore = { version: STORE_VERSION, entries: [] };
  try {
    const saved = JSON.parse(store.getItem(storeKey(owner)) ?? 'null') as ReviewStore | null;
    if (!saved || !Array.isArray(saved.entries)) return empty;
    return { ...saved, entries: saved.entries.filter(isStoredReviewEvent) };
  } catch {
    return empty;
  }
}

function writeStore(owner: string | null, data: ReviewStore, store: KeyValueStore): boolean {
  if (data.version !== STORE_VERSION) return false;
  try {
    store.setItem(storeKey(owner), JSON.stringify(data));
    return true;
  } catch (error) {
    console.error('Sticker review could not be stored:', error);
    return false;
  }
}

function createGuestKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function readStoredReviewEvents(
  owner: string | null,
  store: KeyValueStore = browserStore
): StoredReviewEvent[] {
  return readStore(owner, store).entries;
}

export function readReviewEvents(owner: string | null, store: KeyValueStore = browserStore): ReviewEvent[] {
  return readStoredReviewEvents(owner, store).map(entry => entry.event);
}

export function readReviewRecords(owner: string | null, store: KeyValueStore = browserStore): ReviewRecord[] {
  return reduceReviewEvents(readReviewEvents(owner, store));
}

export function recordReviewEvent(
  owner: string | null,
  event: ReviewEvent,
  store: KeyValueStore = browserStore
): { event: ReviewEvent; isStored: boolean; isNew: boolean } {
  const data = readStore(owner, store);
  const existing = data.entries.find(entry => entry.event.id === event.id);
  if (existing) return { event: existing.event, isStored: true, isNew: false };

  const guestKey = owner ? undefined : data.guestKey ?? createGuestKey();
  const entry: StoredReviewEvent = owner
    ? { event, sync: event.tentative ? 'local' : 'pending' }
    : { event, sync: 'local', guestKey };
  const isStored = writeStore(owner, { ...data, guestKey, entries: [...data.entries, entry] }, store);
  return { event, isStored, isNew: true };
}

export function commitSessionReview(
  owner: string | null,
  sessionId: string,
  store: KeyValueStore = browserStore
): void {
  const data = readStore(owner, store);
  writeStore(owner, {
    ...data,
    entries: data.entries.map(entry => entry.event.sessionId === sessionId
      ? { ...entry, event: { ...entry.event, tentative: false }, sync: owner ? 'pending' : 'local' }
      : entry)
  }, store);
}

export function dropSessionReview(
  owner: string | null,
  sessionId: string,
  store: KeyValueStore = browserStore
): void {
  for (const candidate of new Set([owner, null])) {
    const data = readStore(candidate, store);
    const entries = data.entries.filter(entry => entry.event.sessionId !== sessionId);
    if (entries.length !== data.entries.length) writeStore(candidate, { ...data, entries }, store);
  }
}

export function dropTentativeReviews(owner: string | null, store: KeyValueStore = browserStore): void {
  const data = readStore(owner, store);
  writeStore(owner, { ...data, entries: data.entries.filter(entry => !entry.event.tentative) }, store);
}

/** Give a guest's committed review events to one account. A second account receives nothing. */
export function claimGuestReviewEvents(uid: string, store: KeyValueStore = browserStore): number {
  const guest = readStore(null, store);
  const claimed = guest.entries.filter(entry => !entry.importedBy && !entry.event.tentative);
  if (claimed.length === 0) return 0;

  const account = readStore(uid, store);
  const known = new Set(account.entries.map(entry => entry.event.id));
  const added = claimed
    .filter(entry => !known.has(entry.event.id))
    .map(({ event, guestKey }): StoredReviewEvent => ({ event, guestKey, sync: 'pending' }));
  if (!writeStore(uid, { ...account, entries: [...account.entries, ...added] }, store)) return 0;

  writeStore(null, {
    ...guest,
    guestKey: createGuestKey(),
    entries: guest.entries.filter(entry => !claimed.includes(entry))
  }, store);
  return added.length;
}

export function applyReviewSyncResults(
  uid: string,
  sent: ReviewEvent[],
  results: { id: string; status: string; event: ReviewEvent | null }[],
  store: KeyValueStore = browserStore
): boolean {
  const data = readStore(uid, store);
  const sentIds = new Set(sent.map(event => event.id));
  const resultById = new Map(results.map(result => [result.id, result]));
  const entries = data.entries.flatMap((entry): StoredReviewEvent[] => {
    const result = sentIds.has(entry.event.id) ? resultById.get(entry.event.id) : undefined;
    if (!result) return [entry];
    if (result.status === 'rejected') return [];
    return [{ ...entry, event: result.event ?? entry.event, sync: 'synced' }];
  });
  return writeStore(uid, { ...data, entries }, store);
}

export function mergeRemoteReviewEvents(
  uid: string,
  remote: ReviewEvent[],
  store: KeyValueStore = browserStore
): ReviewEvent[] {
  const local = readStoredReviewEvents(uid, store);
  const byId = new Map(remote.map(event => [event.id, { ...event, tentative: false }]));
  local.forEach(entry => {
    if (!byId.has(entry.event.id)) byId.set(entry.event.id, entry.event);
  });
  return [...byId.values()];
}

export function markReviewRefused(uid: string, id: string, store: KeyValueStore = browserStore): boolean {
  const data = readStore(uid, store);
  return writeStore(uid, {
    ...data,
    entries: data.entries.map(entry => entry.event.id === id ? { ...entry, sync: 'refused' } : entry)
  }, store);
}
