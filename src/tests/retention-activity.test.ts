// Dated practice and the first solve: grading, saving, retries, account changes, guest import and reload

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { DrillType, type NotationSessionData, type PracticeActivity, type SessionData } from '../types.js';
import { accountProgressKey, COURSE_PROGRESS_KEY } from '../services/learning-path.js';
import { calculateStreak, calculateUserStats } from '../services/stats-calculator.js';
import {
  markActiveLessonComplete,
  markActiveLessonVisited,
  readActiveCourseProgress,
  writeActiveAccountId
} from '../storage/course-progress-local.js';
import {
  claimGuestActivities,
  findFirstSolve,
  readStoredActivities,
  recordActivity,
  recordFirstSolve,
  settleDrill
} from '../storage/practice-activity-local.js';
import { localDateString, observeTimeZone } from '../utils/local-date.js';

interface FakeUser { uid: string; email: string }
interface ApiRequest { method: string; path: string; uid: string; body: any }

class MemoryStorage {
  data = new Map<string, string>();
  isFull = false;
  get length(): number { return this.data.size; }
  key(index: number): string | null { return [...this.data.keys()][index] ?? null; }
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void {
    if (this.isFull) throw new Error('QuotaExceededError');
    this.data.set(key, String(value));
  }
  removeItem(key: string): void { this.data.delete(key); }
}

const storage = new MemoryStorage();
const events: { name: string; parameters: Record<string, unknown> }[] = [];
const listeners: ((user: unknown) => void)[] = [];
let user: FakeUser | null = null;

const publicUser = (value: FakeUser | null) => value && { ...value, getIdToken: async () => value.uid };
const settled = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 20));

async function signInAs(next: FakeUser | null): Promise<void> {
  user = next;
  listeners.forEach(listener => listener(publicUser(user)));
  await settled();
  writeActiveAccountId(next?.uid ?? null);
}

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com' };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com' };

/** Accounts with the same retry rules as the API, tested against the real one in test_retention_activity.py */
const api = {
  requests: [] as ApiRequest[],
  sessions: new Map<string, any[]>(),
  activities: new Map<string, Map<string, any>>(),
  isOffline: false,
  losesNextReply: false,
  refusedIds: new Set<string>(),
  reset(): void {
    this.requests = [];
    this.sessions.clear();
    this.activities.clear();
    this.isOffline = false;
    this.losesNextReply = false;
    this.refusedIds.clear();
  },
  rows(uid: string): any[] {
    return [...(this.activities.get(uid)?.values() ?? [])];
  }
};

function answer({ method, path, uid, body }: ApiRequest): { status: number; body: unknown } {
  if (path.endsWith('sessions')) {
    const key = `${uid}${path}`;
    const rows = api.sessions.get(key) ?? [];
    api.sessions.set(key, rows);
    if (method === 'GET') return { status: 200, body: rows };
    const existing = rows.find(row => row.client_session_id === body.client_session_id);
    if (!existing) rows.push({ ...body, id: `server-${rows.length + 1}` });
    return { status: 201, body: existing ?? rows.at(-1) };
  }
  if (path.endsWith('/practice-activities')) {
    const rows = api.activities.get(uid) ?? new Map<string, any>();
    api.activities.set(uid, rows);
    if (method === 'GET') return { status: 200, body: [...rows.values()] };
    if (body.activities.some((row: any) => api.refusedIds.has(row.id))) return { status: 422, body: {} };
    const results = body.activities.map((row: any) => {
      const isTaken = row.guest_key && [...api.activities].some(([owner, others]) =>
        owner !== uid && others.get(row.id)?.guest_key === row.guest_key);
      if (isTaken) return { id: row.id, status: 'rejected', activity: null };
      const existing = rows.get(row.id);
      if (existing?.outcome === 'graded') existing.outcome = row.outcome;
      if (!existing) {
        rows.set(row.id, { ...row, version: 1, local_date: localDateString(row.occurred_at, row.time_zone) });
      }
      return { id: row.id, status: existing ? 'duplicate' : 'stored', activity: rows.get(row.id) };
    });
    return { status: 200, body: { results } };
  }
  if (path.endsWith('/solve-attempts')) {
    if (method === 'GET') return { status: 200, body: { attempts: [], tombstones: [] } };
    return { status: 200, body: { results: (body.attempts ?? []).map((row: { id: string }) => ({ id: row.id, status: 'stored', attempt: row })) } };
  }
  if (path.endsWith('/skill-evidence')) {
    if (method === 'GET') return { status: 200, body: { evidence: [] } };
    return { status: 200, body: { results: [] } };
  }
  if (path.endsWith('/daily-plans')) {
    if (method === 'GET') return { status: 200, body: { plan: null } };
    return { status: 200, body: { plan: body.plan ?? null } };
  }
  if (path.endsWith('/tracing-results')) {
    if (method === 'GET') return { status: 200, body: { results: [] } };
    return { status: 200, body: { results: (body.results ?? []).map((row: { id: string }) => ({ id: row.id, status: 'stored', result: row })) } };
  }
  if (path.endsWith('/coaching')) return { status: 200, body: { enabled: true, mail_independent: true } };
  return { status: 404, body: {} };
}

