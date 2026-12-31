/**
 * Optional drill feedback kept in this browser, one store per owner.
 * Deletion keeps a tombstone. Drafts are isolated by owner and result ID.
 */

import type { DrillType } from '../types.js';
import type { KeyValueStore } from '../services/learning-path.js';
import { localDateString, observeTimeZone, type ObservedTimeZone } from '../utils/local-date.js';
import { browserStore } from './practice-activity-local.js';
import {
  FEEDBACK_VERSION,
  validateFeedback,
  type FeedbackSourceKind
} from '../services/drill-feedback.js';

const STORE_KEY = 'bld_drill_feedback_v1';
const DRAFT_KEY = 'bld_drill_feedback_draft_v1';

export type FeedbackSyncState = 'local' | 'pending' | 'synced' | 'refused';

export interface DrillFeedback {
  version: number;
  sourceKind: FeedbackSourceKind;
  sourceId: string;
  drillType: DrillType | string;
  tags: string[];
  note: string;
  deleted: boolean;
  occurredAt: string;
  timeZone: string;
  isTimeZoneFallback: boolean;
  localDate: string;
  importedBy?: string;
}

export interface StoredFeedback {
  feedback: DrillFeedback;
  sync: FeedbackSyncState;
  guestKey?: string;
  importedBy?: string;
}

export interface FeedbackDraft {
  sourceKind: FeedbackSourceKind;
  sourceId: string;
  drillType: DrillType | string;
  tags: string[];
  note: string;
}

interface FeedbackStore {
  version: number;
  guestKey?: string;
  items: StoredFeedback[];
}

function ownerKey(prefix: string, owner: string | null): string {
  return owner ? `${prefix}:${owner}` : prefix;
}

function createGuestKey(): string {
  return `guest_${Math.random().toString(36).slice(2, 12)}`;
}

function asStored(entry: unknown): StoredFeedback | null {
  if (!entry || typeof entry !== 'object') return null;
  const row = entry as StoredFeedback & DrillFeedback & { sync?: FeedbackSyncState };
  if (row.feedback?.sourceId && row.feedback.sourceKind) {
    return {
      feedback: row.feedback,
      sync: row.sync ?? 'local',
      guestKey: row.guestKey,
      importedBy: row.importedBy
    };
  }
  if (row.sourceId && row.sourceKind) {
    const { sync, guestKey, importedBy, ...feedback } = row;
    return {
      feedback: feedback as DrillFeedback,
      sync: sync ?? 'local',
      guestKey,
      importedBy
    };
  }
  return null;
}

function readStore(owner: string | null, store: KeyValueStore): FeedbackStore {
  try {
    const raw = store.getItem(ownerKey(STORE_KEY, owner));
    const parsed = raw ? JSON.parse(raw) as FeedbackStore : null;
    if (!parsed || parsed.version !== FEEDBACK_VERSION || !Array.isArray(parsed.items)) {
      return { version: FEEDBACK_VERSION, items: [] };
    }
    return {
      version: FEEDBACK_VERSION,
      guestKey: parsed.guestKey,
      items: parsed.items.map(asStored).filter((entry): entry is StoredFeedback => Boolean(entry))
    };
  } catch {
    return { version: FEEDBACK_VERSION, items: [] };
  }
}

function writeStore(owner: string | null, data: FeedbackStore, store: KeyValueStore): boolean {
  try {
    store.setItem(ownerKey(STORE_KEY, owner), JSON.stringify({
      version: FEEDBACK_VERSION,
      guestKey: data.guestKey,
      items: data.items.map(entry => ({
        ...entry.feedback,
        sync: entry.sync,
        guestKey: entry.guestKey,
        importedBy: entry.importedBy
      }))
    }));
    return true;
  } catch {
    return false;
  }
}

function sameKey(feedback: DrillFeedback, sourceKind: string, sourceId: string): boolean {
  return feedback.sourceKind === sourceKind && feedback.sourceId === sourceId;
}

export function readStoredFeedback(owner: string | null, store: KeyValueStore = browserStore): StoredFeedback[] {
  return readStore(owner, store).items;
}

export function readFeedback(owner: string | null, store: KeyValueStore = browserStore): DrillFeedback[] {
  return readStore(owner, store).items.map(entry => ({ ...entry.feedback, importedBy: entry.importedBy }));
}

