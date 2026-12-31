import type { BrowserContext, Page, Route } from '@playwright/test';

export interface FakeUser {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string | null;
}

export interface FakeNotationSession {
  id: string;
  session_date: string;
  drill_type: string;
  attempts: unknown[];
  total_pieces: number;
  correct_count: number;
  accuracy: number;
  average_time: number;
  total_time?: number;
  notes?: string;
  client_session_id?: string;
}

export interface FakeActivity {
  id: string;
  kind: string;
  occurred_at: string;
  time_zone: string;
  is_time_zone_fallback: boolean;
  local_date: string;
  outcome?: string;
  source?: string;
  lesson?: number;
  guest_key?: string;
}

interface AccountRecord {
  notation: FakeNotationSession[];
  sessions: unknown[];
  progress: {
    course_version: number;
    started: boolean;
    completed_lessons: number[];
    last_visited_lesson: number | null;
    last_visited_at: string | null;
  };
  notationStatus: number;
  sessionsStatus: number;
  notationWriteStatus: number;
  activities: FakeActivity[];
  activityStatus: number;
  reviews: FakeReviewEvent[];
  attempts: FakeAttempt[];
  evidence: FakeEvidence[];
  plans: Record<string, unknown>[];
  traces: Record<string, unknown>[];
  discardedNotation: string[];
  discardedSessions: string[];
  discardedTraces: string[];
  feedback: Record<string, unknown>[];
  coachingEnabled: boolean;
  weekly: {
    current_target: number;
    pending_target: number | null;
    pending_from_week: string | null;
    snapshots: Record<string, number>;
  };
  challenge: {
    status: string;
    start_date: string | null;
    end_date: string | null;
    paused_on: string | null;
    preselect_offer: boolean;
  };
  mail: {
    welcome: boolean;
    reminder: boolean;
    recap: boolean;
    unsubscribed: boolean;
    consent_version: string | null;
    consent_source: string | null;
    consent_at: string | null;
    email: string;
    email_verified: boolean;
  };
}

export interface FakeReviewEvent {
  id: string;
  scheme: string;
  kind: string;
  piece_id: string;
  asked_side: string;
  letter: string;
  user_answer: string;
  is_correct: boolean;
  is_correction: boolean;
  is_timed: boolean;
  time_seconds: number | null;
  occurred_at: string;
  time_zone: string;
  is_time_zone_fallback: boolean;
  local_date: string;
  session_id: string;
  guest_key?: string;
}

export interface FakeAttempt {
  id: string;
  version: number;
  mode: string;
  outcome: string;
  symptom?: string | null;
  recovery_status?: string | null;
  deleted?: boolean;
  occurred_at: string;
  time_zone: string;
  is_time_zone_fallback: boolean;
  local_date: string;
  guest_key?: string;
  base_version?: number;
  memo_seconds?: number | null;
  execution_seconds?: number | null;
  comment?: string | null;
}

export interface FakeEvidence {
  id: string;
  kind: string;
  confirmed: boolean;
  scramble?: string | null;
  occurred_at: string;
  time_zone: string;
  is_time_zone_fallback: boolean;
  local_date: string;
}

export interface FakeAccountBackend {
  records: Map<string, AccountRecord>;
  delays: Map<string, number>;
}

const firebaseApp = `
export function initializeApp() { return {}; }
`;

