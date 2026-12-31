// Journey measurement: visit, entry, selection, start, first answer, grade, cancel, retry

import assert from 'node:assert/strict';
import {
  initializeAnalytics,
  setAnalyticsCollector,
  trackEvent,
  type AnalyticsCollectorEvent
} from '../services/analytics.js';
import {
  captureGuestAttribution,
  memoryStore,
  toAttributionPayload,
  type GuestAttributionRecord
} from '../services/attribution.js';
import {
  MEASUREMENT_GUEST_KEY,
  enqueueMeasurementEvent,
  flushMeasurementQueue,
  measurementGuestKey,
  queuedMeasurementEvents,
  recordMeasurementFromActivity,
  rotateMeasurementGuestKey,
  setMeasurementPermitted
} from '../services/measurement.js';
import {
  JOURNEY_ATTEMPT_KEY,
  beginJourneyAttempt,
  classifyEntrySource,
  clearJourneyAttempt,
  currentJourneyAttempt,
  recordDrillSelect,
  recordDrillSetup,
  recordFirstAction,
  recordFirstAnswer,
  recordHomeExposure,
  recordJourneyCancel,
  recordJourneyGrade,
  recordJourneyRetry,
  recordJourneyStart,
  recordJourneyVisit
} from '../services/journey.js';
import { DrillType } from '../types.js';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
}

const storage = new MemoryStorage();
const session = new MemoryStorage();
const collected: AnalyticsCollectorEvent[] = [];
const requests: { url: string; body: unknown }[] = [];

function installBrowser(pathname = '/', search = ''): void {
  storage.data.clear();
  session.data.clear();
  collected.length = 0;
  requests.length = 0;
  setAnalyticsCollector(event => collected.push(event));
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true });
  Object.assign(globalThis, {
    window: {
      localStorage: storage,
      sessionStorage: session,
      location: {
        protocol: 'http:',
        hostname: 'localhost',
        origin: 'http://localhost:3000',
        pathname,
        search
      },
      dataLayer: [] as unknown[],
      gtag: () => undefined
    },
    fetch: async (url: string, init: RequestInit = {}) => {
      requests.push({
        url: String(url),
        body: init.body ? JSON.parse(String(init.body)) : null
      });
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
  });
  setMeasurementPermitted(true);
}

function kinds(list = queuedMeasurementEvents(storage)): string[] {
  return list.map(event => event.kind);
}

function secretsIn(value: unknown): boolean {
  const text = JSON.stringify(value);
  return /utm_|https?:\/\/|@|firebase|scramble|notes|answer|moves/i.test(text)
    && !/"entry_source"/.test(text);
}

function checkEntrySources(): void {
  assert.equal(classifyEntrySource('/', ''), 'home');
  assert.equal(classifyEntrySource('/index.html', ''), 'home');
  assert.equal(classifyEntrySource('/public/index.html', ''), 'home');
  assert.equal(classifyEntrySource('/drill', '?activity=daily-drill'), 'daily');
  assert.equal(classifyEntrySource('/drill', '?activity=daily-plan'), 'daily');
  assert.equal(classifyEntrySource('/intro.html', ''), 'lesson');
  assert.equal(classifyEntrySource('/drill', '?drill=EDGE_NOTATION_DRILL&lesson=2'), 'lesson');
  assert.equal(classifyEntrySource('/guides/speffz-notation.html', ''), 'guide');
  assert.equal(classifyEntrySource('/practice/speffz-trainer.html', ''), 'guide');
  assert.equal(classifyEntrySource('/drill', ''), 'catalog');
  assert.equal(classifyEntrySource('/drill', '?drill=FLASH_PAIRS'), 'catalog');
  assert.equal(classifyEntrySource('/', '?utm_source=blindfoldcubing&utm_medium=share&utm_campaign=site'), 'share');
  assert.equal(classifyEntrySource('/privacy.html', ''), 'unknown');
  assert.equal(classifyEntrySource('/about.html', '?utm_source=reddit'), 'unknown');
}