async function fakeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!url.startsWith('http')) {
    return new Response(readFileSync(new URL(`../..${url}`, import.meta.url)), { status: 200 });
  }
  const request: ApiRequest = {
    method: init.method ?? 'GET',
    path: new URL(url).pathname,
    uid: ((init.headers as Record<string, string>).Authorization ?? '').replace('Bearer ', ''),
    body: init.body ? JSON.parse(init.body as string) : null
  };
  api.requests.push(request);
  if (api.isOffline) throw new TypeError('offline');
  const { status, body } = answer(request);
  if (api.losesNextReply) {
    api.losesNextReply = false;
    throw new TypeError('connection lost');
  }
  return new Response(JSON.stringify(body), { status });
}

const fakeFirebase = {
  'firebase/app': 'export const initializeApp = () => ({});',
  'firebase/auth': `
    const fake = globalThis.__fakeAuth;
    export const getAuth = () => ({ get currentUser() { return fake.currentUser(); } });
    export const onAuthStateChanged = (_auth, listener) => { fake.listen(listener); };
    export class GoogleAuthProvider {}
    const unused = () => { throw new Error('not used here'); };
    export { unused as signInWithPopup, unused as signOut, unused as createUserWithEmailAndPassword,
      unused as signInWithEmailAndPassword, unused as sendPasswordResetEmail, unused as getAdditionalUserInfo };`
};

Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
Object.assign(globalThis, {
  fetch: fakeFetch,
  window: {
    localStorage: storage,
    sessionStorage: new MemoryStorage(),
    location: { protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:3000' },
    dispatchEvent: () => true,
    gtag: (_kind: string, name: string, parameters: Record<string, unknown>) => events.push({ name, parameters })
  },
  __fakeAuth: {
    currentUser: () => publicUser(user),
    listen: (listener: (user: unknown) => void) => {
      listeners.push(listener);
      listener(publicUser(user));
    }
  }
});
register(`data:text/javascript,${encodeURIComponent(`
  const modules = ${JSON.stringify(fakeFirebase)};
  export async function resolve(specifier, context, next) {
    return modules[specifier]
      ? { url: 'data:text/javascript,' + encodeURIComponent(modules[specifier]), shortCircuit: true }
      : next(specifier, context);
  }`)}`);

// Loaded late so that they receive the fake Firebase registered above
async function loadApp() {
  const [analytics, adapter, pairManager, notationManager, colorManager, sync, solveReport] = await Promise.all([
    import('../services/analytics.js'),
    import('../storage/storage-adapter.js'),
    import('../services/session-manager.js'),
    import('../services/notation-session-manager.js'),
    import('../services/color-memorization-session-manager.js'),
    import('../services/practice-activity-sync.js'),
    import('../ui/first-solve-report.js')
  ]);
  return { analytics, adapter, pairManager, notationManager, colorManager, ...sync, ...solveReport };
}

let app: Awaited<ReturnType<typeof loadApp>>;

async function startFresh(next: FakeUser | null = null): Promise<void> {
  storage.data.clear();
  storage.isFull = false;
  events.length = 0;
  app.pairManager.cancelSession();
  app.notationManager.cancelNotationSession();
  app.colorManager.cancelColorMemorizationSession();
  await signInAs(next);
  api.reset();
}

const local = (owner: string | null): PracticeActivity[] =>
  readStoredActivities(owner, storage).map(entry => entry.activity);
const outcomes = (owner: string | null): unknown[] =>
  local(owner).map(activity => activity.kind === 'drill' ? activity.outcome : activity.kind);

async function gradePairs(): Promise<SessionData> {
  await app.pairManager.createSession(DrillType.FLASH_PAIRS, 2);
  app.pairManager.recordPairTiming(1);
  return app.pairManager.gradeSession('AB CD', 3);
}

async function gradeNotation(isCorrection = false): Promise<NotationSessionData> {
  const piece = { colors: ['white', 'blue'] as [string, string], notation: 'a' };
  await app.notationManager.createNotationSession(DrillType.EDGE_NOTATION_DRILL, { pieces: [piece], persist: !isCorrection });
  app.notationManager.recordAttempt({
    pieceColors: piece.colors, correctAnswer: 'a', userAnswer: 'a', isCorrect: true, timeSeconds: 1
  });
  return app.notationManager.gradeNotationSession();
}

const evening = new Date('2026-06-10T03:30:00.000Z');

function checkRecordedDates(): void {
  const newYork = { timeZone: 'America/New_York', isFallback: false };
  const { activity } = recordActivity(null, { kind: 'lesson', lesson: 3 }, { now: evening, zone: newYork }, storage);
  assert.equal(activity.localDate, '2026-06-09');
  assert.equal(activity.occurredAt, '2026-06-10T03:30:00.000Z');
  assert.deepEqual([activity.timeZone, activity.isTimeZoneFallback], ['America/New_York', false]);

  assert.deepEqual(observeTimeZone(), {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, isFallback: false
  });
  const realFormat = Intl.DateTimeFormat;
  try {
    for (const unusable of ['', undefined, 'Etc/Unknown']) {
      Intl.DateTimeFormat = (() => ({ resolvedOptions: () => ({ timeZone: unusable }) })) as never;
      assert.deepEqual(observeTimeZone(), { timeZone: 'UTC', isFallback: true });
    }
  } finally {
    Intl.DateTimeFormat = realFormat;
  }
}

interface DatedCase {
  name: string;
  timeZone: string;
  now: string;
  recorded: { localDate: string; occurredAt: string }[];
  sessions: string[];
  expected: { currentStreak: number; bestStreak: number; daysSinceLastSession: number; lastSession: string | null };
}

function pairs(overrides: Partial<SessionData> = {}): SessionData {
  return {
    id: 'pairs', date: '2026-06-09T23:58:00Z', drillType: DrillType.FLASH_PAIRS, pairCount: 8, pairs: [],
    timings: [2], averageTime: 2, recallAccuracy: 75, ...overrides
  };
}

function checkCalculator(): void {
  const fixture = new URL('../../src/tests/fixtures/dated-practice.json', import.meta.url);
  const { cases } = JSON.parse(readFileSync(fixture, 'utf8')) as { cases: DatedCase[] };
  assert.ok(cases.length >= 5);
  for (const { name, expected, ...example } of cases) {
    const options = { now: new Date(example.now), timeZone: example.timeZone };
    const { lastSession: lastSessionDate, ...streak } = expected;
    assert.deepEqual(
      calculateStreak(example.sessions, { ...options, recorded: example.recorded }), { ...streak, lastSessionDate }, name
    );
  }

  // Started before midnight and graded after it: only the recorded date counts, under either ID
  const recorded = (details: object): PracticeActivity => ({
    id: 'pairs', occurredAt: '2026-06-10T00:02:00Z', timeZone: 'UTC', isTimeZoneFallback: false,
    localDate: '2026-06-10', kind: 'drill', drillType: DrillType.FLASH_PAIRS, outcome: 'saved', ...details
  } as PracticeActivity);
  const options = { now: new Date('2026-06-10T12:00:00Z'), timeZone: 'UTC' };
  for (const session of [pairs(), pairs({ id: 'server-uuid', activityId: 'pairs' })]) {
    const stats = calculateUserStats([session], [], { ...options, activities: [recorded({})] });
    assert.deepEqual([stats.bestStreak, stats.totalSessions], [1, 1]);
  }
  assert.equal(calculateUserStats([pairs()], [], { ...options, activities: [recorded({ id: 'other' })] }).bestStreak, 2);

  const streakOf = (details: object): number =>
    calculateUserStats([], [], { ...options, activities: [recorded(details)] }).currentStreak;
  assert.equal(streakOf({ outcome: 'discarded' }), 1);
  assert.equal(streakOf({ kind: 'solve', source: 'lesson-9' }), 1);
  assert.equal(streakOf({ kind: 'correction' }), 0);
  assert.equal(streakOf({ kind: 'lesson', lesson: 2 }), 0);
}

async function checkGuestLifecycle(): Promise<void> {
  await startFresh();
  const graded = await gradePairs();
  assert.deepEqual(outcomes(null), ['graded']);
  const [first] = local(null);
  assert.equal(first.id, graded.id);
  assert.equal(first.occurredAt, graded.gradedAt);

  // Grading again after a failed save is the same completion
  storage.isFull = true;
  await assert.rejects(app.pairManager.persistGradedSession());
  storage.isFull = false;
  assert.equal(app.pairManager.gradeSession('AB', 3).gradedAt, graded.gradedAt);
  assert.deepEqual(local(null), [first]);
  await app.pairManager.persistGradedSession();
  assert.deepEqual(outcomes(null), ['saved']);
  app.pairManager.cancelSession();
  assert.deepEqual(outcomes(null), ['saved'], 'leaving a saved session is not a discard');

  await gradeNotation();
  app.notationManager.cancelNotationSession();
  assert.deepEqual(outcomes(null), ['saved', 'discarded']);
  assert.doesNotMatch(storage.getItem('bld_practice_activities_v1')!, /AB CD|userAnswer|recall/i);
  assert.equal((await app.adapter.getAllNotationSessions()).length, 0);

  // Leaving before the grade records nothing
  await app.pairManager.createSession(DrillType.FLASH_PAIRS, 2);
  app.pairManager.cancelSession();
  assert.equal(local(null).length, 2);

  await gradeNotation(true);
  await app.notationManager.finalizeNotationSession();
  assert.deepEqual(outcomes(null), ['saved', 'discarded', 'correction']);
  assert.equal((await app.adapter.getAllNotationSessions()).length, 0);

  await app.colorManager.createColorMemorizationSession(DrillType.EDGE_MEMORIZATION, 2);
  app.colorManager.gradeColorMemorizationSession('a b', 3);
  await app.colorManager.persistColorMemorizationSession();
  assert.deepEqual(outcomes(null), ['saved', 'discarded', 'correction', 'saved']);
  assert.equal(api.requests.length, 0, 'a guest stays offline');

  // Practice works when the browser refuses to store anything
  storage.isFull = true;
  assert.equal((await gradePairs()).recallAccuracy >= 0, true);
  assert.equal(local(null).length, 4);

  // Every drill records leaving after the grade
  await startFresh();
  await gradePairs();
  app.pairManager.cancelSession();
  await app.colorManager.createColorMemorizationSession(DrillType.CORNER_MEMORIZATION, 2);
  app.colorManager.gradeColorMemorizationSession('a b', 3);
  app.colorManager.cancelColorMemorizationSession();
  assert.deepEqual(outcomes(null), ['discarded', 'discarded']);
}

async function checkSignedInRetry(): Promise<void> {
  await startFresh(learnerA);
  api.isOffline = true;
  const { id } = await gradePairs();
  await assert.rejects(app.pairManager.persistGradedSession());
  await settled();
  assert.deepEqual(outcomes('learner-a'), ['graded'], 'the grade waits on this device');
  assert.deepEqual((await app.adapter.getAllPracticeActivities()).map(activity => activity.id), [id]);

  // The reply to the retry is lost after the server stored it
  api.isOffline = false;
  await app.syncPracticeActivities();
  assert.deepEqual(api.rows('learner-a').map(row => row.outcome), ['graded']);
  api.losesNextReply = true;
  await assert.rejects(app.pairManager.persistGradedSession());
  await app.pairManager.persistGradedSession();
  await settled();
  const sessions = await app.adapter.getAllSessions();
  assert.deepEqual(sessions.map(session => session.activityId), [id]);
  assert.deepEqual(api.rows('learner-a').map(row => [row.id, row.outcome]), [[id, 'saved']]);
  assert.deepEqual(readStoredActivities('learner-a', storage).filter(entry => entry.sync === 'pending'), [], 'nothing is left to send');
  assert.deepEqual(outcomes('learner-a'), ['saved'], 'a saved drill stays on this device so undo can still find it');

  const stats = calculateUserStats(sessions, [], { activities: await app.adapter.getAllPracticeActivities() });
  assert.deepEqual([stats.totalSessions, stats.currentStreak], [1, 1]);

  // A lost reply for the activity itself is also safe
  api.losesNextReply = true;
  await gradeNotation();
  await settled();
  assert.equal(readStoredActivities('learner-a', storage).find(entry => entry.activity.kind === 'drill' && entry.activity.outcome === 'graded')?.sync, 'pending');
  app.notationManager.cancelNotationSession();
  await settled();
  assert.deepEqual(api.rows('learner-a').map(row => row.outcome), ['saved', 'discarded']);
}

async function checkReload(): Promise<void> {
  await startFresh(learnerA);
  api.isOffline = true;
  const { id } = await gradePairs();
  await settled();
  assert.equal(api.rows('learner-a').length, 0);

  // A new page only has what storage kept
  api.isOffline = false;
  assert.equal(await app.syncPracticeActivities(), true);
  assert.deepEqual(api.rows('learner-a').map(row => row.id), [id]);
  api.requests = [];
  assert.equal(await app.syncPracticeActivities(), true);
  assert.equal(api.requests.length, 0);
}

async function checkAccountsStaySeparate(): Promise<void> {
  await startFresh(learnerA);
  api.isOffline = true;
  await gradePairs();
  recordFirstSolve('learner-a', 'lesson-9', storage);
  await settled();
  api.isOffline = false;

  // Signed out, then someone else signs in on the same browser
  await signInAs(null);
  await app.syncPracticeActivities();
  app.pairManager.cancelSession();
  await signInAs(learnerB);
  await app.adapter.migrateLocalDataToAPI();
  await app.syncPracticeActivities();
  assert.equal(api.rows('learner-a').length + api.rows('learner-b').length, 0);
  assert.deepEqual(outcomes('learner-a'), ['graded', 'solve'], 'leaving is not a discard');
  assert.equal(findFirstSolve('learner-b', storage), null);

  await signInAs(learnerA);
  await app.syncPracticeActivities();
  assert.deepEqual(api.rows('learner-a').map(row => row.kind), ['drill', 'solve']);
  assert.equal(api.rows('learner-b').length, 0);

  // Firebase has switched, but this page still believes learner A is signed in
  api.requests = [];
  user = learnerB;
  recordActivity('learner-a', { kind: 'lesson', lesson: 4 }, {}, storage);
  assert.equal(await app.syncPracticeActivities(), false);
  await gradePairs();
  await assert.rejects(app.pairManager.persistGradedSession());
  await settled();
  assert.deepEqual(api.requests, []);
  user = learnerA;
}

async function checkGuestPracticeImport(): Promise<void> {
  await startFresh();
  await gradePairs();
  await app.pairManager.persistGradedSession();
  const [guestActivity] = local(null);
  recordFirstSolve(null, 'lesson-9', storage);
  markActiveLessonVisited(3, storage);
  markActiveLessonComplete(3, storage);

  // The session upload fails, and another learner signs in before it is retried
  api.isOffline = true;
  await signInAs(learnerA);
  assert.equal((await app.adapter.migrateLocalDataToAPI()).failed, 1);
  api.isOffline = false;
  await signInAs(learnerB);
  assert.deepEqual(await app.adapter.migrateLocalDataToAPI(), { uploaded: 0, failed: 0, stopped: false });
  await settled();
  assert.equal((await app.adapter.getAllSessions()).length, 0);
  assert.equal(api.rows('learner-b').length, 0);

  await signInAs(learnerA);
  assert.equal((await app.adapter.migrateLocalDataToAPI()).uploaded, 1);
  await app.adapter.migrateLocalDataToAPI();
  await settled();
  assert.equal((await app.adapter.getAllSessions()).length, 1);
  const [imported, ...others] = await app.adapter.getAllPracticeActivities();
  assert.deepEqual(imported, guestActivity, 'the import keeps the original ID and date');
  assert.equal(others.length, 0, 'lessons and the first solve wait for the learner to choose Import');

  // A full browser can still hand its sessions over
  await startFresh();
  await gradePairs();
  await app.pairManager.persistGradedSession();
  await signInAs(learnerA);
  storage.isFull = true;
  assert.equal((await app.adapter.migrateLocalDataToAPI()).uploaded, 1);
  storage.isFull = false;
}

function checkCourseDecision(): void {
  storage.data.clear();
  writeActiveAccountId(null, storage);
  storage.setItem(COURSE_PROGRESS_KEY, JSON.stringify({
    started: true, completedLessons: [1, 2], lastVisitedLesson: 2, lastVisitedAt: '2026-06-01T12:00:00Z'
  }));
  assert.deepEqual(readActiveCourseProgress(storage).completedLessons, [1, 2]);
  markActiveLessonComplete(2, storage);
  assert.deepEqual(local(null), [], 'a lesson finished before dates existed stays undated');
  markActiveLessonComplete(3, storage);
  markActiveLessonComplete(3, storage);
  markActiveLessonComplete(9, storage);
  assert.deepEqual(local(null).map(activity => activity.kind === 'lesson' && activity.lesson), [3, 9]);
  assert.equal(findFirstSolve(null, storage), null, 'finishing Lesson 9 is not a solve');
  recordFirstSolve(null, 'lesson-10', storage);

  // Keep separate: nothing moves. Import: copied once, for one account only.
  assert.deepEqual(local('learner-a'), []);
  claimGuestActivities('learner-a', ['lesson', 'solve'], storage);
  claimGuestActivities('learner-a', ['lesson', 'solve'], storage);
  assert.deepEqual(local('learner-a'), local(null));
  claimGuestActivities('learner-b', ['lesson', 'solve'], storage);
  assert.deepEqual(local('learner-b'), []);
  assert.equal(storage.getItem(accountProgressKey('learner-b')), null);

  // The next guest gets a new key
  recordActivity(null, { kind: 'lesson', lesson: 5 }, {}, storage);
  const keys = readStoredActivities(null, storage).map(entry => entry.guestKey);
  assert.ok(keys.every(Boolean));
  assert.notEqual(keys.at(-1), keys[0]);
}

async function checkRefusals(): Promise<void> {
  await startFresh(learnerA);
  const add = (id: string) => recordActivity('learner-a', { kind: 'lesson', lesson: 2 }, { id }, storage);
  ['good-1', 'bad', 'good-2'].forEach(add);
  api.refusedIds.add('bad');
  assert.equal(await app.syncPracticeActivities(), true);
  assert.deepEqual(api.rows('learner-a').map(row => row.id), ['good-1', 'good-2']);
  const states = readStoredActivities('learner-a', storage).map(entry => [entry.activity.id, entry.sync]);
  assert.deepEqual(states, [['good-1', 'synced'], ['bad', 'refused'], ['good-2', 'synced']]);

  // A guest activity that already belongs to another account is dropped from this one
  await startFresh();
  recordFirstSolve(null, 'lesson-9', storage);
  const guestCopy = storage.getItem('bld_practice_activities_v1')!;
  await signInAs(learnerA);
  claimGuestActivities('learner-a', ['solve'], storage);
  await app.syncPracticeActivities();
  storage.setItem('bld_practice_activities_v1', guestCopy);
  await signInAs(learnerB);
  claimGuestActivities('learner-b', ['solve'], storage);
  await app.syncPracticeActivities();
  assert.equal(api.rows('learner-b').length, 0);
  assert.equal(findFirstSolve('learner-b', storage), null);

  // An older server without the route keeps the activity waiting
  await startFresh(learnerA);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('[]', { status: 404 })) as typeof fetch;
  add('waits');
  assert.equal(await app.syncPracticeActivities(), false);
  globalThis.fetch = (async () => new Response('[]', { status: 200 })) as typeof fetch;
  assert.equal(await app.syncPracticeActivities(), false);
  globalThis.fetch = realFetch;
  assert.equal(readStoredActivities('learner-a', storage)[0].sync, 'pending');
}