const firebaseAuth = `
const listeners = [];
const state = { user: JSON.parse(sessionStorage.getItem('pw-auth-user') || 'null') };
function publicUser(user) {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName || '',
    photoURL: user.photoURL || null,
    getIdToken: async () => user.uid
  };
}
function notify() {
  const user = publicUser(state.user);
  listeners.slice().forEach(listener => listener(user));
}
export function getAuth() {
  return {
    get currentUser() { return publicUser(state.user); }
  };
}
export class GoogleAuthProvider {}
export function onAuthStateChanged(_auth, callback) {
  listeners.push(callback);
  callback(publicUser(state.user));
  return () => {
    const index = listeners.indexOf(callback);
    if (index >= 0) listeners.splice(index, 1);
  };
}
export async function signOut() {
  state.user = null;
  notify();
}
export async function signInWithEmailAndPassword(_auth, email) {
  const user = window.__pwUsers[email];
  if (!user) throw Object.assign(new Error('No account'), { code: 'auth/user-not-found' });
  state.user = user;
  notify();
  return { user: publicUser(user) };
}
export async function createUserWithEmailAndPassword(_auth, email) {
  return signInWithEmailAndPassword(_auth, email);
}
export async function signInWithPopup() {
  throw new Error('Google sign-in is not used in this test');
}
export async function sendPasswordResetEmail() {}
export function getAdditionalUserInfo() { return { isNewUser: false }; }
window.__pwSignIn = (user) => {
  state.user = user;
  sessionStorage.setItem('pw-auth-user', JSON.stringify(user));
  notify();
};
window.__pwSignOut = () => {
  state.user = null;
  sessionStorage.removeItem('pw-auth-user');
  notify();
};
`;

function emptyProgress(): AccountRecord['progress'] {
  return {
    course_version: 3,
    started: false,
    completed_lessons: [],
    last_visited_lesson: null,
    last_visited_at: null
  };
}

function mergeProgress(stored: AccountRecord['progress'], incoming: AccountRecord['progress']): AccountRecord['progress'] {
  const completed = [...new Set([...(stored.completed_lessons || []), ...(incoming.completed_lessons || [])])].sort((a, b) => a - b);
  const storedAt = stored.last_visited_at ? Date.parse(stored.last_visited_at) : 0;
  const incomingAt = incoming.last_visited_at ? Date.parse(incoming.last_visited_at) : 0;
  const chosen = incomingAt >= storedAt ? incoming : stored;
  return {
    course_version: 3,
    started: Boolean(stored.started || incoming.started || completed.length || chosen.last_visited_lesson),
    completed_lessons: completed,
    last_visited_lesson: chosen.last_visited_lesson,
    last_visited_at: chosen.last_visited_at
  };
}

export function createFakeAccountBackend(
  users: FakeUser[],
  accounts: Record<string, Partial<AccountRecord>> = {}
): FakeAccountBackend {
  const records = new Map<string, AccountRecord>();
  users.forEach(user => {
    const seed = accounts[user.uid] ?? {};
    records.set(user.uid, {
      notation: seed.notation ?? [],
      sessions: seed.sessions ?? [],
      progress: seed.progress ?? emptyProgress(),
      notationStatus: seed.notationStatus ?? 200,
      sessionsStatus: seed.sessionsStatus ?? 200,
      notationWriteStatus: seed.notationWriteStatus ?? 200,
      activities: seed.activities ?? [],
      activityStatus: seed.activityStatus ?? 200,
      reviews: seed.reviews ?? [],
      attempts: seed.attempts ?? [],
      evidence: seed.evidence ?? [],
      plans: seed.plans ?? [],
      traces: seed.traces ?? [],
      discardedNotation: seed.discardedNotation ?? [],
      discardedSessions: seed.discardedSessions ?? [],
      discardedTraces: seed.discardedTraces ?? [],
      feedback: seed.feedback ?? [],
      coachingEnabled: seed.coachingEnabled ?? true,
      weekly: seed.weekly ?? {
        current_target: 4,
        pending_target: null,
        pending_from_week: null,
        snapshots: {}
      },
      challenge: seed.challenge ?? {
        status: 'none',
        start_date: null,
        end_date: null,
        paused_on: null,
        preselect_offer: false
      },
      mail: seed.mail ?? {
        welcome: false,
        reminder: false,
        recap: false,
        unsubscribed: false,
        consent_version: null,
        consent_source: null,
        consent_at: null,
        email: user.email,
        email_verified: true
      }
    });
  });
  return { records, delays: new Map() };
}