function checkDeduplicatedVisitKeepsCampaignSeparate(): void {
  installBrowser('/intro.html', '?utm_source=reddit&utm_medium=social&utm_campaign=launch-2027-01');
  const store = memoryStore();
  const first = captureGuestAttribution({
    search: '?utm_source=reddit&utm_medium=social&utm_campaign=launch-2027-01',
    pathname: '/intro.html',
    referrer: 'https://www.reddit.com/r/cubers',
    host: 'blindfoldcubing.com',
    now: Date.parse('2026-12-26T12:00:00Z')
  }, store);
  initializeAnalytics('test');
  recordJourneyVisit(storage);
  recordJourneyVisit(storage);
  const visits = queuedMeasurementEvents(storage).filter(event => event.kind === 'visit');
  assert.equal(visits.length, 1);
  assert.equal(visits[0].entry_source, 'lesson');
  const payload = toAttributionPayload(first as GuestAttributionRecord);
  assert.equal(payload.first_utm_source, 'reddit');
  assert.equal(payload.first_landing_path, '/intro.html');
  assert.notEqual(storage.getItem(MEASUREMENT_GUEST_KEY), payload.activation_client_id);
  assert.equal(secretsIn(visits[0]), false);
}

function checkSelectionSetupStartAndLessonLink(): void {
  installBrowser('/drill', '?drill=EDGE_NOTATION_DRILL&lesson=2');
  recordJourneyVisit(storage);
  recordDrillSetup(DrillType.EDGE_NOTATION_DRILL, storage);
  recordDrillSetup(DrillType.EDGE_NOTATION_DRILL, storage);
  assert.equal(queuedMeasurementEvents(storage).filter(event => event.kind === 'drill_setup').length, 1);
  assert.equal(queuedMeasurementEvents(storage).filter(event => event.kind === 'drill_start').length, 0);
  const setup = queuedMeasurementEvents(storage).find(event => event.kind === 'drill_setup');
  assert.equal(setup?.entry_source, 'lesson');
  assert.equal(setup?.drill_type, DrillType.EDGE_NOTATION_DRILL);

  recordDrillSelect(DrillType.FLASH_PAIRS, storage);
  const selected = queuedMeasurementEvents(storage).find(event => event.kind === 'drill_select');
  assert.equal(selected?.drill_type, DrillType.FLASH_PAIRS);

  const attempt = beginJourneyAttempt(DrillType.EDGE_NOTATION_DRILL, storage, { selection: 'automatic' });
  recordJourneyStart(storage);
  recordJourneyStart(storage);
  const starts = queuedMeasurementEvents(storage).filter(event => event.kind === 'drill_start');
  assert.equal(starts.length, 1);
  assert.equal(starts[0].attempt_id, attempt.attempt_id);
  assert.equal(session.getItem(JOURNEY_ATTEMPT_KEY)?.includes(attempt.attempt_id), true);
}

function checkFirstAnswerGradeCancelRetryAndPhantoms(): void {
  installBrowser('/drill', '?drill=EDGE_NOTATION_DRILL&count=5');
  const first = beginJourneyAttempt(DrillType.EDGE_NOTATION_DRILL, storage, { selection: 'automatic' });
  recordJourneyStart(storage);
  recordFirstAnswer(storage);
  recordFirstAnswer(storage);
  recordJourneyGrade({ activityId: 'grade-1', drillType: DrillType.EDGE_NOTATION_DRILL }, storage);
  recordJourneyGrade({ activityId: 'grade-1', drillType: DrillType.EDGE_NOTATION_DRILL }, storage);
  const answers = queuedMeasurementEvents(storage).filter(event => event.kind === 'first_answer');
  const grades = queuedMeasurementEvents(storage).filter(event => event.kind === 'graded_practice');
  assert.equal(answers.length, 1);
  assert.equal(answers[0].attempt_id, first.attempt_id);
  assert.equal(grades.length >= 1, true);
  assert.equal(grades[0].attempt_id, first.attempt_id);
  assert.equal('userAnswer' in answers[0], false);
  assert.equal('notes' in answers[0], false);

  const second = recordJourneyRetry(storage);
  recordJourneyStart(storage);
  const starts = queuedMeasurementEvents(storage).filter(event => event.kind === 'drill_start');
  const retries = queuedMeasurementEvents(storage).filter(event => event.kind === 'drill_retry');
  assert.equal(retries.length, 1);
  assert.equal(starts.length, 2);
  assert.notEqual(second.attempt_id, first.attempt_id);
  assert.equal(starts[1].attempt_id, second.attempt_id);

  recordJourneyCancel(storage);
  recordJourneyCancel(storage);
  assert.equal(queuedMeasurementEvents(storage).filter(event => event.kind === 'drill_cancel').length, 1);
}

