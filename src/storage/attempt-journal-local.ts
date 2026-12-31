/**
 * Ordinary-cube attempts and skill evidence kept in this browser, one store per owner.
 * Deletion keeps a tombstone so a later replay cannot bring the attempt back.
 * This module does not load Firebase.
 */

import type { KeyValueStore } from '../services/learning-path.js';
import { localDateString, observeTimeZone, type ObservedTimeZone } from '../utils/local-date.js';
import { browserStore, createActivityId, findFirstSolve, recordFirstSolve, withdrawFirstSolve } from './practice-activity-local.js';
import {
  remainingIndependentSuccess,
  parseAttemptComment,
  parseAttemptSeconds,
  recoveryFor,
  type AttemptMode,
  type AttemptOutcome,
  type AttemptSymptom,
  type RecoveryOffer,
  type RecoveryStatus,
  type SkillKind
} from '../services/attempt-journal.js';

const STORE_KEY = 'bld_attempt_journal_v1';
const STORE_VERSION = 1;

export type JournalSyncState = 'local' | 'pending' | 'synced' | 'refused';

export interface SolveAttempt {
  version: number;
  id: string;
  mode: AttemptMode;
  outcome: AttemptOutcome;
  symptom: AttemptSymptom | null;
  recoveryStatus: RecoveryStatus | null;
  recovery: RecoveryOffer | null;
  deleted: boolean;
  occurredAt: string;
  timeZone: string;
  isTimeZoneFallback: boolean;
  localDate: string;
  memoSeconds: number | null;
  executionSeconds: number | null;
  comment: string | null;
}

export interface SkillEvidence {
  id: string;
  kind: SkillKind;
  confirmed: boolean;
  scramble?: string;
  occurredAt: string;
  timeZone: string;
  isTimeZoneFallback: boolean;
  localDate: string;
}

export interface StoredAttempt {
  attempt: SolveAttempt;
  sync: JournalSyncState;
  guestKey?: string;
  importedBy?: string;
}

export interface StoredEvidence {
  evidence: SkillEvidence;
  sync: JournalSyncState;
  guestKey?: string;
  importedBy?: string;
}

export interface RecordAttemptDetails {
  id?: string;
  mode: AttemptMode;
  outcome: AttemptOutcome;
  symptom?: AttemptSymptom | null;
  occurredAt?: string;
  memoSeconds?: number | null;
  executionSeconds?: number | null;
  comment?: string | null;
}

export interface RecordOptions {
  now?: Date;
  zone?: ObservedTimeZone;
}

interface JournalStore {
  version: number;
  guestKey?: string;
  attempts: StoredAttempt[];
  evidence: StoredEvidence[];
  consistencyOptIn: boolean;
}

function storeKey(owner: string | null): string {
  return owner ? `${STORE_KEY}:${owner}` : STORE_KEY;
}

function emptyStore(): JournalStore {
  return { version: STORE_VERSION, attempts: [], evidence: [], consistencyOptIn: false };
}

function normalizeAttempt(attempt: SolveAttempt): SolveAttempt {
  return {
    ...attempt,
    memoSeconds: attempt.memoSeconds ?? null,
    executionSeconds: attempt.executionSeconds ?? null,
    comment: attempt.comment ?? null
  };
}

function isStoredAttempt(value: unknown): value is StoredAttempt {
  const attempt = (value as StoredAttempt | null)?.attempt;
  return typeof attempt?.id === 'string' && typeof attempt.mode === 'string'
    && !Number.isNaN(Date.parse(attempt.occurredAt));
}

function readStore(owner: string | null, store: KeyValueStore): JournalStore {
  try {
    const saved = JSON.parse(store.getItem(storeKey(owner)) ?? 'null') as JournalStore | null;
    if (!saved || !Array.isArray(saved.attempts)) return emptyStore();
    return {
      version: saved.version ?? STORE_VERSION,
      guestKey: saved.guestKey,
      attempts: saved.attempts.filter(isStoredAttempt).map(entry => ({
        ...entry,
        attempt: normalizeAttempt(entry.attempt)
      })),
      evidence: Array.isArray(saved.evidence) ? saved.evidence : [],
      consistencyOptIn: Boolean(saved.consistencyOptIn)
    };
  } catch {
    return emptyStore();
  }
}