function checkOutcomeRules(): void {
  storage.data.clear();
  recordActivity('learner-a', { kind: 'drill', drillType: DrillType.FLASH_PAIRS, outcome: 'graded' }, { id: 'd' }, storage);
  settleDrill('learner-a', 'd', 'saved', storage);
  settleDrill('learner-a', 'd', 'discarded', storage);
  settleDrill('learner-a', 'd', 'saved', storage);
  settleDrill('learner-a', 'missing', 'saved', storage);
  assert.deepEqual(outcomes('learner-a'), ['discarded']);

  storage.setItem('bld_practice_activities_v1:learner-a', '{broken');
  assert.deepEqual(readStoredActivities('learner-a', storage), []);
}

class FakeElement {
  textContent = '';
  className = '';
  id = '';
  type = '';
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  private onClick: (() => void)[] = [];
  append(...nodes: FakeElement[]): void { this.children.push(...nodes); }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  removeAttribute(name: string): void { this.attributes.delete(name); }
  addEventListener(_type: string, listener: () => void): void { this.onClick.push(listener); }
  click(): void { this.onClick.forEach(listener => listener()); }
}

/** Opens a lesson page and returns its button and status line. */
function openLesson(lesson: number, sync: () => Promise<boolean> = async () => true): { button?: FakeElement; status?: FakeElement } {
  const main = new FakeElement();
  Object.assign(globalThis, {
    document: Object.assign(new EventTarget(), {
      body: main,
      querySelector: () => main,
      getElementById: () => null,
      createElement: () => new FakeElement()
    })
  });
  app.mountFirstSolveReport(lesson, sync);
  const [button, status] = main.children[0]?.children ?? [];
  return { button, status };
}

