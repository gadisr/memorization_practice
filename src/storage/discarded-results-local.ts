/**
 * Owner-scoped tombstones so a delayed save or sync cannot restore an undone result.
 */

import type { KeyValueStore } from '../services/learning-path.js';
import { browserStore } from './practice-activity-local.js';

const STORE_KEY = 'bld_discarded_results_v1';

export type DiscardKind = 'session' | 'notation' | 'tracing';

interface DiscardStore {
  ids: string[];
}

function ownerKey(owner: string | null): string {
  return owner ? `${STORE_KEY}:${owner}` : STORE_KEY;
}

function recordKey(kind: DiscardKind, id: string): string {
  return `${kind}:${id}`;
}

function readStore(owner: string | null, store: KeyValueStore): DiscardStore {
  try {
    const parsed = JSON.parse(store.getItem(ownerKey(owner)) ?? 'null') as DiscardStore | null;
    return parsed && Array.isArray(parsed.ids) ? { ids: parsed.ids.filter(id => typeof id === 'string') } : { ids: [] };
  } catch {
    return { ids: [] };
  }
}

export function rememberDiscardedResult(
  owner: string | null,
  kind: DiscardKind,
  id: string,
  store: KeyValueStore = browserStore
): void {
  const data = readStore(owner, store);
  const key = recordKey(kind, id);
  if (data.ids.includes(key)) return;
  try {
    store.setItem(ownerKey(owner), JSON.stringify({ ids: [...data.ids, key] }));
  } catch (error) {
    console.error('Discarded result could not be remembered:', error);
  }
}

export function isDiscardedResult(
  owner: string | null,
  kind: DiscardKind,
  id: string,
  store: KeyValueStore = browserStore
): boolean {
  return readStore(owner, store).ids.includes(recordKey(kind, id));
}
