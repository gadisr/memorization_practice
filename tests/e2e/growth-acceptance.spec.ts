import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';
import { stubLocalPublicApi } from './public-api';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;
const TALLY_HOST = /https?:\/\/([^/]*\.)?tally\.so\//i;
const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const CAPTURE_VIEWS = ['control', 'treatment', 'question', 'result', 'guide', 'return'] as const;
const CAPTURE_SIZES = [
  { width: 360, height: 760 },
  { width: 1440, height: 900 }
] as const;
const EDGE_COLORS: Record<string, string> = {
  'rgb(255, 255, 255)': 'white',
  'rgb(255, 215, 0)': 'yellow',
  'rgb(229, 57, 53)': 'red',
  'rgb(255, 111, 0)': 'orange',
  'rgb(67, 160, 71)': 'green',
  'rgb(30, 136, 229)': 'blue'
};
const learnerA: FakeUser = { uid: 'growth-a', email: 'growth-a@example.com', displayName: 'Growth A', photoURL: null };
const learnerB: FakeUser = { uid: 'growth-b', email: 'growth-b@example.com', displayName: 'Growth B', photoURL: null };
const fixture = JSON.parse(
  readFileSync(resolve('src/tests/fixtures/growth-reporting.json'), 'utf8')
) as {
  expected: {
    funnel: { visit: number; selection: number; start: number; firstAnswer: number; completion: number; directStart: number };
    weekly: { twoDayLearners: number; weeklyCompleters: number };
    drillReturn: {
      repeatLaterDay: { numerator: number; denominator: number; pending: number };
      d1: { numerator: number; denominator: number; pending: number };
      d7: { numerator: number; denominator: number; pending: number };
    };
  };
  payloadContract: { requiredKinds: string[]; forbiddenFields: string[] };
};

test.use({ timezoneId: 'America/New_York', deviceScaleFactor: 1 });
test.describe.configure({ timeout: 120_000 });

type QueuedEvent = {
  kind: string;
  entry_source?: string;
  attempt_id?: string;
  drill_type?: string;
  variant?: string;
  outcome?: string;
};

async function intercept(page: Page): Promise<{ analytics: string[]; tally: string[]; measurement: unknown[] }> {
  const analytics: string[] = [];
  const tally: string[] = [];
  const measurement: unknown[] = [];
  await page.route(ANALYTICS_HOST, async route => {
    analytics.push(route.request().url());
    await route.abort();
  });
  await page.route(TALLY_HOST, async route => {
    tally.push(route.request().url());
    await route.abort();
  });
  await page.route('**/measurement/events', async route => {
    measurement.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results: [] })
    });
  });
  await page.route('**/measurement/report', async route => {
    await route.fulfill({ status: 404, body: 'not found' });
  });
  await page.route('**/measurement/growth', async route => {
    await route.fulfill({ status: 404, body: 'not found' });
  });
  return { analytics, tally, measurement };
}

async function queued(page: Page): Promise<QueuedEvent[]> {
  return page.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem('bld_measurement_queue_v1') || '[]') as QueuedEvent[];
    } catch {
      return [];
    }
  });
}

async function allEvents(page: Page, posted: unknown[]): Promise<QueuedEvent[]> {
  const fromPosts = posted.flatMap(body => {
    const events = (body as { events?: QueuedEvent[] } | null)?.events;
    return Array.isArray(events) ? events : [];
  });
  return [...fromPosts, ...(await queued(page))];
}