export function findFeedback(
  owner: string | null,
  sourceKind: FeedbackSourceKind,
  sourceId: string,
  store: KeyValueStore = browserStore
): DrillFeedback | null {
  const row = readStore(owner, store).items.find(entry => sameKey(entry.feedback, sourceKind, sourceId));
  return row && !row.feedback.deleted ? row.feedback : null;
}

export function saveFeedback(
  owner: string | null,
  details: {
    sourceKind: FeedbackSourceKind;
    sourceId: string;
    drillType: DrillType | string;
    tags: string[];
    note?: string;
  },
  { now = new Date(), zone = observeTimeZone() }: { now?: Date; zone?: ObservedTimeZone } = {},
  store: KeyValueStore = browserStore
): DrillFeedback {
  const checked = validateFeedback(details);
  if (!checked.ok) throw new Error(checked.error);
  const data = readStore(owner, store);
  const existing = data.items.find(entry => sameKey(entry.feedback, details.sourceKind, details.sourceId));
  if (existing?.feedback.deleted) return existing.feedback;
  const feedback: DrillFeedback = {
    version: existing ? existing.feedback.version + 1 : 1,
    sourceKind: details.sourceKind,
    sourceId: details.sourceId,
    drillType: details.drillType,
    tags: checked.tags,
    note: checked.note,
    deleted: false,
    occurredAt: existing?.feedback.occurredAt ?? now.toISOString(),
    timeZone: existing?.feedback.timeZone ?? zone.timeZone,
    isTimeZoneFallback: existing?.feedback.isTimeZoneFallback ?? zone.isFallback,
    localDate: existing?.feedback.localDate ?? localDateString(now, zone.timeZone)
  };
  const guestKey = owner ? undefined : data.guestKey ?? createGuestKey();
  const stored: StoredFeedback = owner
    ? { feedback, sync: 'pending', guestKey: existing?.guestKey }
    : { feedback, sync: 'local', guestKey };
  const items = existing
    ? data.items.map(entry => sameKey(entry.feedback, details.sourceKind, details.sourceId) ? stored : entry)
    : [...data.items, stored];
  if (!writeStore(owner, { version: FEEDBACK_VERSION, guestKey, items }, store)) {
    throw new Error('Feedback could not be stored');
  }
  clearFeedbackDraft(owner, details.sourceKind, details.sourceId, store);
  return feedback;
}

export function deleteFeedback(
  owner: string | null,
  sourceKind: FeedbackSourceKind,
  sourceId: string,
  { now = new Date(), zone = observeTimeZone() }: { now?: Date; zone?: ObservedTimeZone } = {},
  store: KeyValueStore = browserStore
): DrillFeedback {
  const data = readStore(owner, store);
  const existing = data.items.find(entry => sameKey(entry.feedback, sourceKind, sourceId));
  const feedback: DrillFeedback = {
    version: (existing?.feedback.version ?? 0) + 1,
    sourceKind,
    sourceId,
    drillType: existing?.feedback.drillType ?? '',
    tags: [],
    note: '',
    deleted: true,
    occurredAt: existing?.feedback.occurredAt ?? now.toISOString(),
    timeZone: existing?.feedback.timeZone ?? zone.timeZone,
    isTimeZoneFallback: existing?.feedback.isTimeZoneFallback ?? zone.isFallback,
    localDate: existing?.feedback.localDate ?? localDateString(now, zone.timeZone)
  };
  const stored: StoredFeedback = owner
    ? { feedback, sync: 'pending', guestKey: existing?.guestKey }
    : { feedback, sync: 'local', guestKey: data.guestKey };
  const items = existing
    ? data.items.map(entry => sameKey(entry.feedback, sourceKind, sourceId) ? stored : entry)
    : [...data.items, stored];
  writeStore(owner, { ...data, items }, store);
  clearFeedbackDraft(owner, sourceKind, sourceId, store);
  return feedback;
}

export function writeFeedbackDraft(
  owner: string | null,
  draft: FeedbackDraft,
  store: KeyValueStore = browserStore
): void {
  try {
    store.setItem(ownerKey(DRAFT_KEY, owner), JSON.stringify(draft));
  } catch {
    // A blocked store still lets the learner continue without a draft
  }
}