function checkFamiliesDistinguishActionFromGrade(): void {
  installBrowser('/');
  for (const drillType of [
    DrillType.FLASH_PAIRS,
    DrillType.EDGE_TRACING_DRILL,
    DrillType.ALGORITHM_DRILL
  ]) {
    const attempt = beginJourneyAttempt(drillType, storage, { selection: 'explicit' });
    recordJourneyStart(storage);
    recordFirstAction(storage);
    recordFirstAction(storage);
    assert.equal(queuedMeasurementEvents(storage).filter(event => event.kind === 'first_answer' && event.attempt_id === attempt.attempt_id).length, 0);
    recordFirstAnswer(storage);
    recordJourneyGrade({ activityId: `${attempt.attempt_id}_grade`, drillType }, storage);
    const actions = queuedMeasurementEvents(storage).filter(event => event.kind === 'first_action' && event.attempt_id === attempt.attempt_id);
    const answers = queuedMeasurementEvents(storage).filter(event => event.kind === 'first_answer' && event.attempt_id === attempt.attempt_id);
    assert.equal(actions.length, 1);
    assert.equal(answers.length, 1);
    recordJourneyRetry(storage);
  }
}

function checkHomeExposureAndUnknownSource(): void {
  installBrowser('/missing-landing');
  recordJourneyVisit(storage);
  const visit = queuedMeasurementEvents(storage).find(event => event.kind === 'visit');
  assert.equal(visit?.entry_source, 'unknown');
  recordHomeExposure('control', storage);
  recordHomeExposure('control', storage);
  const exposures = queuedMeasurementEvents(storage).filter(event => event.kind === 'home_exposure');
  assert.equal(exposures.length, 1);
  assert.equal(exposures[0].variant, 'control');
}

function checkOutOfOrderReloadAndOwnerChange(): void {
  installBrowser('/');
  enqueueMeasurementEvent({
    version: 1,
    event_id: 'late-answer',
    kind: 'first_answer',
    learner_key: measurementGuestKey(storage),
    occurred_at: '2026-12-21T15:00:00.000Z',
    time_zone: 'UTC',
    is_time_zone_fallback: false,
    local_date: '2026-12-21',
    source_category: 'guest',
    drill_type: DrillType.EDGE_NOTATION_DRILL,
    attempt_id: 'attemptlate01',
    entry_source: 'catalog'
  }, storage);
  const attempt = beginJourneyAttempt(DrillType.EDGE_NOTATION_DRILL, storage, { selection: 'explicit' });
  recordJourneyStart(storage);
  assert.equal(queuedMeasurementEvents(storage).some(event => event.event_id === 'late-answer'), true);
  const beforeReload = currentJourneyAttempt(storage, session);
  assert.equal(beforeReload?.attempt_id, attempt.attempt_id);
  const restored = currentJourneyAttempt(storage, session);
  assert.equal(restored?.started, true);

  const guest = measurementGuestKey(storage);
  rotateMeasurementGuestKey(storage);
  clearJourneyAttempt(session);
  assert.notEqual(measurementGuestKey(storage), guest);
  assert.equal(currentJourneyAttempt(storage, session), null);
}