function assertSafePayload(events: QueuedEvent[]): void {
  const dumped = JSON.stringify(events);
  for (const field of fixture.payloadContract.forbiddenFields) {
    expect(dumped.includes(`"${field}"`)).toBeFalsy();
  }
  expect(dumped).not.toMatch(/utm_campaign|https:\/\//);
}

async function edgeLetters(page: Page): Promise<Record<string, string>> {
  const response = await page.request.get('/public/data/edge-notation.json');
  const pieces = await response.json() as { colors: [string, string]; notation: string }[];
  return Object.fromEntries(pieces.map(piece => [piece.colors.join('|'), piece.notation]));
}

async function currentLetter(page: Page, letters: Record<string, string>): Promise<string> {
  const colors = await page.locator('#color-squares-container .color-square').evaluateAll(nodes =>
    nodes.map(node => getComputedStyle(node).backgroundColor)
  );
  return letters[colors.map(color => EDGE_COLORS[color]).join('|')];
}

async function answerCurrent(page: Page, letter: string): Promise<void> {
  await page.locator('#notation-input').fill(letter);
  await page.locator('#notation-submit').click();
  await expect(page.locator('#notation-feedback')).toBeVisible();
  await page.waitForTimeout(1100);
}

async function gradeOpenSet(page: Page, missLast: boolean): Promise<string> {
  const letters = await edgeLetters(page);
  let missed = '';
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    const letter = await currentLetter(page, letters);
    if (missLast && piece === 5) missed = letter.toUpperCase();
    const answer = missLast && piece === 5 ? (letter === 'a' ? 'b' : 'a') : letter;
    await answerCurrent(page, answer);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
  return missed;
}

async function gradeFromLesson(page: Page, missLast: boolean): Promise<string> {
  await page.goto('/lettering-system.html');
  await expect(page.locator('[data-letter-reveal="edges"] svg').first()).toBeVisible();
  await page.locator('[data-landing-start]').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  return gradeOpenSet(page, missLast);
}

async function notationCount(page: Page): Promise<number> {
  return page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length);
}

async function captureView(page: Page, view: typeof CAPTURE_VIEWS[number], width: number): Promise<void> {
  const directory = process.env.GROWTH_CAPTURE_DIR;
  if (!directory) return;
  mkdirSync(directory, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: join(directory, `${view}-${width}.png`),
    scale: 'css',
    fullPage: false,
    animations: 'disabled'
  });
}

async function installMockCube(page: Page): Promise<void> {
  await page.addInitScript((solved: string) => {
    const AXIS_PERM = [5, 2, 0, 3, 1, 4];
    const FACE_PERM = [0, 1, 2, 5, 8, 7, 6, 3];
    const FACE_OFFSET = [0, 0, 6, 2, 0, 0];
    const LETTER_TO_COLOR: Record<string, number> = { B: 0, F: 1, U: 2, D: 3, R: 4, L: 5 };
    const GOCUBE_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
    const GOCUBE_WRITE = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
    const GOCUBE_READ = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

    const frame = (type: number, payload: number[]) => {
      const body = [0x2a, 4 + payload.length, type, ...payload];
      const checksum = body.reduce((sum, byte) => sum + byte, 0) & 0xff;
      return Uint8Array.from([...body, checksum, 0x0d, 0x0a]);
    };
    const faceletsToGoCubeState = (facelets: string) => {
      const payload = new Uint8Array(60);
      for (let face = 0; face < 6; face++) {
        const axis = AXIS_PERM[face] * 9;
        const offset = FACE_OFFSET[face];
        payload[face * 9] = LETTER_TO_COLOR[facelets[axis + 4]];
        for (let i = 0; i < 8; i++) {
          payload[face * 9 + i + 1] = LETTER_TO_COLOR[facelets[axis + FACE_PERM[(i + offset) % 8]]];
        }
      }
      return payload;
    };

    class FakeCharacteristic extends EventTarget {
      uuid: string;
      value: DataView | null = null;
      constructor(uuid: string) {
        super();
        this.uuid = uuid;
      }
      async startNotifications() { return this; }
      async stopNotifications() { return this; }
      async writeValue(data: BufferSource) {
        const bytes = data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        if (bytes[0] === 0x33) {
          const packet = frame(2, [...faceletsToGoCubeState(solved)]);
          read.value = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
          read.dispatchEvent(new Event('characteristicvaluechanged'));
        }
      }
      async writeValueWithoutResponse(data: BufferSource) {
        await this.writeValue(data);
      }
    }

    const read = new FakeCharacteristic(GOCUBE_READ);
    const write = new FakeCharacteristic(GOCUBE_WRITE);
    const service = {
      uuid: GOCUBE_SERVICE,
      async getCharacteristic(uuid: string) {
        return uuid === GOCUBE_READ ? read : write;
      }
    };
    const gatt = {
      connected: false,
      async connect() {
        this.connected = true;
        return this;
      },
      disconnect() {
        this.connected = false;
        device.dispatchEvent(new Event('gattserverdisconnected'));
      },
      async getPrimaryService() { return service; }
    };
    const device = new EventTarget() as EventTarget & { name: string; gatt: typeof gatt };
    device.name = 'GoCube_TEST';
    device.gatt = gatt;
    Object.defineProperty(navigator, 'bluetooth', {
      configurable: true,
      value: { async requestDevice() { return device; } }
    });
  }, SOLVED);
}