export function readFeedbackDraft(
  owner: string | null,
  sourceKind: FeedbackSourceKind,
  sourceId: string,
  store: KeyValueStore = browserStore
): FeedbackDraft | null {
  try {
    const raw = store.getItem(ownerKey(DRAFT_KEY, owner));
    const parsed = raw ? JSON.parse(raw) as FeedbackDraft : null;
    if (!raw) return null;
    if (!parsed || parsed.sourceKind !== sourceKind || parsed.sourceId !== sourceId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearFeedbackDraft(
  owner: string | null,
  sourceKind?: FeedbackSourceKind,
  sourceId?: string,
  store: KeyValueStore = browserStore
): void {
  try {
    if (!sourceKind || !sourceId) {
      store.setItem(ownerKey(DRAFT_KEY, owner), '');
      return;
    }
    const current = readFeedbackDraft(owner, sourceKind, sourceId, store);
    if (current) store.setItem(ownerKey(DRAFT_KEY, owner), '');
  } catch {
    // Ignore a blocked store
  }
}

export function clearAllFeedbackDrafts(
  previousOwner?: string | null,
  store: KeyValueStore = browserStore
): void {
  try {
    store.setItem(DRAFT_KEY, '');
    const owners = new Set<string>();
    const active = store.getItem('bld_active_account');
    if (active) owners.add(active);
    if (previousOwner) owners.add(previousOwner);
    for (const owner of owners) store.setItem(`${DRAFT_KEY}:${owner}`, '');
  } catch {
    // Ignore a blocked store
  }
}

export function claimGuestFeedback(uid: string, store: KeyValueStore = browserStore): number {
  const guest = readStore(null, store);
  const claimed = guest.items.filter(entry => !entry.importedBy && !entry.feedback.deleted);
  if (!claimed.length) return 0;
  const account = readStore(uid, store);
  const known = new Set(account.items.map(entry => `${entry.feedback.sourceKind}:${entry.feedback.sourceId}`));
  const added = claimed
    .filter(entry => !known.has(`${entry.feedback.sourceKind}:${entry.feedback.sourceId}`))
    .map(entry => ({ ...entry, sync: 'pending' as const, importedBy: undefined }));
  writeStore(uid, { ...account, items: [...account.items, ...added] }, store);
  writeStore(null, {
    ...guest,
    items: guest.items.map(entry => claimed.includes(entry) ? { ...entry, importedBy: uid } : entry)
  }, store);
  return added.length;
}

export function applyFeedbackSyncResults(
  owner: string,
  keys: Array<{ sourceKind: string; sourceId: string }>,
  results: Array<{ source_kind?: string; sourceKind?: string; source_id?: string; sourceId?: string; status: string }>,
  store: KeyValueStore = browserStore
): boolean {
  const data = readStore(owner, store);
  const byKey = new Map(results.map(result => [
    `${result.source_kind ?? result.sourceKind}:${result.source_id ?? result.sourceId}`,
    result.status
  ]));
  data.items = data.items.map(entry => {
    const key = `${entry.feedback.sourceKind}:${entry.feedback.sourceId}`;
    if (!keys.some(item => `${item.sourceKind}:${item.sourceId}` === key)) return entry;
    const status = byKey.get(key);
    if (status === 'rejected') return { ...entry, sync: 'refused' };
    if (status === 'stored' || status === 'duplicate') return { ...entry, sync: 'synced' };
    return entry;
  });
  return writeStore(owner, data, store);
}

export function mergeRemoteFeedback(
  owner: string,
  remote: DrillFeedback[],
  store: KeyValueStore = browserStore
): void {
  const data = readStore(owner, store);
  const known = new Map(data.items.map(entry => [`${entry.feedback.sourceKind}:${entry.feedback.sourceId}`, entry]));
  for (const feedback of remote) {
    const key = `${feedback.sourceKind}:${feedback.sourceId}`;
    const local = known.get(key);
    if (!local) {
      data.items.push({ feedback, sync: 'synced' });
      continue;
    }
    if (local.sync === 'pending') continue;
    if (feedback.version >= local.feedback.version) {
      known.set(key, { feedback, sync: 'synced' });
    }
  }
  data.items = [...known.values(), ...data.items.filter(entry => !known.has(`${entry.feedback.sourceKind}:${entry.feedback.sourceId}`))];
  const deduped = new Map<string, StoredFeedback>();
  data.items.forEach(entry => {
    const key = `${entry.feedback.sourceKind}:${entry.feedback.sourceId}`;
    const current = deduped.get(key);
    if (!current || entry.feedback.version >= current.feedback.version) deduped.set(key, entry);
  });
  writeStore(owner, { ...data, items: [...deduped.values()] }, store);
}