function writeStore(owner: string | null, data: JournalStore, store: KeyValueStore): boolean {
  if (data.version !== STORE_VERSION) return false;
  try {
    store.setItem(storeKey(owner), JSON.stringify(data));
    return true;
  } catch (error) {
    console.error('Attempt journal could not be stored:', error);
    return false;
  }
}

function createGuestKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function liveAttempts(data: JournalStore): SolveAttempt[] {
  return data.attempts
    .map((entry, index) => ({ attempt: entry.attempt, index }))
    .filter(row => !row.attempt.deleted)
    .sort((left, right) => Date.parse(right.attempt.occurredAt) - Date.parse(left.attempt.occurredAt)
      || right.index - left.index)
    .map(row => row.attempt);
}

function optionalSeconds(value: number | null | undefined, fallback: number | null): number | null {
  if (value === undefined) return fallback;
  const parsed = parseAttemptSeconds(value);
  return parsed.ok ? parsed.value : fallback;
}

function optionalComment(value: string | null | undefined, fallback: string | null): string | null {
  if (value === undefined) return fallback;
  const parsed = parseAttemptComment(value);
  return parsed.ok ? parsed.value : fallback;
}

function withRecovery(attempt: Omit<SolveAttempt, 'recovery'>): SolveAttempt {
  return { ...normalizeAttempt(attempt as SolveAttempt), recovery: recoveryFor(attempt) };
}

/** Keep the first-solve milestone aligned with remaining independent evidence. */
export function recomputeMilestone(owner: string | null, store: KeyValueStore = browserStore): void {
  const remaining = remainingIndependentSuccess(readAttempts(owner, store, { includeAll: true }));
  const current = findFirstSolve(owner, store);
  if (remaining) {
    if (!current) recordFirstSolve(owner, 'journal', store);
    return;
  }
  if (current?.activity.kind === 'solve' && current.activity.source === 'journal') {
    withdrawFirstSolve(owner, store);
  }
}

export function readStoredAttempts(owner: string | null, store: KeyValueStore = browserStore): StoredAttempt[] {
  return readStore(owner, store).attempts;
}

export function readAttempts(
  owner: string | null,
  store: KeyValueStore = browserStore,
  { includeAll = false, limit = 8 }: { includeAll?: boolean; limit?: number } = {}
): SolveAttempt[] {
  const attempts = liveAttempts(readStore(owner, store));
  return includeAll ? attempts : attempts.slice(0, limit);
}

export function readSkillEvidence(owner: string | null, store: KeyValueStore = browserStore): SkillEvidence[] {
  return readStore(owner, store).evidence.filter(entry => entry.evidence.confirmed).map(entry => entry.evidence);
}

export function readStoredEvidence(owner: string | null, store: KeyValueStore = browserStore): StoredEvidence[] {
  return readStore(owner, store).evidence;
}

export function isConsistencyOptedIn(owner: string | null, store: KeyValueStore = browserStore): boolean {
  return readStore(owner, store).consistencyOptIn;
}

export function setConsistencyOptIn(
  owner: string | null,
  optedIn: boolean,
  store: KeyValueStore = browserStore
): boolean {
  const data = readStore(owner, store);
  return writeStore(owner, { ...data, consistencyOptIn: optedIn }, store);
}

export function recordAttempt(
  owner: string | null,
  details: RecordAttemptDetails,
  { now = new Date(), zone = observeTimeZone() }: RecordOptions = {},
  store: KeyValueStore = browserStore
): { attempt: SolveAttempt; isStored: boolean; isNew: boolean } {
  const data = readStore(owner, store);
  const id = details.id ?? createActivityId();
  const existing = data.attempts.find(entry => entry.attempt.id === id);
  if (existing) return { attempt: existing.attempt, isStored: true, isNew: false };

  const occurredAt = details.occurredAt ?? now.toISOString();
  const occurred = new Date(occurredAt);
  const attempt = withRecovery({
    version: 1,
    id,
    mode: details.mode,
    outcome: details.outcome,
    symptom: details.symptom ?? null,
    recoveryStatus: details.outcome === 'solved' ? null : 'open',
    deleted: false,
    occurredAt: occurred.toISOString(),
    timeZone: zone.timeZone,
    isTimeZoneFallback: zone.isFallback,
    localDate: localDateString(occurred, zone.timeZone),
    memoSeconds: optionalSeconds(details.memoSeconds, null),
    executionSeconds: optionalSeconds(details.executionSeconds, null),
    comment: optionalComment(details.comment, null)
  });
  const guestKey = owner ? undefined : data.guestKey ?? createGuestKey();
  const entry: StoredAttempt = owner ? { attempt, sync: 'pending' } : { attempt, sync: 'local', guestKey };
  const isStored = writeStore(owner, { ...data, guestKey, attempts: [...data.attempts, entry] }, store);
  if (isStored) recomputeMilestone(owner, store);
  return { attempt, isStored, isNew: true };
}