export async function installFakeAccounts(
  target: Page | BrowserContext,
  users: FakeUser[],
  accounts: Record<string, Partial<AccountRecord>> = {},
  backend: FakeAccountBackend = createFakeAccountBackend(users, accounts)
): Promise<{ delayNotation: (uid: string, ms: number) => void; backend: FakeAccountBackend }> {
  const { records, delays } = backend;

  const userMap = Object.fromEntries(users.map(user => [user.email, user]));
  await target.addInitScript((map) => {
    (window as unknown as { __pwUsers: unknown }).__pwUsers = map;
  }, userMap);

  await target.route('https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js', route => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: firebaseApp
  }));
  await target.route('https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js', route => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: firebaseAuth
  }));

  const handleApi = async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const token = (request.headers().authorization || '').replace('Bearer ', '');
    const account = records.get(token);
    if (!account) {
      await route.fulfill({ status: 401, body: 'unauthorized' });
      return;
    }

    if (url.pathname.endsWith('/notation-sessions') && request.method() === 'GET') {
      const wait = delays.get(token) ?? 0;
      if (wait) await new Promise(resolve => setTimeout(resolve, wait));
      if (account.notationStatus !== 200) {
        await route.fulfill({ status: account.notationStatus, body: 'unavailable' });
        return;
      }
      const live = account.notation.filter(session =>
        !account.discardedNotation.includes(session.client_session_id || session.id));
      const limit = Number(url.searchParams.get('limit') || '100');
      const skip = Number(url.searchParams.get('skip') || '0');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(live.slice(skip, skip + limit))
      });
      return;
    }

    if (url.pathname.endsWith('/notation-sessions') && request.method() === 'POST') {
      if (account.notationWriteStatus !== 200) {
        await route.fulfill({ status: account.notationWriteStatus, body: 'failed' });
        return;
      }
      const incoming = request.postDataJSON() as FakeNotationSession;
      if (incoming.client_session_id && account.discardedNotation.includes(incoming.client_session_id)) {
        await route.fulfill({ status: 409, body: 'discarded' });
        return;
      }
      let saved = account.notation.find(session =>
        incoming.client_session_id && session.client_session_id === incoming.client_session_id);
      if (!saved) {
        saved = { ...incoming, id: incoming.id || `saved-${account.notation.length + 1}` };
        account.notation.push(saved);
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(saved) });
      return;
    }

    if (url.pathname.endsWith('/users/me/sticker-reviews')) {
      if (request.method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ events: account.reviews, records: [] })
        });
        return;
      }
      const { events } = request.postDataJSON() as { events: FakeReviewEvent[] };
      const results = events.map(incoming => {
        const existing = account.reviews.find(({ id }) => id === incoming.id);
        if (existing) return { id: incoming.id, status: 'duplicate', event: existing };
        const local_date = new Intl.DateTimeFormat('en-CA', {
          timeZone: incoming.time_zone, year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(new Date(incoming.occurred_at));
        const stored = { ...incoming, local_date };
        account.reviews.push(stored);
        return { id: incoming.id, status: 'stored', event: stored };
      });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results }) });
      return;
    }

    if (url.pathname.endsWith('/users/me/solve-attempts')) {
      if (request.method() === 'GET') {
        const live = account.attempts.filter(attempt => !attempt.deleted);
        const tombstones = account.attempts.filter(attempt => attempt.deleted);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ attempts: live, tombstones })
        });
        return;
      }
      const { attempts } = request.postDataJSON() as { attempts: FakeAttempt[] };
      const results = attempts.map(incoming => {
        const existing = account.attempts.find(({ id }) => id === incoming.id);
        const local_date = new Intl.DateTimeFormat('en-CA', {
          timeZone: incoming.time_zone, year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(new Date(incoming.occurred_at));
        if (!existing) {
          const stored = { ...incoming, local_date, deleted: Boolean(incoming.deleted) };
          account.attempts.push(stored);
          return { id: incoming.id, status: 'stored', attempt: stored };
        }
        if (existing.deleted && !incoming.deleted) return { id: incoming.id, status: 'duplicate', attempt: existing };
        if (incoming.base_version && incoming.base_version !== existing.version) {
          return { id: incoming.id, status: 'conflict', attempt: existing };
        }
        if ((incoming.version ?? 1) > existing.version) {
          const preserved = {
            memo_seconds: 'memo_seconds' in incoming ? incoming.memo_seconds : existing.memo_seconds,
            execution_seconds: 'execution_seconds' in incoming ? incoming.execution_seconds : existing.execution_seconds,
            comment: 'comment' in incoming ? incoming.comment : existing.comment
          };
          Object.assign(existing, incoming, { local_date }, preserved);
          return { id: incoming.id, status: 'stored', attempt: existing };
        }
        return { id: incoming.id, status: 'duplicate', attempt: existing };
      });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results }) });
      return;
    }

    if (url.pathname.endsWith('/coaching') && !url.pathname.includes('/users/')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: true, mail_independent: true }) });
      return;
    }

    if (url.pathname.endsWith('/users/me/coaching')) {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON() as { enabled: boolean };
        account.coachingEnabled = Boolean(body.enabled);
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ enabled: account.coachingEnabled, mail_independent: true })
      });
      return;
    }

    if (url.pathname.endsWith('/users/me/daily-plans')) {
      if (request.method() === 'GET') {
        const localDate = url.searchParams.get('local_date');
        const budget = url.searchParams.get('budget') || 'standard';
        const plan = account.plans.find(row => row.local_date === localDate && row.budget === budget) ?? null;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ plan }) });
        return;
      }
      const { plan } = request.postDataJSON() as { plan: Record<string, unknown> };
      const index = account.plans.findIndex(row => row.local_date === plan.local_date && row.budget === plan.budget);
      if (index >= 0) {
        const existing = account.plans[index];
        const existingSteps = (existing.steps as Array<Record<string, unknown>>) ?? [];
        const incomingSteps = (plan.steps as Array<Record<string, unknown>>) ?? [];
        existing.steps = existingSteps.map(step => {
          if (step.status === 'completed') return step;
          const update = incomingSteps.find(item => item.id === step.id);
          return update ?? step;
        });
        account.plans[index] = { ...existing, steps: existing.steps };
      } else {
        account.plans.push(plan);
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ plan: account.plans.find(row => row.plan_id === plan.plan_id) ?? plan })
      });
      return;
    }

    if (url.pathname.endsWith('/users/me/weekly-practice')) {
      const today = url.searchParams.get('today') || new Date().toISOString().slice(0, 10);
      const monday = (() => {
        const date = new Date(`${today}T00:00:00Z`);
        const weekday = date.getUTCDay();
        date.setUTCDate(date.getUTCDate() - ((weekday + 6) % 7));
        return date.toISOString().slice(0, 10);
      })();
      if (account.weekly.pending_target && account.weekly.pending_from_week && monday >= account.weekly.pending_from_week) {
        account.weekly.current_target = account.weekly.pending_target;
        account.weekly.pending_target = null;
        account.weekly.pending_from_week = null;
      }
      if (!account.weekly.snapshots[monday]) account.weekly.snapshots[monday] = account.weekly.current_target;
      account.weekly.current_target = account.weekly.snapshots[monday];
      if (request.method() === 'PUT') {
        const body = request.postDataJSON() as { target: number; today: string };
        if (body.target === account.weekly.current_target) {
          account.weekly.pending_target = null;
          account.weekly.pending_from_week = null;
        } else {
          account.weekly.pending_target = body.target;
          const next = new Date(`${monday}T00:00:00Z`);
          next.setUTCDate(next.getUTCDate() + 7);
          account.weekly.pending_from_week = next.toISOString().slice(0, 10);
        }
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(account.weekly) });
      return;
    }

    if (url.pathname.endsWith('/users/me/challenge')) {
      const today = url.searchParams.get('today') || new Date().toISOString().slice(0, 10);
      if (['active', 'paused'].includes(account.challenge.status) && account.challenge.end_date && today > account.challenge.end_date) {
        account.challenge.status = 'lapsed';
      }
      if (request.method() === 'GET') {
        const offer = url.searchParams.get('challenge') === 'offer';
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ...account.challenge,
            preselect_offer: offer && !['active', 'paused'].includes(account.challenge.status)
          })
        });
        return;
      }
      const body = request.postDataJSON() as { action: string; today: string; end_date?: string | null };
      if (body.action === 'accept') {
        const start = new Date(`${body.today}T00:00:00Z`);
        const end = new Date(start);
        end.setUTCDate(end.getUTCDate() + 29);
        account.challenge = {
          status: 'active',
          start_date: body.today,
          end_date: body.end_date || end.toISOString().slice(0, 10),
          paused_on: null,
          preselect_offer: false
        };
      } else if (body.action === 'edit' && body.end_date) {
        account.challenge.end_date = body.end_date;
        if (account.challenge.status === 'lapsed') account.challenge.status = 'active';
      } else if (body.action === 'pause') {
        account.challenge.status = 'paused';
        account.challenge.paused_on = body.today;
      } else if (body.action === 'resume') {
        account.challenge.status = 'active';
        account.challenge.paused_on = null;
      } else if (body.action === 'cancel') {
        account.challenge.status = 'cancelled';
        account.challenge.paused_on = null;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(account.challenge) });
      return;
    }

    if (url.pathname.endsWith('/users/me/tracing-results')) {
      if (request.method() === 'GET') {
        const live = account.traces.filter(row => !account.discardedTraces.includes(String(row.id)));
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: live }) });
        return;
      }
      const { results } = request.postDataJSON() as { results: Array<Record<string, unknown>> };
      const stored = results.map(incoming => {
        if (account.discardedTraces.includes(String(incoming.id))) {
          return { id: incoming.id, status: 'rejected', result: null };
        }
        const existing = account.traces.find(row => row.id === incoming.id);
        if (existing) return { id: incoming.id, status: 'duplicate', result: existing };
        account.traces.push(incoming);
        return { id: incoming.id, status: 'stored', result: incoming };
      });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: stored }) });
      return;
    }

    const tracingDelete = url.pathname.match(/\/users\/me\/tracing-results\/([^/]+)$/);
    if (tracingDelete && request.method() === 'DELETE') {
      const resultId = decodeURIComponent(tracingDelete[1]);
      if (!account.discardedTraces.includes(resultId)) account.discardedTraces.push(resultId);
      account.traces = account.traces.filter(row => String(row.id) !== resultId);
      await route.fulfill({ status: 204, body: '' });
      return;
    }

    if (url.pathname.endsWith('/users/me/skill-evidence')) {
      if (request.method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ evidence: account.evidence })
        });
        return;
      }
      const { evidence } = request.postDataJSON() as { evidence: FakeEvidence[] };
      const results = evidence.map(incoming => {
        const existing = account.evidence.find(({ kind }) => kind === incoming.kind);
        if (existing) return { id: incoming.id, status: 'duplicate', evidence: existing };
        const local_date = new Intl.DateTimeFormat('en-CA', {
          timeZone: incoming.time_zone, year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(new Date(incoming.occurred_at));
        const stored = { ...incoming, local_date };
        account.evidence.push(stored);
        return { id: incoming.id, status: 'stored', evidence: stored };
      });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results }) });
      return;
    }

    if (url.pathname.endsWith('/users/me/practice-activities')) {
      if (account.activityStatus !== 200) {
        await route.fulfill({ status: account.activityStatus, body: 'unavailable' });
        return;
      }
      if (request.method() === 'GET') {
        const kind = url.searchParams.get('kind');
        const rows = account.activities.filter(activity => !kind || activity.kind === kind);
        const skip = Number(url.searchParams.get('skip') || '0');
        const limit = Number(url.searchParams.get('limit') || '100');
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows.slice(skip, skip + limit)) });
        return;
      }
      const { activities } = request.postDataJSON() as { activities: FakeActivity[] };
      const results = activities.map(incoming => {
        const isTaken = incoming.guest_key && [...records].some(([uid, other]) => uid !== token
          && other.activities.some(({ id, guest_key }) => id === incoming.id && guest_key === incoming.guest_key));
        if (isTaken) return { id: incoming.id, status: 'rejected', activity: null };
        const existing = account.activities.find(({ id }) => id === incoming.id);
        if (existing?.outcome === 'graded') existing.outcome = incoming.outcome;
        if (existing?.outcome === 'saved' && incoming.outcome === 'discarded') existing.outcome = 'discarded';
        if (existing) return { id: incoming.id, status: 'duplicate', activity: existing };
        // en-CA formats dates as YYYY-MM-DD
        const local_date = new Intl.DateTimeFormat('en-CA', { timeZone: incoming.time_zone, year: 'numeric', month: '2-digit', day: '2-digit' })
          .format(new Date(incoming.occurred_at));
        const stored = { ...incoming, local_date };
        account.activities.push(stored);
        return { id: incoming.id, status: 'stored', activity: stored };
      });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results }) });
      return;
    }

    if (url.pathname.endsWith('/sessions') && request.method() === 'POST') {
      const incoming = request.postDataJSON() as Record<string, unknown>;
      if (incoming.client_session_id && account.discardedSessions.includes(String(incoming.client_session_id))) {
        await route.fulfill({ status: 409, body: 'discarded' });
        return;
      }
      let saved = (account.sessions as Array<Record<string, unknown>>).find(session =>
        incoming.client_session_id && session.client_session_id === incoming.client_session_id);
      if (!saved) {
        saved = {
          ...incoming,
          id: incoming.id || `saved-session-${account.sessions.length + 1}`,
          user_id: token
        };
        (account.sessions as Array<Record<string, unknown>>).push(saved);
      }
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(saved) });
      return;
    }

    const notationDelete = url.pathname.match(/\/notation-sessions\/([^/]+)$/);
    if (notationDelete && request.method() === 'DELETE') {
      const sessionId = decodeURIComponent(notationDelete[1]);
      const owned = account.notation.find(session => session.id === sessionId || session.client_session_id === sessionId);
      if (!owned) {
        const otherOwns = [...records.values()].some(other => other !== account
          && other.notation.some(session => session.id === sessionId || session.client_session_id === sessionId));
        await route.fulfill({ status: otherOwns ? 403 : 404, body: otherOwns ? 'forbidden' : 'missing' });
        return;
      }
      const key = owned.client_session_id || owned.id;
      if (!account.discardedNotation.includes(key)) account.discardedNotation.push(key);
      account.notation = account.notation.filter(session => session !== owned);
      await route.fulfill({ status: 204, body: '' });
      return;
    }

    const sessionDelete = url.pathname.match(/\/sessions\/([^/]+)$/);
    if (sessionDelete && request.method() === 'DELETE') {
      const sessionId = decodeURIComponent(sessionDelete[1]);
      const sessions = account.sessions as Array<Record<string, unknown>>;
      const owned = sessions.find(session => session.id === sessionId || session.client_session_id === sessionId);
      if (!owned) {
        const otherOwns = [...records.values()].some(other => other !== account
          && (other.sessions as Array<Record<string, unknown>>).some(session =>
            session.id === sessionId || session.client_session_id === sessionId));
        await route.fulfill({ status: otherOwns ? 403 : 404, body: otherOwns ? 'forbidden' : 'missing' });
        return;
      }
      const key = String(owned.client_session_id || owned.id);
      if (!account.discardedSessions.includes(key)) account.discardedSessions.push(key);
      account.sessions = sessions.filter(session => session !== owned);
      await route.fulfill({ status: 204, body: '' });
      return;
    }

    if (url.pathname.endsWith('/users/me/drill-feedback')) {
      if (request.method() === 'GET') {
        const live = account.feedback.filter(row => !row.deleted);
        const tombstones = account.feedback.filter(row => row.deleted);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items: live, tombstones })
        });
        return;
      }
      const { items } = request.postDataJSON() as { items: Array<Record<string, unknown>> };
      const results = items.map(incoming => {
        const existing = account.feedback.find(row =>
          row.source_kind === incoming.source_kind && row.source_id === incoming.source_id);
        if (!existing) {
          account.feedback.push({ ...incoming, deleted: Boolean(incoming.deleted) });
          return { source_kind: incoming.source_kind, source_id: incoming.source_id, status: 'stored', item: incoming };
        }
        if (existing.deleted && !incoming.deleted) {
          return { source_kind: incoming.source_kind, source_id: incoming.source_id, status: 'duplicate', item: existing };
        }
        Object.assign(existing, incoming);
        return { source_kind: incoming.source_kind, source_id: incoming.source_id, status: 'stored', item: existing };
      });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results }) });
      return;
    }

    if (url.pathname.endsWith('/sessions') && request.method() === 'GET') {
      if (account.sessionsStatus !== 200) {
        await route.fulfill({ status: account.sessionsStatus, body: 'unavailable' });
        return;
      }
      const live = (account.sessions as Array<Record<string, unknown>>).filter(session =>
        !account.discardedSessions.includes(String(session.client_session_id || session.id)));
      const limit = Number(url.searchParams.get('limit') || '100');
      const skip = Number(url.searchParams.get('skip') || '0');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(live.slice(skip, skip + limit))
      });
      return;
    }

    if (url.pathname.endsWith('/users/me/mail-preferences/unsubscribe') && request.method() === 'POST') {
      account.mail = {
        ...account.mail,
        welcome: false,
        reminder: false,
        recap: false,
        unsubscribed: true
      };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(account.mail) });
      return;
    }

    if (url.pathname.endsWith('/users/me/mail-preferences')) {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON() as { welcome?: boolean; reminder?: boolean; recap?: boolean; source?: string };
        if (!account.mail.unsubscribed) {
          account.mail = {
            ...account.mail,
            welcome: Boolean(body.welcome),
            reminder: Boolean(body.reminder),
            recap: Boolean(body.recap),
            consent_version: 'mail-v1',
            consent_source: body.source || 'settings',
            consent_at: new Date().toISOString()
          };
        }
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(account.mail) });
      return;
    }

    if (url.pathname.endsWith('/users/me/course-progress') && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(account.progress) });
      return;
    }

    if (url.pathname.endsWith('/users/me/course-progress') && request.method() === 'PUT') {
      const incoming = request.postDataJSON() as AccountRecord['progress'];
      account.progress = mergeProgress(account.progress, incoming);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(account.progress) });
      return;
    }

    if (url.pathname.endsWith('/stats/population')) {
      await route.fulfill({ status: 503, body: 'unavailable' });
      return;
    }

    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  };

  await target.route('**/api/v1/**', handleApi);
  await target.route('http://localhost:8000/api/v1/**', handleApi);

  return {
    delayNotation: (uid, ms) => delays.set(uid, ms),
    setNotationStatus: (uid: string, status: number) => {
      const account = records.get(uid);
      if (account) account.notationStatus = status;
    },
    backend
  };
}

export async function signIn(page: Page, user: FakeUser): Promise<void> {
  await page.waitForFunction(() => typeof (window as unknown as { __pwSignIn?: unknown }).__pwSignIn === 'function');
  await page.evaluate((next) => {
    (window as unknown as { __pwSignIn: (user: FakeUser) => void }).__pwSignIn(next);
  }, user);
}

export async function signOut(page: Page): Promise<void> {
  await page.waitForFunction(() => typeof (window as unknown as { __pwSignOut?: unknown }).__pwSignOut === 'function');
  await page.evaluate(() => {
    (window as unknown as { __pwSignOut: () => void }).__pwSignOut();
  });
}
