// Opt-in measurement events, guest queue, attribution left intact, and the published cohort fixture

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType } from '../types.js';
import {
  captureGuestAttribution,
  memoryStore,
  toAttributionPayload,
  type GuestAttributionRecord
} from '../services/attribution.js';
import {
  initializeAnalytics,
  isAnalyticsEnabled,
  setAnalyticsEnabled,
  trackTrainingSessionComplete
} from '../services/analytics.js';
import {
  MEASUREMENT_GUEST_KEY,
  bindConfirmedGuestImport,
  enqueueMeasurementEvent,
  flushMeasurementQueue,
  isMeasurementPermitted,
  measurementGuestKey,
  queuedMeasurementEvents,
  recordMeasurementFromActivity,
  rotateMeasurementGuestKey,
  setMeasurementPermitted
} from '../services/measurement.js';
import { recordActivity } from '../storage/practice-activity-local.js';
import { localDateString } from '../utils/local-date.js';

interface Fixture {
  asOf: string;
  learners: { key: string; dates: string[] }[];
  expected: {
    firstWeekReturn: { numerator: number; denominator: number };
    d1: { numerator: number; denominator: number };
    habit: { numerator: number; denominator: number };
  };
}

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
}

const storage = new MemoryStorage();
const session = new MemoryStorage();
const events: { name: string; parameters: Record<string, unknown> }[] = [];
const requests: { url: string; method: string; body: unknown; authorization?: string }[] = [];

Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
Object.assign(globalThis, {
  window: {
    localStorage: storage,
    sessionStorage: session,
    location: { protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:3000' },
    dataLayer: [],
    gtag: (kind: string, name: string, parameters: Record<string, unknown> = {}) => {
      if (kind === 'event') events.push({ name, parameters });
    }
  },
  fetch: async (url: string, init: RequestInit = {}) => {
    requests.push({
      url: String(url),
      method: init.method ?? 'GET',
      body: init.body ? JSON.parse(String(init.body)) : null,
      authorization: (init.headers as Record<string, string> | undefined)?.Authorization
    });
    return new Response(JSON.stringify({ results: [] }), { status: 200 });
  }
});

const fixture = JSON.parse(
  readFileSync(new URL('../../src/tests/fixtures/three-learner-cohort.json', import.meta.url), 'utf8')
) as Fixture;

function reset(): void {
  storage.data.clear();
  session.data.clear();
  events.length = 0;
  requests.length = 0;
  setAnalyticsEnabled(true);
  setMeasurementPermitted(true);
}

function secretsIn(value: unknown): boolean {
  const text = JSON.stringify(value);
  return ['@', 'firebase', 'AB CD', 'scramble', 'email'].some(secret => text.toLowerCase().includes(secret.toLowerCase()) && secret !== '@')
    || /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text);
}

function checkAttributionUnchanged(): void {
  reset();
  const store = memoryStore();
  const first = captureGuestAttribution({
    search: '?utm_source=reddit&utm_medium=social&utm_campaign=launch-2027-01',
    pathname: '/intro.html',
    referrer: 'https://www.reddit.com/r/cubers',
    host: 'blindfoldcubing.com',
    now: Date.parse('2026-12-26T12:00:00Z')
  }, store);
  const payload = toAttributionPayload(first as GuestAttributionRecord);
  measurementGuestKey(storage);
  recordMeasurementFromActivity({
    version: 1,
    id: 'drill-1',
    kind: 'drill',
    drillType: DrillType.FLASH_PAIRS,
    outcome: 'graded',
    occurredAt: '2026-12-21T15:00:00.000Z',
    timeZone: 'UTC',
    isTimeZoneFallback: false,
    localDate: '2026-12-21'
  }, null);
  const again = captureGuestAttribution({
    search: '?utm_source=youtube&utm_campaign=other',
    pathname: '/drill',
    referrer: '',
    host: 'blindfoldcubing.com',
    now: Date.parse('2026-12-26T13:00:00Z')
  }, store);
  assert.equal(again?.utms.utm_source, 'reddit');
  assert.equal(payload.first_utm_campaign, 'launch-2027-01');
  assert.equal(payload.first_landing_path, '/intro.html');
  assert.equal(payload.activation_client_id, first?.activation?.client_id ?? payload.activation_client_id);
  assert.notEqual(storage.getItem(MEASUREMENT_GUEST_KEY), payload.activation_client_id);
}