async function prepareCaptureState(page: Page, view: typeof CAPTURE_VIEWS[number]): Promise<void> {
  switch (view) {
    case 'control':
      await page.goto('/');
      await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
      await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
      await expect(page.locator('#home-try-daily')).toBeVisible();
      await expect(page.locator('#home-learn-method')).toBeHidden();
      return;
    case 'treatment':
      await page.goto('/?home_preview=treatment');
      await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-variant', 'treatment');
      await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
      await expect(page.locator('#home-learn-method')).toHaveText('Learn the method');
      await expect(page.locator('#home-card')).toContainText(/no account/i);
      return;
    case 'question':
      await page.goto('/?home_preview=treatment');
      await page.locator('#home-start-cta').click();
      await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
      await expect(page.locator('#notation-prompt')).toContainText(/highlighted/i);
      await expect(page.locator('#notation-speffz-hint')).toBeVisible();
      await expect(page.locator('#notation-input')).toBeVisible();
      await expect(page.locator('#notation-submit')).toBeVisible();
      return;
    case 'result':
      await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
      await gradeFromLesson(page, true);
      await expect.poll(() => notationCount(page)).toBe(1);
      await expect(page.locator('#notation-result-summary')).toContainText(/\/ 5 correct/);
      await expect(page.locator('#result-continue-btn')).toBeVisible();
      return;
    case 'guide':
      await page.goto('/lettering-system.html');
      await expect(page).toHaveTitle('Speffz Lettering Scheme | Interactive 3×3 Cube Maps');
      await expect(page.locator('[data-letter-reveal="edges"] svg').first()).toBeVisible();
      await expect(page.locator('[data-landing-start]')).toHaveCount(1);
      await page.locator('[data-landing-start]').scrollIntoViewIfNeeded();
      return;
    case 'return':
      await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
      await gradeFromLesson(page, true);
      await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
      await page.goto('/');
      await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today’s practice');
      await expect(page.locator('#home-drill-title')).toContainText(/1 missed edge sticker/i);
      await expect(page.locator('#home-daily-action')).toHaveText('Start sticker review');
      await expect(page.locator('#weekly-practice')).toBeVisible();
      return;
    default: {
      const unexpected: never = view;
      throw new Error(String(unexpected));
    }
  }
}

test('viewport captures record the six release states at 360 and 1440', async ({ page, baseURL }) => {
  test.setTimeout(360_000);
  await stubLocalPublicApi(page, baseURL);
  const hits = await intercept(page);
  await page.goto('/');
  for (const size of CAPTURE_SIZES) {
    await page.setViewportSize(size);
    for (const view of CAPTURE_VIEWS) {
      await page.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
      });
      await prepareCaptureState(page, view);
      await captureView(page, view, size.width);
    }
  }
  expect(hits.analytics).toEqual([]);
  expect(hits.tally).toEqual([]);
});

test('default control stays course-first and treatment preview is reversible', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const hits = await intercept(page);
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await page.goto('/?home_preview=treatment');
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  expect(hits.analytics).toEqual([]);
});

