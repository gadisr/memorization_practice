/**
 * Graded tracing results kept in this browser, one store per owner.
 * Corrections stay marked so skill checks can ignore them.
 */

import type { DrillType } from '../types.js';
import type { KeyValueStore } from '../services/learning-path.js';
import { localDateString, observeTimeZone, type ObservedTimeZone } from '../utils/local-date.js';
import { browserStore, createActivityId } from './practice-activity-local.js';
import { isDiscardedResult } from './discarded-results-local.js';

const STORE_KEY = 'bld_tracing_results_v1';
const STORE_VERSION = 1;

export type TracingSyncState = 'local' | 'pending' | 'synced' | 'refused';

export interface TracingResult {
  id: string;
  drillType: DrillType.EDGE_TRACING_DRILL | DrillType.CORNER_TRACING_DRILL;
  scramble: string;
  isCorrect: boolean;
  isCorrection: boolean;
  occurredAt: string;
  timeZone: string;
  isTimeZoneFallback: boolean;
  localDate: string;
}

export interface StoredTracingResult {
  result: TracingResult;
  sync: TracingSyncState;
  guestKey?: string;
  importedBy?: string;
}

interface TracingStore {
  version: number;
  guestKey?: string;
  results: StoredTracingResult[];
}

function ownerKey(owner: string | null): string {
  return owner ? `${STORE_KEY}:${owner}` : STORE_KEY;
}

function readStore(owner: string | null, store: KeyValueStore): TracingStore {
  try {
    const raw = store.getItem(ownerKey(owner));
    const parsed = raw ? JSON.parse(raw) as TracingStore : null;
    if (!parsed || parsed.version !== STORE_VERSION || !Array.isArray(parsed.results)) {
      return { version: STORE_VERSION, results: [] };
    }
    return parsed;
  } catch {
    return { version: STORE_VERSION, results: [] };
  }
}

function writeStore(owner: string | null, data: TracingStore, store: KeyValueStore): boolean {
  try {
    store.setItem(ownerKey(owner), JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function recordTracingResult(
  owner: string | null,
  details: {
    id?: string;
    drillType: DrillType.EDGE_TRACING_DRILL | DrillType.CORNER_TRACING_DRILL;
    scramble: string;
    isCorrect: boolean;
    isCorrection: boolean;
  },
  { now = new Date(), zone = observeTimeZone() }: { now?: Date; zone?: ObservedTimeZone } = {},
  store: KeyValueStore = browserStore
): TracingResult {
  const data = readStore(owner, store);
  const id = details.id ?? createActivityId();
  if (isDiscardedResult(owner, 'tracing', id, store)) {
    const existing = data.results.find(entry => entry.result.id === id);
    if (existing) return existing.result;
  }
  const existing = data.results.find(entry => entry.result.id === id);
  if (existing) return existing.result;
  const result: TracingResult = {
    id,
    drillType: details.drillType,
    scramble: details.scramble,
    isCorrect: details.isCorrect,
    isCorrection: details.isCorrection,
    occurredAt: now.toISOString(),
    timeZone: zone.timeZone,
    isTimeZoneFallback: zone.isFallback,
    localDate: localDateString(now, zone.timeZone)
  };
  const guestKey = owner ? undefined : data.guestKey;
  data.results.push({ result, sync: owner ? 'pending' : 'local', guestKey });
  writeStore(owner, data, store);
  return result;
}

export function readTracingResults(owner: string | null, store: KeyValueStore = browserStore): TracingResult[] {
  return readStore(owner, store).results.map(entry => entry.result);
}

export function deleteTracingResult(
  owner: string | null,
  resultId: string,
  store: KeyValueStore = browserStore
): void {
  const data = readStore(owner, store);
  writeStore(owner, { ...data, results: data.results.filter(entry => entry.result.id !== resultId) }, store);
}

export function readStoredTracingResults(owner: string | null, store: KeyValueStore = browserStore): StoredTracingResult[] {
  return readStore(owner, store).results;
}

export function applyTracingSyncResults(
  owner: string,
  ids: string[],
  results: { id: string; status: string }[],
  store: KeyValueStore = browserStore
): boolean {
  const data = readStore(owner, store);
  const byId = new Map(results.map(result => [result.id, result.status]));
  data.results = data.results.map(entry => {
    if (!ids.includes(entry.result.id)) return entry;
    const status = byId.get(entry.result.id);
    if (status === 'rejected') return { ...entry, sync: 'refused' };
    if (status === 'stored' || status === 'duplicate') return { ...entry, sync: 'synced' };
    return entry;
  });
  return writeStore(owner, data, store);
}

export function mergeRemoteTracingResults(
  owner: string,
  remote: TracingResult[],
  store: KeyValueStore = browserStore
): void {
  const data = readStore(owner, store);
  const known = new Set(data.results.map(entry => entry.result.id));
  for (const result of remote) {
    if (known.has(result.id) || isDiscardedResult(owner, 'tracing', result.id, store)) continue;
    data.results.push({ result, sync: 'synced' });
  }
  writeStore(owner, data, store);
}

export function claimGuestTracingResults(uid: string, store: KeyValueStore = browserStore): number {
  const guest = readStore(null, store);
  const claimed = guest.results.filter(entry => !entry.importedBy);
  if (!claimed.length) return 0;
  const account = readStore(uid, store);
  const known = new Set(account.results.map(entry => entry.result.id));
  const added = claimed.filter(entry => !known.has(entry.result.id)).map(entry => ({
    result: entry.result,
    sync: 'pending' as const
  }));
  writeStore(uid, { ...account, results: [...account.results, ...added] }, store);
  writeStore(null, {
    ...guest,
    results: guest.results.map(entry => claimed.includes(entry) ? { ...entry, importedBy: uid } : entry)
  }, store);
  return added.length;
}
