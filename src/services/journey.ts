/**
 * First-party learner journey facts. Correlation IDs stay in measurement storage.
 * GA4 keeps the existing coarse event names.
 */

import { DrillType } from '../types.js';
import { localDateString, observeTimeZone } from '../utils/local-date.js';
import {
  classifyEntryFromWindow,
  classifyEntrySource,
  ENTRY_SOURCES,
  type EntrySource
} from './entry-source.js';
import {
  enqueueMeasurementEvent,
  isMeasurementPermitted,
  measurementGuestKey,
  setJourneyAttemptContext,
  type KeyValueStore,
  type MeasurementEvent,
  type MeasurementKind
} from './measurement.js';
import { firstHomeExposure, readHomePreview, rememberFirstHomeExposure, type HomeVariant } from './home-variant.js';
import { ACTIVE_ACCOUNT_KEY } from './learning-path.js';
import { isInternalTraffic } from './telemetry-policy.js';

export { classifyEntrySource, ENTRY_SOURCES, type EntrySource };
export const JOURNEY_ATTEMPT_KEY = 'bld_journey_attempt_v1';
export const JOURNEY_ENTRY_KEY = 'bld_journey_entry_v1';

export interface JourneyAttempt {
  attempt_id: string;
  drill_type: DrillType;
  entry_source: EntrySource;
  selection: 'explicit' | 'automatic';
  started: boolean;
  first_action: boolean;
  first_answer: boolean;
  graded: boolean;
  cancelled: boolean;
}

function browserLocal(): KeyValueStore {
  return {
    getItem: key => {
      try { return localStorage.getItem(key); } catch { return null; }
    },
    setItem: (key, value) => {
      try { localStorage.setItem(key, value); } catch { /* practice continues */ }
    },
    removeItem: key => {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    }
  };
}

function browserSession(): KeyValueStore {
  return {
    getItem: key => {
      try { return sessionStorage.getItem(key); } catch { return null; }
    },
    setItem: (key, value) => {
      try { sessionStorage.setItem(key, value); } catch { /* practice continues */ }
    },
    removeItem: key => {
      try { sessionStorage.removeItem(key); } catch { /* ignore */ }
    }
  };
}