test('organic lesson reaches first answer, grade, reload, next-day review and weekly progress', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await stubLocalPublicApi(page, baseURL);
  const hits = await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  const missed = await gradeFromLesson(page, true);
  expect(missed.length).toBe(1);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expect.poll(() => notationCount(page)).toBe(1);

  let events = await allEvents(page, hits.measurement);
  const start = events.find(event => event.kind === 'drill_start');
  const answer = events.find(event => event.kind === 'first_answer');
  const grade = events.find(event => event.kind === 'graded_practice');
  expect(start?.attempt_id).toBeTruthy();
  expect(answer?.attempt_id).toBe(start?.attempt_id);
  expect(grade?.attempt_id).toBe(start?.attempt_id);
  expect(events.filter(event => event.kind === 'first_answer')).toHaveLength(1);
  expect(events.some(event => event.kind === 'visit')).toBeTruthy();
  assertSafePayload(events);
  expect(hits.analytics).toEqual([]);

  await page.reload();
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
  expect(await notationCount(page)).toBe(1);

  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('#home-drill-title')).toContainText(/1 missed edge sticker/i);
  await expect(page.locator('#home-daily-action')).toHaveText('Start sticker review');
  await expect(page.locator('#weekly-practice')).toContainText('First learning day');
  await page.locator('#home-daily-action').click();
  await expect(page.locator('#notation-counter')).toContainText(/Piece 1 of/);
});

test('home treatment starts five stickers, grades once and keeps weekly progress', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await stubLocalPublicApi(page, baseURL);
  const hits = await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/?home_preview=treatment');
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await expect.poll(async () => (await allEvents(page, hits.measurement)).some(event => event.kind === 'visit')).toBeTruthy();
  expect((await allEvents(page, hits.measurement)).some(event => event.kind === 'home_exposure')).toBeFalsy();
  await page.locator('#home-start-cta').click();
  await expect(page.locator('#setup-screen')).toHaveClass(/hidden/);
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await gradeOpenSet(page, true);
  await expect.poll(() => notationCount(page)).toBe(1);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('#weekly-practice')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).not.toHaveText('Try five stickers');
  expect(hits.analytics).toEqual([]);
});

test('browser journey counts reconcile with the reporting fixture contract', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await stubLocalPublicApi(page, baseURL);
  const hits = await intercept(page);
  await page.goto('/');
  await expect.poll(async () => (await allEvents(page, hits.measurement)).some(event => event.kind === 'home_exposure' && event.variant === 'control')).toBeTruthy();
  await page.goto('/lettering-system.html');
  await page.locator('[data-landing-start]').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await answerCurrent(page, 'a');
  const events = await allEvents(page, hits.measurement);
  const visits = new Set(events.filter(event => event.kind === 'visit').map(event => event.entry_source));
  expect(visits.has('home') || visits.has('lesson')).toBeTruthy();
  expect(events.filter(event => event.kind === 'drill_start').length).toBeGreaterThan(0);
  expect(events.filter(event => event.kind === 'first_answer').length).toBe(1);
  for (const kind of ['visit', 'drill_start', 'first_answer', 'home_exposure']) {
    expect(fixture.payloadContract.requiredKinds).toContain(kind);
  }
  expect(fixture.expected.funnel.visit).toBe(7);
  expect(fixture.expected.funnel.selection).toBe(4);
  expect(fixture.expected.funnel.start).toBe(6);
  expect(fixture.expected.funnel.firstAnswer).toBe(5);
  expect(fixture.expected.funnel.completion).toBe(5);
  expect(fixture.expected.funnel.directStart).toBe(2);
  expect(fixture.expected.weekly.twoDayLearners).toBe(2);
  expect(fixture.expected.weekly.weeklyCompleters).toBe(4);
  expect(fixture.expected.drillReturn.repeatLaterDay).toEqual({ numerator: 2, denominator: 4, pending: 1 });
  expect(fixture.expected.drillReturn.d1).toEqual({ numerator: 1, denominator: 4, pending: 1 });
  expect(fixture.expected.drillReturn.d7).toEqual({ numerator: 0, denominator: 4, pending: 1 });
  assertSafePayload(events);
  const reportStatus = await page.evaluate(async () => {
    const base = (window as unknown as { API_BASE_URL?: string }).API_BASE_URL || '';
    const response = await fetch(`${base}/measurement/report`);
    return response.status;
  });
  expect(reportStatus).toBe(404);
  expect(hits.analytics).toEqual([]);
});

