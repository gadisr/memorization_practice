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
      notationWriteStatus: seed.notationWriteStatus ?? 200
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
      const limit = Number(url.searchParams.get('limit') || '100');
      const skip = Number(url.searchParams.get('skip') || '0');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(account.notation.slice(skip, skip + limit))
      });
      return;
    }

    if (url.pathname.endsWith('/notation-sessions') && request.method() === 'POST') {
      if (account.notationWriteStatus !== 200) {
        await route.fulfill({ status: account.notationWriteStatus, body: 'failed' });
        return;
      }
      const incoming = request.postDataJSON() as FakeNotationSession;
      account.notation.push({ ...incoming, id: incoming.id || `saved-${account.notation.length + 1}` });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(account.notation.at(-1)) });
      return;
    }

    if (url.pathname.endsWith('/sessions') && request.method() === 'GET') {
      if (account.sessionsStatus !== 200) {
        await route.fulfill({ status: account.sessionsStatus, body: 'unavailable' });
        return;
      }
      const limit = Number(url.searchParams.get('limit') || '100');
      const skip = Number(url.searchParams.get('skip') || '0');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(account.sessions.slice(skip, skip + limit))
      });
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
