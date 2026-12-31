/**
 * Owner-scoped copies of signed-in results so History and the coach can recover
 * a save that is still pending, failed, or only on this device.
 */

import type { NotationSessionData, SessionData } from '../types.js';
import type { KeyValueStore } from '../services/learning-path.js';
import { browserStore } from './practice-activity-local.js';
import { isDiscardedResult } from './discarded-results-local.js';

const STORE_KEY = 'bld_account_sessions_v1';
const STORE_VERSION = 1;

export type AccountSessionKind = 'session' | 'notation';
export type AccountSessionSync = 'pending' | 'synced';

export interface StoredAccountSession {
  id: string;
  kind: AccountSessionKind;
  session: SessionData | NotationSessionData;
  sync: AccountSessionSync;
}

interface AccountSessionStore {
  version: number;
  entries: StoredAccountSession[];
}

function ownerKey(owner: string): string {
  return `${STORE_KEY}:${owner}`;
}

function readStore(owner: string, store: KeyValueStore): AccountSessionStore {
  try {
    const parsed = JSON.parse(store.getItem(ownerKey(owner)) ?? 'null') as AccountSessionStore | null;
    if (!parsed || parsed.version !== STORE_VERSION || !Array.isArray(parsed.entries)) {
      return { version: STORE_VERSION, entries: [] };
    }
    return parsed;
  } catch {
    return { version: STORE_VERSION, entries: [] };
  }
}

function writeStore(owner: string, data: AccountSessionStore, store: KeyValueStore): boolean {
  try {
    store.setItem(ownerKey(owner), JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function writeAccountSession(
  owner: string,
  kind: AccountSessionKind,
  session: SessionData | NotationSessionData,
  sync: AccountSessionSync,
  store: KeyValueStore = browserStore
): void {
  if (isDiscardedResult(owner, kind, session.id, store)) return;
  const data = readStore(owner, store);
  const index = data.entries.findIndex(entry => entry.kind === kind && entry.id === session.id);
  const next = { id: session.id, kind, session, sync };
  if (index >= 0) data.entries[index] = next;
  else data.entries.push(next);
  writeStore(owner, data, store);
}

export function markAccountSessionSynced(
  owner: string,
  kind: AccountSessionKind,
  id: string,
  store: KeyValueStore = browserStore
): void {
  const data = readStore(owner, store);
  data.entries = data.entries.map(entry =>
    entry.kind === kind && entry.id === id ? { ...entry, sync: 'synced' as const } : entry
  );
  writeStore(owner, data, store);
}

export function deleteAccountSession(
  owner: string,
  kind: AccountSessionKind,
  id: string,
  store: KeyValueStore = browserStore
): void {
  const data = readStore(owner, store);
  data.entries = data.entries.filter(entry => !(entry.kind === kind && entry.id === id));
  writeStore(owner, data, store);
}

export function readAccountSessions(
  owner: string | null,
  kind: AccountSessionKind,
  store: KeyValueStore = browserStore
): StoredAccountSession[] {
  if (!owner) return [];
  return readStore(owner, store).entries.filter(entry =>
    entry.kind === kind && !isDiscardedResult(owner, kind, entry.id, store)
  );
}

export function pendingAccountSessions(
  owner: string | null,
  store: KeyValueStore = browserStore
): StoredAccountSession[] {
  return owner ? readStore(owner, store).entries.filter(entry =>
    entry.sync === 'pending' && !isDiscardedResult(owner, entry.kind, entry.id, store)
  ) : [];
}

function resultKey(session: { id: string; activityId?: string }): string {
  return session.activityId || session.id;
}

export function mergeOwnerSessions<T extends { id: string; activityId?: string }>(
  remote: T[],
  local: StoredAccountSession[],
  kind: AccountSessionKind
): T[] {
  const byId = new Map<string, T>();
  for (const session of remote) byId.set(resultKey(session), session);
  for (const entry of local) {
    if (entry.kind !== kind) continue;
    const session = entry.session as unknown as T;
    const key = resultKey(session);
    if (!byId.has(key) && !byId.has(session.id)) byId.set(key, session);
  }
  return [...byId.values()];
}