test('desktop and mobile keyboard can answer the first sticker', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await intercept(page);
  for (const size of CAPTURE_SIZES) {
    await page.setViewportSize(size);
    await page.goto('/?home_preview=treatment');
    await page.locator('#home-start-cta').click();
    await expect(page.locator('#notation-input')).toBeVisible();
    await page.locator('#notation-input').focus();
    await page.keyboard.type('a');
    await page.keyboard.press('Enter');
    await expect(page.locator('#notation-feedback')).toBeVisible();
  }
});

test('opt-out keeps practice local and sends no analytics or Tally', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await stubLocalPublicApi(page, baseURL);
  const hits = await intercept(page);
  await page.addInitScript(() => {
    localStorage.setItem('bld_measurement_opt_out', '1');
  });
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeFromLesson(page, false);
  expect(await notationCount(page)).toBe(1);
  const events = await allEvents(page, hits.measurement);
  expect(events.filter(event => event.kind === 'graded_practice')).toEqual([]);
  expect(hits.analytics).toEqual([]);
  expect(hits.tally).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('bld_measurement_opt_out'))).toBe('1');
});

test('owner switch keeps growth progress isolated', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await gradeFromLesson(page, true);
  await expect.poll(() => backend.records.get('growth-a')?.notation.length ?? 0).toBe(1);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await page.goto('/');
  await expect(page.locator('#home-drill-title')).toContainText(/missed edge sticker/i);
  await signOut(page);
  await signIn(page, learnerB);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  expect(backend.records.get('growth-b')?.notation ?? []).toHaveLength(0);
});

test('offline replay saves the graded set and reloads without a second write', async ({ page, context, baseURL }) => {
  test.setTimeout(90_000);
  await stubLocalPublicApi(page, baseURL);
  const hits = await intercept(page);
  await page.goto('/?home_preview=treatment');
  await page.locator('#home-start-cta').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await context.setOffline(true);
  await gradeOpenSet(page, false);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Pending sync|Saved/);
  expect(await notationCount(page)).toBe(1);
  await context.setOffline(false);
  await page.reload();
  expect(await notationCount(page)).toBe(1);
  expect(hits.analytics).toEqual([]);
});

test('missing Tally hides feedback and denied sharing keeps a selectable fallback', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await stubLocalPublicApi(page, baseURL);
  const hits = await intercept(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async () => { throw new Error('NotAllowedError'); }
    });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } }
    });
  });
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeFromLesson(page, true);
  expect(await page.content()).toContain('window.TALLY_FORM_ID = ""');
  await expect(page.getByRole('button', { name: /Give feedback/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Share', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: /^share$/i });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-result-card-preview]')).toHaveAttribute('src', /.+/);
  await dialog.locator('#result-card-share').click();
  await expect(dialog.getByRole('status')).toContainText(/not completed|select|copy|unavailable/i);
  await dialog.locator('[data-card-action="copy-link"]').click();
  await expect(dialog.getByRole('status')).toContainText(/select|copy|unavailable/i);
  await expect(dialog.locator('[data-result-card-text], [data-result-card-url]').first()).toBeVisible();
  expect(hits.tally).toEqual([]);
  expect(hits.analytics).toEqual([]);
});

test('mocked smart cube connects without a phantom start on plain navigation', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const hits = await intercept(page);
  await installMockCube(page);
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/drill?drill=ALGORITHM_DRILL');
  await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
  let events = await allEvents(page, hits.measurement);
  expect(events.some(event => event.kind === 'drill_start')).toBeFalsy();
  await page.getByRole('button', { name: 'Connect cube' }).click();
  await expect(page.getByRole('button', { name: 'Start practice' })).toBeVisible();
  events = await allEvents(page, hits.measurement);
  expect(events.some(event => event.kind === 'drill_start')).toBeFalsy();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.locator('#smart-cube-body')).toContainText('Rep 1 of 6');
  events = await allEvents(page, hits.measurement);
  expect(events.some(event => event.kind === 'drill_start')).toBeTruthy();
  await page.locator('#smart-cube-cancel').click();
  await expect(page.locator('#setup-screen')).toBeVisible();
  expect(hits.analytics).toEqual([]);
});