function randomAttemptId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return `att${[...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

function pageContext(): { pathname: string; search: string } {
  if (typeof window === 'undefined') return { pathname: '/', search: '' };
  return { pathname: window.location.pathname, search: window.location.search };
}

function readStoredEntry(store: KeyValueStore): EntrySource | null {
  try {
    const raw = store.getItem(JOURNEY_ENTRY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { local_date?: string; entry_source?: string };
    const zone = observeTimeZone();
    const today = localDateString(new Date(), zone.timeZone);
    if (parsed.local_date !== today) return null;
    return ENTRY_SOURCES.includes(parsed.entry_source as EntrySource) ? parsed.entry_source as EntrySource : null;
  } catch {
    return null;
  }
}

export function currentEntrySource(store: KeyValueStore = browserLocal()): EntrySource {
  const stored = readStoredEntry(store);
  if (stored) return stored;
  const page = pageContext();
  if (typeof window === 'undefined') return classifyEntrySource(page.pathname, page.search);
  return classifyEntryFromWindow();
}

function persistEntry(source: EntrySource, store: KeyValueStore): void {
  const zone = observeTimeZone();
  const localDate = localDateString(new Date(), zone.timeZone);
  try {
    store.setItem(JOURNEY_ENTRY_KEY, JSON.stringify({ local_date: localDate, entry_source: source }));
  } catch {
    // A full store must not block practice
  }
}

function baseEvent(
  kind: MeasurementKind,
  eventId: string,
  store: KeyValueStore,
  extra: Partial<MeasurementEvent> = {}
): MeasurementEvent {
  const zone = observeTimeZone();
  const now = new Date();
  return {
    version: 1,
    event_id: eventId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 128),
    kind,
    learner_key: measurementGuestKey(store),
    occurred_at: now.toISOString(),
    time_zone: zone.timeZone,
    is_time_zone_fallback: zone.isFallback,
    local_date: localDateString(now, zone.timeZone),
    source_category: 'guest',
    ...extra
  };
}

export function recordJourneyVisit(store: KeyValueStore = browserLocal()): void {
  const page = pageContext();
  const source = readStoredEntry(store) ?? classifyEntrySource(page.pathname, page.search);
  persistEntry(source, store);
  const guest = measurementGuestKey(store);
  const zone = observeTimeZone();
  const localDate = localDateString(new Date(), zone.timeZone);
  enqueueMeasurementEvent(baseEvent('visit', `visit_${localDate}_${guest.slice(0, 8)}`, store, {
    entry_source: source
  }), store);
}

function exposureOwnerId(owner: string | null, store: KeyValueStore): string {
  if (owner) return owner.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
  try {
    const active = store.getItem(ACTIVE_ACCOUNT_KEY);
    if (active) return active.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
  } catch {
    // Guest remains the fallback owner when storage is unavailable
  }
  return 'guest';
}

export function recordHomeExposure(
  variant: HomeVariant,
  store: KeyValueStore | undefined = browserLocal(),
  owner: string | null = null
): void {
  const target = store ?? browserLocal();
  if (!isMeasurementPermitted() || isInternalTraffic()) return;
  if (typeof window !== 'undefined' && readHomePreview(window.location.search)) return;
  const locked = rememberFirstHomeExposure(variant, owner, target);
  if (firstHomeExposure(owner, target) && locked !== variant) return;
  enqueueMeasurementEvent(baseEvent('home_exposure', `home_exposure_${exposureOwnerId(owner, target)}_${locked}`, target, {
    variant: locked,
    entry_source: currentEntrySource(target)
  }), target);
}

export function recordDrillSelect(drillType: DrillType, store: KeyValueStore = browserLocal()): void {
  enqueueMeasurementEvent(baseEvent('drill_select', `select_${drillType}_${measurementGuestKey(store).slice(0, 8)}`, store, {
    drill_type: drillType,
    entry_source: currentEntrySource(store)
  }), store);
}

export function recordDrillSetup(drillType: DrillType, store: KeyValueStore = browserLocal()): void {
  enqueueMeasurementEvent(baseEvent('drill_setup', `setup_${drillType}_${measurementGuestKey(store).slice(0, 8)}`, store, {
    drill_type: drillType,
    entry_source: currentEntrySource(store)
  }), store);
}

function readAttempt(session: KeyValueStore): JourneyAttempt | null {
  try {
    const raw = session.getItem(JOURNEY_ATTEMPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as JourneyAttempt;
    if (!parsed?.attempt_id || !parsed.drill_type) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeAttempt(attempt: JourneyAttempt | null, session: KeyValueStore): void {
  try {
    if (!attempt) session.removeItem?.(JOURNEY_ATTEMPT_KEY);
    else session.setItem(JOURNEY_ATTEMPT_KEY, JSON.stringify(attempt));
  } catch {
    // Keep the in-memory measurement path
  }
  setJourneyAttemptContext(attempt ? { attempt_id: attempt.attempt_id, drill_type: attempt.drill_type } : null);
}

export function currentJourneyAttempt(
  _store: KeyValueStore = browserLocal(),
  session: KeyValueStore = browserSession()
): JourneyAttempt | null {
  const attempt = readAttempt(session);
  if (attempt) setJourneyAttemptContext({ attempt_id: attempt.attempt_id, drill_type: attempt.drill_type });
  return attempt;
}

export function clearJourneyAttempt(session: KeyValueStore = browserSession()): void {
  writeAttempt(null, session);
}

export function beginJourneyAttempt(
  drillType: DrillType,
  store: KeyValueStore = browserLocal(),
  options: { selection?: 'explicit' | 'automatic'; session?: KeyValueStore } = {}
): JourneyAttempt {
  const session = options.session ?? browserSession();
  const existing = readAttempt(session);
  if (existing && existing.drill_type === drillType && !existing.cancelled && !existing.graded) {
    setJourneyAttemptContext({ attempt_id: existing.attempt_id, drill_type: existing.drill_type });
    return existing;
  }
  const attempt: JourneyAttempt = {
    attempt_id: randomAttemptId(),
    drill_type: drillType,
    entry_source: currentEntrySource(store),
    selection: options.selection ?? 'explicit',
    started: false,
    first_action: false,
    first_answer: false,
    graded: false,
    cancelled: false
  };
  writeAttempt(attempt, session);
  return attempt;
}

function emitAttemptEvent(
  kind: MeasurementKind,
  suffix: string,
  store: KeyValueStore,
  session: KeyValueStore,
  mutate: (attempt: JourneyAttempt) => JourneyAttempt | null
): void {
  const attempt = readAttempt(session);
  if (!attempt) return;
  const next = mutate(attempt);
  if (!next) return;
  writeAttempt(next, session);
  enqueueMeasurementEvent(baseEvent(kind, `${next.attempt_id}_${suffix}`, store, {
    drill_type: next.drill_type,
    attempt_id: next.attempt_id,
    entry_source: next.entry_source
  }), store);
}

export function recordJourneyStart(
  store: KeyValueStore = browserLocal(),
  session: KeyValueStore = browserSession()
): void {
  emitAttemptEvent('drill_start', 'start', store, session, attempt => {
    if (attempt.started || attempt.cancelled) return null;
    return { ...attempt, started: true };
  });
}

export function recordFirstAction(
  store: KeyValueStore = browserLocal(),
  session: KeyValueStore = browserSession()
): void {
  emitAttemptEvent('first_action', 'action', store, session, attempt => {
    if (!attempt.started || attempt.first_action || attempt.cancelled) return null;
    return { ...attempt, first_action: true };
  });
}

export function recordFirstAnswer(
  store: KeyValueStore = browserLocal(),
  session: KeyValueStore = browserSession()
): void {
  emitAttemptEvent('first_answer', 'answer', store, session, attempt => {
    if (!attempt.started || attempt.first_answer || attempt.cancelled) return null;
    return { ...attempt, first_answer: true };
  });
}

export function recordJourneyGrade(
  grade: { activityId: string; drillType: DrillType },
  store: KeyValueStore = browserLocal(),
  session: KeyValueStore = browserSession()
): void {
  const attempt = readAttempt(session);
  if (attempt && attempt.drill_type === grade.drillType) {
    writeAttempt({ ...attempt, graded: true }, session);
  }
  enqueueMeasurementEvent(baseEvent('graded_practice', grade.activityId, store, {
    drill_type: grade.drillType,
    outcome: 'graded',
    activity_id: grade.activityId,
    attempt_id: attempt?.drill_type === grade.drillType ? attempt.attempt_id : undefined,
    entry_source: attempt?.entry_source ?? currentEntrySource(store)
  }), store);
}

export function recordJourneyCancel(
  store: KeyValueStore = browserLocal(),
  session: KeyValueStore = browserSession()
): void {
  emitAttemptEvent('drill_cancel', 'cancel', store, session, attempt => {
    if (!attempt.started || attempt.cancelled || attempt.graded) return null;
    return { ...attempt, cancelled: true };
  });
}

export function recordJourneyRetry(
  store: KeyValueStore = browserLocal(),
  session: KeyValueStore = browserSession()
): JourneyAttempt {
  const previous = readAttempt(session);
  if (previous) {
    enqueueMeasurementEvent(baseEvent('drill_retry', `${previous.attempt_id}_retry`, store, {
      drill_type: previous.drill_type,
      attempt_id: previous.attempt_id,
      entry_source: previous.entry_source
    }), store);
  }
  const drillType = previous?.drill_type ?? DrillType.EDGE_NOTATION_DRILL;
  writeAttempt(null, session);
  return beginJourneyAttempt(drillType, store, {
    selection: previous?.selection ?? 'explicit',
    session
  });
}