export function editAttempt(
  owner: string | null,
  id: string,
  patch: Partial<Pick<SolveAttempt, 'mode' | 'outcome' | 'symptom' | 'recoveryStatus' | 'memoSeconds' | 'executionSeconds' | 'comment'>>,
  store: KeyValueStore = browserStore
): SolveAttempt | null {
  const data = readStore(owner, store);
  const index = data.attempts.findIndex(entry => entry.attempt.id === id && !entry.attempt.deleted);
  if (index < 0) return null;
  const current = data.attempts[index];
  const next = withRecovery({
    ...current.attempt,
    ...patch,
    symptom: patch.symptom === undefined ? current.attempt.symptom : patch.symptom,
    version: current.attempt.version + 1,
    recoveryStatus: patch.outcome === 'solved' ? null : (patch.recoveryStatus ?? current.attempt.recoveryStatus ?? 'open'),
    memoSeconds: optionalSeconds(patch.memoSeconds, current.attempt.memoSeconds ?? null),
    executionSeconds: optionalSeconds(patch.executionSeconds, current.attempt.executionSeconds ?? null),
    comment: optionalComment(patch.comment, current.attempt.comment ?? null)
  });
  data.attempts[index] = { ...current, attempt: next, sync: owner ? 'pending' : 'local' };
  if (!writeStore(owner, data, store)) return null;
  recomputeMilestone(owner, store);
  return next;
}

export function setRecoveryStatus(
  owner: string | null,
  id: string,
  status: RecoveryStatus,
  store: KeyValueStore = browserStore
): SolveAttempt | null {
  return editAttempt(owner, id, { recoveryStatus: status }, store);
}

export function deleteAttempt(
  owner: string | null,
  id: string,
  store: KeyValueStore = browserStore
): SolveAttempt | null {
  const data = readStore(owner, store);
  const index = data.attempts.findIndex(entry => entry.attempt.id === id);
  if (index < 0) return null;
  const current = data.attempts[index];
  if (current.attempt.deleted) return current.attempt;
  const next = { ...current.attempt, deleted: true, version: current.attempt.version + 1, recovery: null };
  data.attempts[index] = { ...current, attempt: next, sync: owner ? 'pending' : 'local' };
  if (!writeStore(owner, data, store)) return null;
  recomputeMilestone(owner, store);
  return next;
}

export function recordSkillEvidence(
  owner: string | null,
  details: { kind: SkillKind; confirmed: boolean; scramble?: string },
  { now = new Date(), zone = observeTimeZone() }: RecordOptions = {},
  store: KeyValueStore = browserStore
): { evidence: SkillEvidence; isStored: boolean; isNew: boolean } {
  const data = readStore(owner, store);
  const existing = data.evidence.find(entry => entry.evidence.kind === details.kind);
  if (existing) return { evidence: existing.evidence, isStored: true, isNew: false };
  const evidence: SkillEvidence = {
    id: details.kind,
    kind: details.kind,
    confirmed: details.confirmed,
    scramble: details.scramble,
    occurredAt: now.toISOString(),
    timeZone: zone.timeZone,
    isTimeZoneFallback: zone.isFallback,
    localDate: localDateString(now, zone.timeZone)
  };
  const guestKey = owner ? undefined : data.guestKey ?? createGuestKey();
  const entry: StoredEvidence = owner ? { evidence, sync: 'pending' } : { evidence, sync: 'local', guestKey };
  const isStored = writeStore(owner, { ...data, guestKey, evidence: [...data.evidence, entry] }, store);
  return { evidence, isStored, isNew: true };
}

