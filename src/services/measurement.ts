/**
 * Opt-in first-party measurement. Guest identity is a browser-scoped random key.
 * Existing attribution and GA4 activation stay on their own records.
 */

import type { PracticeActivity } from '../types.js';
import { localDateString, observeTimeZone } from '../utils/local-date.js';
import { classifyEntryFromWindow, type EntrySource as ClassifiedEntrySource } from './entry-source.js';
import { canFlushFirstPartyTelemetry, canReachFirstPartyApi } from './telemetry-policy.js';

export const MEASUREMENT_GUEST_KEY = 'bld_measurement_guest_id';
export const MEASUREMENT_QUEUE_KEY = 'bld_measurement_queue_v1';
export const MEASUREMENT_OPT_OUT_KEY = 'bld_measurement_opt_out';
export const MEASUREMENT_ENTRY_KEY = 'bld_journey_entry_v1';

function measurementApiBase(): string {
  if (typeof window === 'undefined') return 'http://localhost:8000/api/v1';
  return (window as { API_BASE_URL?: string }).API_BASE_URL
    || (window.location.protocol === 'https:' ? 'https://blindfoldcubing.com/api/v1' : 'http://localhost:8000/api/v1');
}

function firstPartyContext(): { protocol: string; hostname: string; apiBaseUrl: string } | null {
  if (typeof window === 'undefined') return null;
  return {
    protocol: window.location.protocol,
    hostname: window.location.hostname,
    apiBaseUrl: measurementApiBase()
  };
}

function canSendFirstParty(): boolean {
  const context = firstPartyContext();
  return context !== null && canFlushFirstPartyTelemetry(context);
}

function canReachFirstParty(): boolean {
  const context = firstPartyContext();
  return context !== null && canReachFirstPartyApi(context);
}

export type MeasurementKind =
  | 'visit'
  | 'graded_practice'
  | 'correction'
  | 'lesson'
  | 'solve'
  | 'opt_out'
  | 'plan_exposure'
  | 'plan_started'
  | 'plan_finished'
  | 'journal'
  | 'first_attempt'
  | 'recovery'
  | 'corrected_success'
  | 'drill_select'
  | 'drill_setup'
  | 'drill_start'
  | 'first_action'
  | 'first_answer'
  | 'drill_cancel'
  | 'drill_retry'
  | 'home_exposure';

export type EntrySource = ClassifiedEntrySource;

export interface MeasurementEvent {
  version: 1;
  event_id: string;
  kind: MeasurementKind;
  learner_key: string;
  occurred_at: string;
  time_zone: string;
  is_time_zone_fallback: boolean;
  local_date: string;
  source_category: 'guest' | 'account';
  activity_id?: string;
  drill_type?: string;
  lesson?: number;
  plan_id?: string;
  outcome?: 'graded' | 'saved' | 'discarded';
  entry_source?: EntrySource;
  attempt_id?: string;
  variant?: string;
}

