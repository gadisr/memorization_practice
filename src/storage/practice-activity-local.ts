/**
 * Dated practice kept in this browser, one store per owner. A guest's store stays on this device.
 * An account's store is the queue of activities its API has not confirmed yet.
 * This module does not load Firebase, so lesson pages can record before syncing.
 * Mirrors backend/src/schemas/practice_activity.py.
 */

import type { ActivityDetails, DrillOutcome, PracticeActivity, SolveSource } from '../types.js';
import type { KeyValueStore } from '../services/learning-path.js';
import { localDateString, observeTimeZone, type ObservedTimeZone } from '../utils/local-date.js';

const STORE_KEY = 'bld_practice_activities_v1';
const STORE_VERSION = 1;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
/** One ID per owner, so a second report on any device is the same milestone */
const FIRST_SOLVE_ID = 'first-solve';

/** Storage the browser blocks reads as empty here. Writing to it fails the same way as a full one. */
export const browserStore: KeyValueStore = {
  getItem: key => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => localStorage.setItem(key, value)
};

/** local: a guest's. refused: the API said this activity is invalid, so it stays here and is not sent again. */
export type SyncState = 'local' | 'pending' | 'synced' | 'refused';

export interface StoredActivity {
  activity: PracticeActivity;
  sync: SyncState;
  /** Identifies the guest history this came from, so only one account can import it */
  guestKey?: string;
  /** The account a guest activity was copied to */
  importedBy?: string;
}

export interface SyncResult {
  id: string;
  status: 'stored' | 'duplicate' | 'conflict' | 'rejected';
  activity: PracticeActivity | null;
}

export interface RecordOptions {
  id?: string;
  now?: Date;
  zone?: ObservedTimeZone;
}

export interface RecordedActivity {
  activity: PracticeActivity;
  /** False when the browser refused to store it */
  isStored: boolean;
  /** False when this ID was already recorded. The original is returned. */
  isNew: boolean;
}

interface ActivityStore {
  version: number;
  guestKey?: string;
  entries: StoredActivity[];
}

function storeKey(owner: string | null): string {
  return owner ? `${STORE_KEY}:${owner}` : STORE_KEY;
}

function isStoredActivity(value: unknown): value is StoredActivity {
  const activity = (value as StoredActivity | null)?.activity;
  return typeof activity?.id === 'string' && typeof activity.kind === 'string'
    && !Number.isNaN(Date.parse(activity.occurredAt)) && !Number.isNaN(Date.parse(activity.localDate));
}

function readStore(owner: string | null, store: KeyValueStore): ActivityStore {
  const empty: ActivityStore = { version: STORE_VERSION, entries: [] };
  try {
    const saved = JSON.parse(store.getItem(storeKey(owner)) ?? 'null') as ActivityStore | null;
    if (!saved || !Array.isArray(saved.entries)) return empty;
    return { ...saved, entries: saved.entries.filter(isStoredActivity) };
  } catch {
    return empty;
  }
}

function writeStore(owner: string | null, data: ActivityStore, store: KeyValueStore): boolean {
  // Written by a newer release in another tab. Leave it for that release.
  if (data.version !== STORE_VERSION) return false;
  try {
    store.setItem(storeKey(owner), JSON.stringify(data));
    return true;
  } catch (error) {
    console.error('Practice activity could not be stored:', error);
    return false;
  }
}

function createGuestKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function createActivityId(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

export function readStoredActivities(owner: string | null, store: KeyValueStore = browserStore): StoredActivity[] {
  return readStore(owner, store).entries;
}

/** Record something that is happening now. Repeating an ID keeps the first record and its date. */
export function recordActivity(
  owner: string | null,
  details: ActivityDetails,
  { id = createActivityId(), now = new Date(), zone = observeTimeZone() }: RecordOptions = {},
  store: KeyValueStore = browserStore
): RecordedActivity {
  const data = readStore(owner, store);
  const existing = data.entries.find(entry => entry.activity.id === id);
  if (existing) {
    if (existing.activity.kind === 'solve' && existing.activity.withdrawn) {
      const restored = writeSolveWithdrawn(owner, false, store);
      return { activity: restored?.activity ?? existing.activity, isStored: Boolean(restored), isNew: false };
    }
    return { activity: existing.activity, isStored: true, isNew: false };
  }

  const activity: PracticeActivity = {
    version: 1,
    id,
    occurredAt: now.toISOString(),
    timeZone: zone.timeZone,
    isTimeZoneFallback: zone.isFallback,
    localDate: localDateString(now, zone.timeZone),
    ...details
  };
  const guestKey = owner ? undefined : data.guestKey ?? createGuestKey();
  const entry: StoredActivity = owner ? { activity, sync: 'pending' } : { activity, sync: 'local', guestKey };
  const isStored = writeStore(owner, { ...data, guestKey, entries: [...data.entries, entry] }, store);
  return { activity, isStored, isNew: true };
}

/** Finish a graded drill once. Looks in the owner's store, then in the guest's for a drill graded before sign-in. */
export function settleDrill(
  owner: string | null,
  id: string,
  outcome: Exclude<DrillOutcome, 'graded'>,
  store: KeyValueStore = browserStore
): void {
  for (const candidate of new Set([owner, null])) {
    const data = readStore(candidate, store);
    const index = data.entries.findIndex(({ activity }) =>
      activity.id === id && activity.kind === 'drill' && (
        activity.outcome === 'graded' || (outcome === 'discarded' && activity.outcome === 'saved')
      ));
    if (index < 0) continue;
    const entry = data.entries[index];
    data.entries[index] = {
      ...entry,
      activity: { ...entry.activity, outcome } as PracticeActivity,
      sync: candidate ? 'pending' : 'local'
    };
    writeStore(candidate, data, store);
    return;
  }
}

export function findFirstSolve(owner: string | null, store: KeyValueStore = browserStore): StoredActivity | null {
  return readStoredActivities(owner, store).find(entry =>
    entry.activity.kind === 'solve' && !entry.activity.withdrawn) ?? null;
}

function writeSolveWithdrawn(
  owner: string | null,
  withdrawn: boolean,
  store: KeyValueStore
): StoredActivity | null {
  const data = readStore(owner, store);
  const index = data.entries.findIndex(entry => entry.activity.kind === 'solve');
  if (index < 0) return null;
  const entry = data.entries[index];
  if (entry.activity.kind !== 'solve') return null;
  data.entries[index] = {
    ...entry,
    activity: { ...entry.activity, withdrawn },
    sync: owner ? 'pending' : 'local'
  };
  return writeStore(owner, data, store) ? data.entries[index] : null;
}

/** Hide a first-solve report after the remaining evidence no longer supports it. */
export function withdrawFirstSolve(owner: string | null, store: KeyValueStore = browserStore): boolean {
  return writeSolveWithdrawn(owner, true, store) !== null;
}

/** The one success operation for both lessons. A repeated report returns the first one. */
export function recordFirstSolve(
  owner: string | null,
  source: SolveSource,
  store: KeyValueStore = browserStore
): RecordedActivity {
  return recordActivity(owner, { kind: 'solve', source, withdrawn: false }, { id: FIRST_SOLVE_ID }, store);
}

/**
 * Give guest activities of these kinds to an account. Practice moves. Lessons and the first solve are
 * copied, because the guest's course stays on this browser. Repeating it, or trying another account, adds nothing.
 */
export function claimGuestActivities(
  uid: string,
  kinds: PracticeActivity['kind'][],
  store: KeyValueStore = browserStore
): number {
  const guest = readStore(null, store);
  const claimed = guest.entries.filter(entry => kinds.includes(entry.activity.kind) && !entry.importedBy);
  if (claimed.length === 0) return 0;

  const account = readStore(uid, store);
  const known = new Set(account.entries.map(entry => entry.activity.id));
  const added = claimed
    .filter(entry => !known.has(entry.activity.id))
    .map(({ activity, guestKey }): StoredActivity => ({ activity, guestKey, sync: 'pending' }));
  if (!writeStore(uid, { ...account, entries: [...account.entries, ...added] }, store)) return 0;

  const isPractice = ({ activity }: StoredActivity): boolean => activity.kind === 'drill' || activity.kind === 'correction';
  writeStore(null, {
    ...guest,
    guestKey: createGuestKey(),
    entries: guest.entries
      .filter(entry => !claimed.includes(entry) || !isPractice(entry))
      .map(entry => claimed.includes(entry) ? { ...entry, importedBy: uid } : entry)
  }, store);
  return added.length;
}

/** Clear a guest's practice history. Lessons and the first solve belong to the course and stay. */
export function clearGuestPractice(store: KeyValueStore = browserStore): void {
  const guest = readStore(null, store);
  writeStore(null, {
    ...guest,
    entries: guest.entries.filter(({ activity }) => activity.kind === 'lesson' || activity.kind === 'solve')
  }, store);
}

/** Lessons and solves stay cached. A graded drill stays for a day in case it is still saved or discarded. */
function isStillNeeded({ activity }: StoredActivity, now: number): boolean {
  switch (activity.kind) {
    case 'lesson':
    case 'solve':
      return true;
    case 'correction':
      return false;
    case 'drill':
      return (activity.outcome === 'graded' || activity.outcome === 'saved')
        && now - Date.parse(activity.occurredAt) < MS_PER_DAY;
    default: {
      const unhandled: never = activity;
      return Boolean(unhandled);
    }
  }
}

/** Apply the API's answers. An activity that changed after it was sent stays pending. */
export function applySyncResults(
  uid: string,
  sent: PracticeActivity[],
  results: SyncResult[],
  store: KeyValueStore = browserStore
): boolean {
  const data = readStore(uid, store);
  const sentById = new Map(sent.map(activity => [activity.id, activity]));
  const resultById = new Map(results.map(result => [result.id, result]));
  const outcomeOf = (activity?: PracticeActivity): string | null => activity?.kind === 'drill' ? activity.outcome : null;

  const entries = data.entries.flatMap((entry): StoredActivity[] => {
    const result = sentById.has(entry.activity.id) ? resultById.get(entry.activity.id) : undefined;
    if (!result) return [entry];
    if (result.status === 'rejected') return [];
    if (outcomeOf(entry.activity) !== outcomeOf(sentById.get(entry.activity.id))) return [entry];
    // The account's own record wins, for example a solve reported earlier on another device
    return [{ ...entry, activity: result.activity ?? entry.activity, sync: 'synced' }];
  });
  const now = Date.now();
  return writeStore(uid, {
    ...data, entries: entries.filter(entry => entry.sync !== 'synced' || isStillNeeded(entry, now))
  }, store);
}

export function markRefused(uid: string, id: string, store: KeyValueStore = browserStore): boolean {
  const data = readStore(uid, store);
  return writeStore(uid, {
    ...data,
    entries: data.entries.map(entry => entry.activity.id === id ? { ...entry, sync: 'refused' } : entry)
  }, store);
}

/** Keep a solve reported on another device, unless this device has one still waiting to be sent. */
export function cacheAccountSolve(uid: string, activity: PracticeActivity, store: KeyValueStore = browserStore): boolean {
  if (activity.kind === 'solve' && activity.withdrawn) return true;
  if (findFirstSolve(uid, store)) return true;
  const data = readStore(uid, store);
  const index = data.entries.findIndex(entry => entry.activity.kind === 'solve');
  if (index >= 0) {
    data.entries[index] = { ...data.entries[index], activity, sync: 'synced' };
    return writeStore(uid, data, store);
  }
  return writeStore(uid, { ...data, entries: [...data.entries, { activity, sync: 'synced' }] }, store);
}