async function checkFirstSolveButton(): Promise<void> {
  await startFresh();
  const solves = () => events.filter(event => event.name === 'first_blind_solve_report');
  assert.equal(openLesson(8).button, undefined);

  // Nothing is confirmed until it is stored
  const ninth = openLesson(9);
  storage.isFull = true;
  ninth.button!.click();
  assert.match(ninth.status!.textContent, /could not save/i);
  assert.equal(solves().length, 0);
  storage.isFull = false;

  ninth.button!.click();
  ninth.button!.click();
  assert.match(ninth.button!.textContent, /logged/i);
  assert.match(ninth.status!.textContent, /on this device/i);
  assert.equal(ninth.button!.attributes.get('aria-disabled'), 'true');
  const [solve] = local(null);
  assert.equal(solve.kind === 'solve' && solve.source, 'lesson-9');

  // Lesson 10 and a reload show the same milestone
  const tenth = openLesson(10);
  assert.match(tenth.button!.textContent, /logged/i);
  tenth.button!.click();
  assert.deepEqual(local(null), [solve]);
  assert.deepEqual(solves().map(event => event.parameters), [{ placement: 'lesson-9' }]);

  // Signed in and offline, then online
  await startFresh(learnerA);
  api.isOffline = true;
  const sync = () => app.syncPracticeActivities({ includeSolves: true });
  const offline = openLesson(10, sync);
  offline.button!.click();
  await settled();
  assert.match(offline.status!.textContent, /on this device.*sync/i);
  api.isOffline = false;
  const online = openLesson(10, sync);
  await settled();
  assert.match(online.status!.textContent, /saved to your account/i);
  assert.equal(api.rows('learner-a').length, 1);

  // A second device learns about it without a click
  storage.data.clear();
  writeActiveAccountId('learner-a');
  const second = openLesson(9, sync);
  assert.doesNotMatch(second.button!.textContent, /logged/i);
  await settled();
  assert.match(second.button!.textContent, /logged/i);
  assert.equal(solves().length, 1, 'learner A reported once, whatever the device');
}

async function checkLegacySignals(): Promise<void> {
  await startFresh();
  const count = (name: string) => events.filter(event => event.name === name).length;
  app.analytics.trackTrainingSessionComplete(DrillType.EDGE_NOTATION_DRILL, { is_correction: true });
  assert.deepEqual([count('training_session_complete'), count('activated_learner')], [1, 0]);
  app.analytics.trackTrainingSessionComplete(DrillType.EDGE_NOTATION_DRILL);
  app.analytics.trackTrainingSessionComplete(DrillType.EDGE_NOTATION_DRILL);
  assert.deepEqual([count('training_session_complete'), count('activated_learner')], [3, 1]);
}

async function run(): Promise<void> {
  app = await loadApp();
  app.analytics.initializeAnalytics('test');
  checkRecordedDates();
  checkCalculator();
  checkOutcomeRules();
  checkCourseDecision();
  await checkGuestLifecycle();
  await checkSignedInRetry();
  await checkReload();
  await checkAccountsStaySeparate();
  await checkGuestPracticeImport();
  await checkRefusals();
  await checkFirstSolveButton();
  await checkLegacySignals();
  console.log('retention activity tests passed');
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