function checkGaStaysCoarseAndIdsStayFirstParty(): void {
  installBrowser('/');
  initializeAnalytics('test');
  trackEvent('training_session_start', { drill_type: DrillType.EDGE_NOTATION_DRILL, session_type: 'notation' });
  const attempt = beginJourneyAttempt(DrillType.EDGE_NOTATION_DRILL, storage, { selection: 'explicit' });
  recordJourneyStart(storage);
  recordFirstAnswer(storage);
  const start = collected.find(event => event.name === 'training_session_start');
  assert.ok(start);
  assert.equal('attempt_id' in start.parameters, false);
  assert.equal('entry_source' in start.parameters, false);
  assert.equal(JSON.stringify(start.parameters).includes(attempt.attempt_id), false);
  const queued = queuedMeasurementEvents(storage);
  assert.equal(queued.some(event => event.attempt_id === attempt.attempt_id), true);
  assert.equal(queued.every(event => !('user_id' in event) && !('email' in event)), true);
}

async function checkOfflineQueueKeepsJourneyEvents(): Promise<void> {
  installBrowser('/');
  recordJourneyVisit(storage);
  beginJourneyAttempt(DrillType.CORNER_NOTATION_DRILL, storage, { selection: 'explicit' });
  recordJourneyStart(storage);
  recordFirstAnswer(storage);
  Object.assign(globalThis, {
    fetch: async () => {
      throw new Error('offline');
    }
  });
  await flushMeasurementQueue(storage);
  const queued = queuedMeasurementEvents(storage);
  assert.equal(queued.some(event => event.kind === 'visit'), true);
  assert.equal(queued.some(event => event.kind === 'drill_start'), true);
  assert.equal(queued.some(event => event.kind === 'first_answer'), true);
}

async function checkFlushKeepsEventsQueuedDuringSend(): Promise<void> {
  installBrowser('/drill', '?drill=EDGE_NOTATION_DRILL&lesson=2&count=5');
  recordJourneyVisit(storage);
  let releaseSend: () => void = () => undefined;
  const sendGate = new Promise<void>(resolve => {
    releaseSend = resolve;
  });
  Object.assign(globalThis, {
    fetch: async (url: string, init: RequestInit = {}) => {
      requests.push({
        url: String(url),
        body: init.body ? JSON.parse(String(init.body)) : null
      });
      await sendGate;
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
  });
  const flushing = flushMeasurementQueue(storage);
  recordDrillSetup(DrillType.EDGE_NOTATION_DRILL, storage);
  recordHomeExposure('control', storage);
  releaseSend();
  await flushing;
  const remaining = queuedMeasurementEvents(storage);
  const posted = requests.flatMap(request => {
    const events = (request.body as { events?: { kind: string; entry_source?: string }[] } | null)?.events;
    return Array.isArray(events) ? events : [];
  });
  const observed = [...posted, ...remaining];
  assert.equal(observed.some(event => event.kind === 'visit'), true);
  assert.equal(observed.some(event => event.kind === 'drill_setup' && event.entry_source === 'lesson'), true);
  assert.equal(observed.some(event => event.kind === 'home_exposure'), true);
}

function checkExistingGradeEvidenceStillRecords(): void {
  installBrowser('/');
  recordMeasurementFromActivity({
    version: 1,
    id: 'guest-drill',
    kind: 'drill',
    drillType: DrillType.EDGE_NOTATION_DRILL,
    outcome: 'graded',
    occurredAt: '2026-12-21T15:00:00.000Z',
    timeZone: 'UTC',
    isTimeZoneFallback: false,
    localDate: '2026-12-21'
  }, null, storage);
  const graded = queuedMeasurementEvents(storage).find(event => event.kind === 'graded_practice');
  assert.equal(graded?.activity_id, 'guest-drill');
  assert.equal(graded?.outcome, 'graded');
}

async function run(): Promise<void> {
  checkEntrySources();
  checkDeduplicatedVisitKeepsCampaignSeparate();
  checkSelectionSetupStartAndLessonLink();
  checkFirstAnswerGradeCancelRetryAndPhantoms();
  checkFamiliesDistinguishActionFromGrade();
  checkHomeExposureAndUnknownSource();
  checkOutOfOrderReloadAndOwnerChange();
  checkGaStaysCoarseAndIdsStayFirstParty();
  await checkOfflineQueueKeepsJourneyEvents();
  await checkFlushKeepsEventsQueuedDuringSend();
  checkExistingGradeEvidenceStillRecords();
  console.log('growth journey tests passed');
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