function checkOptOutAndGuestPath(): void {
  reset();
  initializeAnalytics('test');
  assert.equal(isAnalyticsEnabled(), true);
  assert.equal(isMeasurementPermitted(), true);

  const activity = recordActivity(null, {
    kind: 'drill',
    drillType: DrillType.EDGE_NOTATION_DRILL,
    outcome: 'graded'
  }, { id: 'guest-drill', now: new Date('2026-12-21T15:00:00Z'), zone: { timeZone: 'UTC', isFallback: false } }, storage).activity;
  recordMeasurementFromActivity(activity, null);
  const queued = queuedMeasurementEvents(storage).filter(event => event.kind === 'graded_practice');
  assert.equal(queued.length, 1);
  assert.equal(queued[0].kind, 'graded_practice');
  assert.equal(queued[0].source_category, 'guest');
  assert.equal(queued[0].activity_id, 'guest-drill');
  assert.equal(queued[0].learner_key, measurementGuestKey(storage));
  assert.equal(secretsIn(queued[0]), false);
  assert.equal('email' in queued[0], false);

  setAnalyticsEnabled(false);
  assert.equal(isMeasurementPermitted(), false);
  recordMeasurementFromActivity({ ...activity, id: 'guest-drill-2' }, null);
  assert.equal(queuedMeasurementEvents(storage).filter(event => event.kind === 'graded_practice').length, 1);
  trackTrainingSessionComplete(DrillType.EDGE_NOTATION_DRILL, { activity_id: 'guest-drill-2' });
  assert.equal(events.filter(event => event.name === 'training_session_complete').length, 0);

  setAnalyticsEnabled(true);
  setMeasurementPermitted(false);
  recordMeasurementFromActivity({ ...activity, id: 'guest-drill-3' }, null);
  assert.equal(queuedMeasurementEvents(storage).filter(event => event.kind === 'graded_practice').length, 1);
}

function checkDuplicatesCorrectionsAndZones(): void {
  reset();
  initializeAnalytics('test');
  const base = {
    version: 1 as const,
    occurredAt: '2026-12-22T03:30:00.000Z',
    timeZone: 'America/New_York',
    isTimeZoneFallback: false,
    localDate: localDateString('2026-12-22T03:30:00.000Z', 'America/New_York')
  };
  assert.equal(base.localDate, '2026-12-21');

  recordMeasurementFromActivity({
    ...base, id: 'ny-1', kind: 'drill', drillType: DrillType.FLASH_PAIRS, outcome: 'graded'
  }, null);
  recordMeasurementFromActivity({
    ...base, id: 'ny-1', kind: 'drill', drillType: DrillType.FLASH_PAIRS, outcome: 'graded'
  }, null);
  recordMeasurementFromActivity({
    ...base, id: 'corr-1', kind: 'correction', drillType: DrillType.FLASH_PAIRS,
    occurredAt: '2026-12-24T16:00:00.000Z', localDate: '2026-12-24'
  }, null);
  recordMeasurementFromActivity({
    ...base, id: 'travel-1', kind: 'drill', drillType: DrillType.FLASH_PAIRS, outcome: 'saved',
    occurredAt: '2026-12-24T16:00:00.000Z', timeZone: 'Asia/Tokyo',
    localDate: localDateString('2026-12-24T16:00:00.000Z', 'Asia/Tokyo')
  }, null);

  const queued = queuedMeasurementEvents(storage);
  assert.equal(queued.filter(event => event.activity_id === 'ny-1').length, 1);
  assert.equal(queued.find(event => event.activity_id === 'ny-1')?.local_date, '2026-12-21');
  assert.equal(queued.find(event => event.kind === 'correction')?.kind, 'correction');
  assert.equal(queued.find(event => event.activity_id === 'travel-1')?.local_date, '2026-12-25');
  assert.equal(queued.find(event => event.activity_id === 'ny-1')?.time_zone, 'America/New_York');
}