export interface JourneyAttemptContext {
  attempt_id: string;
  drill_type: string;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function browserStore(): KeyValueStore {
  return {
    getItem: key => {
      try { return localStorage.getItem(key); } catch { return null; }
    },
    setItem: (key, value) => {
      try { localStorage.setItem(key, value); } catch { /* practice continues without measurement storage */ }
    },
    removeItem: key => {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    }
  };
}

let measurementEnabled = true;
let journeyAttemptContext: JourneyAttemptContext | null = null;

export function setJourneyAttemptContext(context: JourneyAttemptContext | null): void {
  journeyAttemptContext = context;
}

export function isMeasurementPermitted(): boolean {
  try {
    if (localStorage.getItem(MEASUREMENT_OPT_OUT_KEY) === '1') return false;
  } catch {
    // Storage blocked: treat as not permitted so practice still works
    return false;
  }
  return measurementEnabled;
}

export function setMeasurementPermitted(enabled: boolean): void {
  measurementEnabled = enabled;
  try {
    if (enabled) localStorage.removeItem(MEASUREMENT_OPT_OUT_KEY);
    else localStorage.setItem(MEASUREMENT_OPT_OUT_KEY, '1');
  } catch {
    // Ignore a blocked store
  }
  if (enabled) recordVisit();
}

function randomKey(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function measurementGuestKey(store: KeyValueStore = browserStore()): string {
  const existing = store.getItem(MEASUREMENT_GUEST_KEY);
  if (existing) return existing;
  const key = randomKey();
  try { store.setItem(MEASUREMENT_GUEST_KEY, key); } catch { /* keep an in-memory key for this call */ }
  return key;
}

export function rotateMeasurementGuestKey(store: KeyValueStore = browserStore()): string {
  const key = randomKey();
  try { store.setItem(MEASUREMENT_GUEST_KEY, key); } catch { /* a full store must not block sign-out */ }
  journeyAttemptContext = null;
  try { sessionStorage.removeItem('bld_journey_attempt_v1'); } catch { /* ignore */ }
  return key;
}

function readQueue(store: KeyValueStore): MeasurementEvent[] {
  try {
    const raw = store.getItem(MEASUREMENT_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) as MeasurementEvent[] : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(store: KeyValueStore, events: MeasurementEvent[]): void {
  try {
    store.setItem(MEASUREMENT_QUEUE_KEY, JSON.stringify(events));
  } catch {
    // A full store must not block practice
  }
}

export function queuedMeasurementEvents(store: KeyValueStore = browserStore()): MeasurementEvent[] {
  return readQueue(store);
}

export function enqueueMeasurementEvent(event: MeasurementEvent, store: KeyValueStore = browserStore()): boolean {
  if (!isMeasurementPermitted()) return false;
  const queue = readQueue(store);
  if (queue.some(existing => existing.event_id === event.event_id || (
    event.activity_id && existing.activity_id === event.activity_id && existing.kind === event.kind
  ) || (
    event.attempt_id && existing.attempt_id === event.attempt_id && existing.kind === event.kind
  ))) return false;
  const safeEvent = { ...event } as MeasurementEvent & Record<string, unknown>;
  delete safeEvent.notes;
  delete safeEvent.tags;
  delete safeEvent.note;
  delete safeEvent.comment;
  delete safeEvent.memoSeconds;
  delete safeEvent.executionSeconds;
  delete safeEvent.memo_seconds;
  delete safeEvent.execution_seconds;
  delete safeEvent.answer;
  delete safeEvent.answers;
  delete safeEvent.moves;
  delete safeEvent.href;
  delete safeEvent.url;
  delete safeEvent.email;
  delete safeEvent.user_id;
  writeQueue(store, [...queue, safeEvent]);
  return true;
}

function kindFor(activity: PracticeActivity): MeasurementKind {
  switch (activity.kind) {
    case 'drill': return 'graded_practice';
    case 'correction': return 'correction';
    case 'lesson': return 'lesson';
    case 'solve': return 'solve';
    default: {
      const unexpected: never = activity;
      throw new Error(`Unknown activity: ${String(unexpected)}`);
    }
  }
}

export function recordMeasurementFromActivity(
  activity: PracticeActivity,
  owner: string | null,
  store: KeyValueStore = browserStore()
): void {
  const guest = measurementGuestKey(store);
  const event: MeasurementEvent = {
    version: 1,
    event_id: activity.id,
    kind: kindFor(activity),
    learner_key: guest,
    occurred_at: activity.occurredAt,
    time_zone: activity.timeZone,
    is_time_zone_fallback: activity.isTimeZoneFallback,
    local_date: activity.localDate,
    source_category: owner ? 'account' : 'guest',
    activity_id: activity.id,
    ...('drillType' in activity ? { drill_type: activity.drillType } : {}),
    ...('outcome' in activity ? { outcome: activity.outcome } : {}),
    ...('lesson' in activity ? { lesson: activity.lesson } : {}),
    ...(
      activity.kind === 'drill'
      && journeyAttemptContext
      && 'drillType' in activity
      && journeyAttemptContext.drill_type === activity.drillType
        ? { attempt_id: journeyAttemptContext.attempt_id }
        : {}
    )
  };
  enqueueMeasurementEvent(event, store);
}

export function recordAttemptMeasurement(
  attempt: {
    id: string;
    mode: string;
    outcome: string;
    occurredAt: string;
    timeZone: string;
    isTimeZoneFallback: boolean;
    localDate: string;
  },
  owner: string | null,
  store: KeyValueStore = browserStore(),
  flags: { firstAttempt?: boolean; recovery?: boolean; correctedSuccess?: boolean } = {}
): void {
  const guest = measurementGuestKey(store);
  const base = {
    version: 1 as const,
    learner_key: guest,
    occurred_at: attempt.occurredAt,
    time_zone: attempt.timeZone,
    is_time_zone_fallback: attempt.isTimeZoneFallback,
    local_date: attempt.localDate,
    source_category: owner ? 'account' as const : 'guest' as const,
    activity_id: attempt.id
  };
  if (attempt.mode === 'independent') {
    enqueueMeasurementEvent({ ...base, event_id: `${attempt.id}_journal`, kind: 'journal' }, store);
  }
  if (flags.firstAttempt) {
    enqueueMeasurementEvent({ ...base, event_id: `${attempt.id}_first`, kind: 'first_attempt' }, store);
  }
  if (flags.recovery) {
    enqueueMeasurementEvent({ ...base, event_id: `${attempt.id}_recovery`, kind: 'recovery' }, store);
  }
  if (flags.correctedSuccess) {
    enqueueMeasurementEvent({ ...base, event_id: `${attempt.id}_corrected`, kind: 'corrected_success' }, store);
  }
}

export function recordPlanMeasurement(
  phase: 'shown' | 'started' | 'finished',
  planId: string,
  owner: string | null,
  store: KeyValueStore = browserStore(),
  when: { now?: Date; zone?: { timeZone: string; isFallback: boolean }; localDate?: string } = {}
): void {
  const zone = when.zone ?? observeTimeZone();
  const now = when.now ?? new Date();
  const localDate = when.localDate ?? localDateString(now, zone.timeZone);
  const guest = measurementGuestKey(store);
  const kind = phase === 'shown' ? 'plan_exposure' : phase === 'started' ? 'plan_started' : 'plan_finished';
  enqueueMeasurementEvent({
    version: 1,
    event_id: `${planId}_${phase}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 128),
    kind,
    learner_key: guest,
    occurred_at: now.toISOString(),
    time_zone: zone.timeZone,
    is_time_zone_fallback: zone.isFallback,
    local_date: localDate,
    source_category: owner ? 'account' : 'guest',
    plan_id: planId
  }, store);
}

function storedEntrySource(store: KeyValueStore, localDate: string): EntrySource | null {
  try {
    const raw = store.getItem(MEASUREMENT_ENTRY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { local_date?: string; entry_source?: EntrySource };
    return parsed.local_date === localDate && parsed.entry_source ? parsed.entry_source : null;
  } catch {
    return null;
  }
}

export function recordVisit(store: KeyValueStore = browserStore()): void {
  const zone = observeTimeZone();
  const now = new Date();
  const localDate = localDateString(now, zone.timeZone);
  const guest = measurementGuestKey(store);
  const entry = storedEntrySource(store, localDate) ?? classifyEntryFromWindow();
  try {
    store.setItem(MEASUREMENT_ENTRY_KEY, JSON.stringify({ local_date: localDate, entry_source: entry }));
  } catch {
    // Visit still records when the source cannot be persisted
  }
  enqueueMeasurementEvent({
    version: 1,
    event_id: `visit_${localDate}_${guest.slice(0, 8)}`,
    kind: 'visit',
    learner_key: guest,
    occurred_at: now.toISOString(),
    time_zone: zone.timeZone,
    is_time_zone_fallback: zone.isFallback,
    local_date: localDate,
    source_category: 'guest',
    entry_source: entry
  }, store);
}

let tokenProvider: (() => Promise<string | null>) | null = null;

/** SPA registers this after Firebase loads. Lesson pages stay guest-capable without it. */
export function setMeasurementTokenProvider(provider: (() => Promise<string | null>) | null): void {
  tokenProvider = provider;
}

async function authHeader(): Promise<Record<string, string>> {
  if (!tokenProvider) return {};
  try {
    const token = await tokenProvider();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

let flushChain: Promise<void> = Promise.resolve();

async function sendQueuedMeasurement(store: KeyValueStore): Promise<void> {
  if (!isMeasurementPermitted() || !canSendFirstParty()) return;
  for (let batchNumber = 0; batchNumber < 20; batchNumber++) {
    const queue = readQueue(store);
    if (queue.length === 0) return;
    const batch = queue.slice(0, 50);
    const sentIds = new Set(batch.map(event => event.event_id));
    try {
      const headers = { 'Content-Type': 'application/json', ...(await authHeader()) };
      const response = await fetch(`${measurementApiBase()}/measurement/events`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ version: 1, events: batch })
      });
      if (!response.ok) return;
      writeQueue(store, readQueue(store).filter(event => !sentIds.has(event.event_id)));
    } catch {
      // Offline guests keep the queue
      return;
    }
  }
}

export async function flushMeasurementQueue(store: KeyValueStore = browserStore()): Promise<void> {
  const run = flushChain.then(() => sendQueuedMeasurement(store), () => sendQueuedMeasurement(store));
  flushChain = run.then(() => undefined, () => undefined);
  await run;
}

export async function bindConfirmedGuestImport(
  guestKey: string = measurementGuestKey(),
  activityIds: string[] = []
): Promise<boolean> {
  if (!isMeasurementPermitted() || !canSendFirstParty()) return false;
  try {
    const headers = { 'Content-Type': 'application/json', ...(await authHeader()) };
    const response = await fetch(`${measurementApiBase()}/measurement/guest-bind`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ guest_key: guestKey, activity_ids: activityIds })
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function optOutMeasurement(store: KeyValueStore = browserStore()): Promise<void> {
  const learnerKey = measurementGuestKey(store);
  setMeasurementPermitted(false);
  if (!canReachFirstParty()) return;
  try {
    await fetch(`${measurementApiBase()}/measurement/opt-out`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ learner_key: learnerKey })
    });
  } catch {
    // Local opt-out already stopped the queue
  }
}