/** Give a guest journal to one account. A second account receives nothing. */
export function claimGuestJournal(uid: string, store: KeyValueStore = browserStore): number {
  const guest = readStore(null, store);
  const claimedAttempts = guest.attempts.filter(entry => !entry.importedBy);
  const claimedEvidence = guest.evidence.filter(entry => !entry.importedBy);
  if (claimedAttempts.length === 0 && claimedEvidence.length === 0) return 0;

  const account = readStore(uid, store);
  const knownAttempts = new Set(account.attempts.map(entry => entry.attempt.id));
  const knownEvidence = new Set(account.evidence.map(entry => entry.evidence.kind));
  const addedAttempts = claimedAttempts
    .filter(entry => !knownAttempts.has(entry.attempt.id))
    .map(({ attempt, guestKey }): StoredAttempt => ({ attempt, guestKey, sync: 'pending' }));
  const addedEvidence = claimedEvidence
    .filter(entry => !knownEvidence.has(entry.evidence.kind))
    .map(({ evidence, guestKey }): StoredEvidence => ({ evidence, guestKey, sync: 'pending' }));
  if (!writeStore(uid, {
    ...account,
    attempts: [...account.attempts, ...addedAttempts],
    evidence: [...account.evidence, ...addedEvidence]
  }, store)) return 0;

  writeStore(null, {
    ...guest,
    guestKey: createGuestKey(),
    attempts: guest.attempts.filter(entry => !claimedAttempts.includes(entry)),
    evidence: guest.evidence.filter(entry => !claimedEvidence.includes(entry))
  }, store);
  recomputeMilestone(uid, store);
  return addedAttempts.length + addedEvidence.length;
}

export function applyAttemptSyncResults(
  uid: string,
  sent: SolveAttempt[],
  results: { id: string; status: string; attempt: SolveAttempt | null }[],
  store: KeyValueStore = browserStore
): boolean {
  const data = readStore(uid, store);
  const sentById = new Map(sent.map(attempt => [attempt.id, attempt]));
  const resultById = new Map(results.map(result => [result.id, result]));
  const attempts = data.attempts.flatMap((entry): StoredAttempt[] => {
    const sentAttempt = sentById.get(entry.attempt.id);
    const result = sentAttempt ? resultById.get(entry.attempt.id) : undefined;
    if (!result) return [entry];
    if (result.status === 'rejected') return [];
    if (result.status === 'conflict' && result.attempt) {
      return [{ ...entry, attempt: { ...normalizeAttempt(result.attempt), recovery: recoveryFor(result.attempt) }, sync: 'synced' }];
    }
    if (entry.attempt.version !== sentAttempt?.version) return [entry];
    const stored = normalizeAttempt(result.attempt ?? entry.attempt);
    return [{ ...entry, attempt: { ...stored, recovery: stored.deleted ? null : recoveryFor(stored) }, sync: 'synced' }];
  });
  return writeStore(uid, { ...data, attempts }, store);
}

export function mergeRemoteAttempts(
  uid: string,
  remote: SolveAttempt[],
  tombstones: SolveAttempt[],
  store: KeyValueStore = browserStore
): SolveAttempt[] {
  const data = readStore(uid, store);
  const byId = new Map(data.attempts.map(entry => [entry.attempt.id, entry]));
  [...remote, ...tombstones].forEach(attempt => {
    const local = byId.get(attempt.id);
    if (!local || local.sync === 'synced') {
      byId.set(attempt.id, {
        attempt: { ...normalizeAttempt(attempt), recovery: attempt.deleted ? null : recoveryFor(attempt) },
        sync: 'synced'
      });
    }
  });
  writeStore(uid, { ...data, attempts: [...byId.values()] }, store);
  recomputeMilestone(uid, store);
  return readAttempts(uid, store, { includeAll: true });
}

export function mergeRemoteEvidence(
  uid: string,
  remote: SkillEvidence[],
  store: KeyValueStore = browserStore
): SkillEvidence[] {
  const data = readStore(uid, store);
  const byKind = new Map(data.evidence.map(entry => [entry.evidence.kind, entry]));
  remote.forEach(evidence => {
    const local = byKind.get(evidence.kind);
    if (!local || local.sync === 'synced') byKind.set(evidence.kind, { evidence, sync: 'synced' });
  });
  writeStore(uid, { ...data, evidence: [...byKind.values()] }, store);
  return readSkillEvidence(uid, store);
}

export function markAttemptRefused(uid: string, id: string, store: KeyValueStore = browserStore): boolean {
  const data = readStore(uid, store);
  return writeStore(uid, {
    ...data,
    attempts: data.attempts.map(entry => entry.attempt.id === id ? { ...entry, sync: 'refused' } : entry)
  }, store);
}