async function checkGuestFlushBindAndRotation(): Promise<void> {
  reset();
  initializeAnalytics('test');
  const guest = measurementGuestKey(storage);
  recordMeasurementFromActivity({
    version: 1, id: 'g1', kind: 'drill', drillType: DrillType.FLASH_PAIRS, outcome: 'graded',
    occurredAt: '2026-12-21T12:00:00.000Z', timeZone: 'UTC', isTimeZoneFallback: false, localDate: '2026-12-21'
  }, null);
  await flushMeasurementQueue();
  const guestPost = requests.find(request => request.url.includes('/measurement/events'));
  assert.ok(guestPost);
  assert.equal(guestPost?.authorization, undefined);
  const body = guestPost?.body as { events: { learner_key: string; email?: string }[] };
  assert.equal(body.events[0].learner_key, guest);
  assert.equal(secretsIn(body), false);

  await bindConfirmedGuestImport(guest);
  const bind = requests.find(request => request.url.includes('/measurement/guest-bind'));
  assert.ok(bind);
  const rotated = rotateMeasurementGuestKey(storage);
  assert.notEqual(rotated, guest);
  assert.equal(measurementGuestKey(storage), rotated);
}

function checkLegacyGa4StaysCoarse(): void {
  reset();
  initializeAnalytics('test');
  trackTrainingSessionComplete(DrillType.FLASH_PAIRS, {
    pair_count: 8,
    accuracy: 75,
    session_id: 'session-1',
    activity_id: 'session-1'
  });
  const ga4 = events.find(event => event.name === 'training_session_complete');
  assert.ok(ga4);
  assert.equal(ga4?.parameters.drill_type, DrillType.FLASH_PAIRS);
  assert.equal(secretsIn(ga4?.parameters), false);
  assert.equal(events.filter(event => event.name === 'activated_learner').length, 1);

  trackTrainingSessionComplete(DrillType.FLASH_PAIRS, { is_correction: true, activity_id: 'corr-9' });
  assert.equal(events.filter(event => event.name === 'activated_learner').length, 1);
}

function checkFixtureMath(): void {
  const practice = (dates: string[], day: string) => dates.includes(day);
  const add = (iso: string, days: number) => {
    const date = new Date(`${iso}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const mature = fixture.learners.filter(learner => add(learner.dates[0], 6) <= fixture.asOf);
  assert.equal(mature.length, 3);
  assert.equal(fixture.learners.filter(learner => add(learner.dates[0], 6) > fixture.asOf).length, 1);
  const returned = mature.filter(learner => [1, 2, 3, 4, 5, 6].some(day => practice(learner.dates, add(learner.dates[0], day))));
  const d1 = mature.filter(learner => practice(learner.dates, add(learner.dates[0], 1)));
  const habit = mature.filter(learner => learner.dates.filter(day => day >= learner.dates[0] && day <= add(learner.dates[0], 6)).length >= 4);
  assert.deepEqual(
    { numerator: returned.length, denominator: mature.length },
    fixture.expected.firstWeekReturn
  );
  assert.deepEqual({ numerator: d1.length, denominator: mature.length }, fixture.expected.d1);
  assert.deepEqual({ numerator: habit.length, denominator: mature.length }, fixture.expected.habit);
  enqueueMeasurementEvent({
    version: 1,
    event_id: 'fixture-check',
    kind: 'visit',
    learner_key: measurementGuestKey(storage),
    occurred_at: '2026-12-21T00:00:00.000Z',
    time_zone: 'UTC',
    is_time_zone_fallback: false,
    local_date: '2026-12-21',
    source_category: 'guest'
  }, storage);
}

async function run(): Promise<void> {
  checkAttributionUnchanged();
  checkOptOutAndGuestPath();
  checkDuplicatesCorrectionsAndZones();
  await checkGuestFlushBindAndRotation();
  checkLegacyGa4StaysCoarse();
  checkFixtureMath();
  console.log('retention metrics tests passed');
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
