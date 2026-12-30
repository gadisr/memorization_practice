import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';
import { stubLocalPublicApi } from './public-api';

const learnerA: FakeUser = {
  uid: 'accept-a',
  email: 'accept-a@example.com',
  displayName: 'Accept A',
  photoURL: null
};
const learnerB: FakeUser = {
  uid: 'accept-b',
  email: 'accept-b@example.com',
  displayName: 'Accept B',
  photoURL: null
};
const SHORT_EDGE_SET = '/drill?drill=EDGE_NOTATION_DRILL&count=5';
const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const CAPTURE_VIEWS = ['new-home', 'return-home', 'daily', 'algorithm', 'active', 'result', 'share', 'history'] as const;
const CAPTURE_SIZES = [
  { width: 360, height: 760 },
  { width: 1440, height: 900 }
] as const;
const GEOMETRY_VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 760 },
  { width: 390, height: 844 },
  { width: 760, height: 360 },
  { width: 1440, height: 900 }
] as const;

test.use({ timezoneId: 'America/New_York', deviceScaleFactor: 1 });
test.describe.configure({ timeout: 180_000 });

type ViewportBox = { x: number; y: number; width: number; height: number };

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

async function boxOf(locator: Locator): Promise<ViewportBox> {
  const box = await locator.boundingBox();
  expect(box, `missing box for ${await locator.evaluate(node => (node as HTMLElement).id || node.tagName)}`).toBeTruthy();
  return box!;
}

async function assertNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return {
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
      bodyScroll: document.body.scrollWidth,
      bodyClient: document.body.clientWidth
    };
  });
  expect(overflow.scrollWidth, 'html overflow').toBeLessThanOrEqual(overflow.clientWidth + 1);
  expect(overflow.bodyScroll, 'body overflow').toBeLessThanOrEqual(overflow.bodyClient + 1);
}

async function assertMeasuredInViewport(page: Page, locator: Locator, label: string): Promise<void> {
  await expect(locator, label).toBeVisible();
  const box = await boxOf(locator);
  const viewport = page.viewportSize();
  expect(viewport, 'viewport').toBeTruthy();
  expect(box.width, `${label} width`).toBeGreaterThan(0);
  expect(box.height, `${label} height`).toBeGreaterThan(0);
  expect(box.x, `${label} left`).toBeGreaterThanOrEqual(-1);
  expect(box.y, `${label} top`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${label} right`).toBeLessThanOrEqual(viewport!.width + 1);
  expect(box.y + box.height, `${label} bottom`).toBeLessThanOrEqual(viewport!.height + 1);
  const uncovered = await locator.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const x = Math.min(Math.max(rect.left + rect.width / 2, 1), window.innerWidth - 2);
    const y = Math.min(Math.max(rect.top + rect.height / 2, 1), window.innerHeight - 2);
    const hit = document.elementFromPoint(x, y);
    return Boolean(hit && (node === hit || node.contains(hit) || hit.contains(node)));
  });
  expect(uncovered, `${label} is covered`).toBe(true);
}

async function assertNotBehindStickyChrome(page: Page, locator: Locator, label: string): Promise<void> {
  await expect(locator, label).toBeVisible();
  const box = await boxOf(locator);
  const nav = await page.locator('#main-navigation').boundingBox();
  if (!nav) return;
  const overlaps = box.y < nav.y + nav.height - 1 && box.y + box.height > nav.y + 1;
  expect(overlaps, `${label} clipped behind sticky chrome`).toBe(false);
}

async function assertTouchTarget(locator: Locator, label: string): Promise<void> {
  const box = await boxOf(locator);
  expect(box.height, `${label} height`).toBeGreaterThanOrEqual(44);
  expect(box.width, `${label} width`).toBeGreaterThanOrEqual(44);
}

async function assertAccessibleName(locator: Locator, name: string | RegExp): Promise<void> {
  await expect(locator).toHaveAccessibleName(name);
}

async function contrastRatio(page: Page, locator: Locator): Promise<number> {
  return locator.evaluate(node => {
    const parse = (value: string): [number, number, number] => {
      const match = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
    };
    const luminance = ([r, g, b]: [number, number, number]) => {
      const channel = (value: number) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const style = getComputedStyle(node);
    const fg = luminance(parse(style.color));
    const bg = luminance(parse(style.backgroundColor));
    const lighter = Math.max(fg, bg);
    const darker = Math.min(fg, bg);
    return (lighter + 0.05) / (darker + 0.05);
  });
}

async function visiblePrimaryActions(page: Page, root: string): Promise<Locator[]> {
  const locators = page.locator(`${root} :is(a, button).btn-primary, ${root} :is(a, button).bg-primary`);
  const count = await locators.count();
  const visible: Locator[] = [];
  for (let index = 0; index < count; index++) {
    const item = locators.nth(index);
    if (await item.isVisible()) visible.push(item);
  }
  return visible;
}

async function assertOneDominantAction(page: Page, root: string): Promise<void> {
  const actions = await visiblePrimaryActions(page, root);
  expect(actions.length, `${root} dominant actions`).toBe(1);
}

async function gradeShortEdgeSet(page: Page, missLast = false): Promise<void> {
  await page.goto(SHORT_EDGE_SET);
  await page.locator('#start-btn').click();
  await expect(page.locator('#notation-input')).toBeFocused();
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await page.locator('#notation-input').fill(missLast && piece === 5 ? 'z' : 'a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

async function notationCount(page: Page): Promise<number> {
  return page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length);
}

async function captureView(page: Page, view: typeof CAPTURE_VIEWS[number], width: number): Promise<void> {
  const directory = process.env.UX_CAPTURE_DIR;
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

async function assertResultCompact(page: Page): Promise<void> {
  const summary = page.locator('#notation-result-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText(/\/ 5 correct/);
  await expect(summary).toContainText(/% accuracy/);
  await expect(page.locator('#result-continue-btn')).toBeVisible();
  await expect(page.locator('#notation-practice-again-btn')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Save & Continue' })).toHaveCount(0);
  await expect(page.locator('#notation-results-screen')).not.toContainText(/No practice history yet/i);
  const scoreCopies = await page.locator('#notation-results-screen').evaluate(node =>
    (node.textContent || '').split(/\d+\s*\/\s*5 correct/).length - 1
  );
  expect(scoreCopies).toBe(1);
}

async function prepareCaptureState(page: Page, view: typeof CAPTURE_VIEWS[number]): Promise<void> {
  switch (view) {
    case 'new-home':
      await page.goto('/');
      await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Learn to solve a Rubik’s Cube blindfolded');
      await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
      await assertNoHorizontalScroll(page);
      await assertMeasuredInViewport(page, page.locator('#home-start-cta'), 'new home primary');
      await assertNotBehindStickyChrome(page, page.locator('#home-start-cta'), 'new home primary');
      await assertOneDominantAction(page, '#home-card');
      await assertTouchTarget(page.locator('#home-start-cta'), 'Start the course');
      return;
    case 'daily':
      await page.goto('/drill?activity=daily-drill');
      await expect(page.locator('#daily-drill-view')).toBeVisible();
      await expect(page.locator('#daily-drill-start')).toHaveText('Start');
      await assertNoHorizontalScroll(page);
      await assertMeasuredInViewport(page, page.locator('#daily-drill-start'), 'daily start');
      await assertOneDominantAction(page, '#daily-drill-view');
      return;
    case 'algorithm':
      await installMockCube(page);
      await page.goto('/drill?drill=ALGORITHM_DRILL');
      await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
      await expect(page.locator('#algorithm-choice')).toBeVisible();
      await expect(page.locator('#smart-cube-count')).toHaveValue('6');
      await expect(page.getByRole('button', { name: 'Connect cube' })).toBeVisible();
      await expect(page.locator('#start-btn')).toBeHidden();
      await assertNoHorizontalScroll(page);
      await assertMeasuredInViewport(page, page.getByRole('button', { name: 'Connect cube' }), 'connect cube');
      return;
    case 'active':
      await page.goto('/');
      await page.locator('#home-try-daily').click();
      await page.locator('#daily-drill-start').click();
      await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
      await expect(page.locator('#notation-input')).toBeFocused();
      await assertNoHorizontalScroll(page);
      await assertMeasuredInViewport(page, page.locator('#notation-input'), 'active input');
      await assertMeasuredInViewport(page, page.locator('#notation-submit'), 'active submit');
      await assertMeasuredInViewport(page, page.locator('#cancel-notation-btn'), 'active cancel');
      return;
    case 'result':
      await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
      await gradeShortEdgeSet(page, true);
      await expect.poll(() => notationCount(page)).toBe(1);
      await assertResultCompact(page);
      await assertNoHorizontalScroll(page);
      await assertMeasuredInViewport(page, page.locator('#result-continue-btn'), 'result continue');
      await assertNotBehindStickyChrome(page, page.locator('#result-continue-btn'), 'result continue');
      await assertOneDominantAction(page, '#notation-results-screen');
      await assertTouchTarget(page.locator('#result-continue-btn'), 'Continue');
      return;
    case 'share':
      await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
      await gradeShortEdgeSet(page, true);
      await page.getByRole('button', { name: 'Share', exact: true }).first().click();
      const dialog = page.getByRole('dialog', { name: /^share$/i });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Close' })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Share my result' })).toBeVisible();
      await assertNoHorizontalScroll(page);
      await assertMeasuredInViewport(page, dialog.getByRole('button', { name: 'Close' }), 'share close');
      return;
    case 'history':
      await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
      await gradeShortEdgeSet(page, true);
      await page.goto('/stats');
      await expect(page.locator('#stats-sessions-tbody tr')).toHaveCount(1);
      await expect(page.locator('body')).not.toContainText(/No practice history yet/i);
      await assertNoHorizontalScroll(page);
      await assertNotBehindStickyChrome(page, page.locator('#stats-sessions-tbody tr').first(), 'history row');
      return;
    case 'return-home':
      await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
      await gradeShortEdgeSet(page, true);
      await page.goto('/');
      await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today’s practice');
      await expect(page.locator('#home-daily-action')).toBeVisible();
      await expect(page.locator('body')).not.toContainText(/No practice history yet/i);
      await assertNoHorizontalScroll(page);
      await assertMeasuredInViewport(page, page.locator('#home-daily-action'), 'return home primary');
      await assertNotBehindStickyChrome(page, page.locator('#home-daily-action'), 'return home primary');
      await assertOneDominantAction(page, '#home-card');
      return;
    default: {
      const unexpected: never = view;
      throw new Error(String(unexpected));
    }
  }
}

test('viewport captures record the eight release states at 360 and 1440', async ({ page, baseURL }) => {
  test.setTimeout(300_000);
  await stubLocalPublicApi(page, baseURL);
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
});

test('required viewports keep home, active practice and results free of overflow and clipping', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  for (const size of GEOMETRY_VIEWPORTS) {
    await page.setViewportSize(size);
    await page.goto('/');
    await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
    await assertNoHorizontalScroll(page);
    await assertMeasuredInViewport(page, page.locator('#home-start-cta'), `home CTA ${size.width}x${size.height}`);
    await assertTouchTarget(page.locator('#home-start-cta'), `home CTA ${size.width}`);
    expect(await contrastRatio(page, page.locator('#home-start-cta'))).toBeGreaterThanOrEqual(4.5);
    await assertAccessibleName(page.locator('#home-start-cta'), /Start the course/);

    await page.goto('/drill?activity=daily-drill');
    await page.locator('#daily-drill-start').click();
    await expect(page.locator('#notation-input')).toBeFocused();
    await assertNoHorizontalScroll(page);
    await assertMeasuredInViewport(page, page.locator('#notation-input'), `input ${size.width}x${size.height}`);
    await assertMeasuredInViewport(page, page.locator('#notation-submit'), `submit ${size.width}x${size.height}`);
    await assertMeasuredInViewport(page, page.locator('#cancel-notation-btn'), `cancel ${size.width}x${size.height}`);
  }
});

test('a guest can finish the home, daily drill, grade, undo, replay, history, review, share and lesson path', async ({ page, baseURL }) => {
  page.on('dialog', dialog => dialog.accept());
  await stubLocalPublicApi(page, baseURL);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.setViewportSize({ width: 360, height: 760 });

  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await page.locator('#home-try-daily').click();
  await expect(page).toHaveURL(/drill\?activity=daily-drill$/);
  await page.reload();
  await expect(page.locator('#daily-drill-start')).toBeVisible();
  await page.locator('#daily-drill-start').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  for (let piece = 1; piece <= 5; piece++) {
    await page.locator('#notation-input').fill(piece === 5 ? 'z' : 'a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await assertResultCompact(page);
  await expect(page.locator('#notation-result-summary')).toContainText(/missed/i);
  await expect.poll(() => notationCount(page)).toBe(1);

  await page.getByRole('button', { name: 'Share', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: /^share$/i });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-result-card-text]')).not.toHaveValue(/utm_/);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Share', exact: true }).first()).toBeFocused();

  await page.locator('#undo-result-btn').click();
  await expect.poll(() => notationCount(page)).toBe(0);
  await gradeShortEdgeSet(page, true);
  await expect.poll(() => notationCount(page)).toBe(1);
  await page.locator('#notation-practice-again-btn').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  for (let piece = 1; piece <= 5; piece++) {
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect.poll(() => notationCount(page)).toBe(2);

  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody tr')).toHaveCount(2);
  await page.goto('/drill?activity=daily-plan');
  await expect(page.locator('#daily-plan-full')).toBeVisible();
  await expect(page.locator('#daily-plan-full')).not.toContainText(/No practice history yet/i);
  await expect(page.locator('#daily-plan-full')).toContainText(/review|tomorrow|missed/i);

  await page.goto('/intro.html');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('link', { name: /2\. Letters|Next/i }).first().click();
  await expect(page).toHaveURL(/lettering-system\.html/);
});

test('a synthetic signed-in learner keeps one result across reload, review and account switch', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await gradeShortEdgeSet(page, true);
  await expect(page.locator('#result-save-status')).toContainText(/Saved|Pending sync|Saved on this device/);
  await expect.poll(() => backend.records.get('accept-a')?.notation.length ?? 0).toBe(1);
  await page.reload();
  await expect(page.locator('#notation-results-screen, #home-dashboard-screen, #stats-screen')).toHaveCount(3);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('body')).not.toContainText(/No practice history yet/i);
  await page.goto('/drill?activity=daily-plan');
  await expect(page.locator('#daily-plan-full')).not.toContainText(/No practice history yet/i);
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody tr')).toHaveCount(1);
  await signOut(page);
  await signIn(page, learnerB);
  await page.goto('/stats');
  await expect(page.locator('#stats-empty-state')).toBeVisible();
  expect(backend.records.get('accept-b')?.notation ?? []).toHaveLength(0);
});

test('direct visits, keyboard traversal, the responsive menu and mock Bluetooth stay usable', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await installMockCube(page);
  await page.setViewportSize({ width: 360, height: 760 });

  await page.goto('/stats');
  await expect(page.locator('#stats-empty-state')).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/stats$/);

  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toBeVisible();
  await page.keyboard.press('Tab');
  let reachedStart = false;
  for (let step = 0; step < 20; step++) {
    const id = await page.evaluate(() => document.activeElement?.id || '');
    if (id === 'home-start-cta') {
      reachedStart = true;
      break;
    }
    await page.keyboard.press('Tab');
  }
  expect(reachedStart).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/intro\.html/);

  await page.goto('/');
  await expect(page.locator('#mobile-menu-toggle')).toBeVisible();
  await assertTouchTarget(page.locator('#mobile-menu-toggle'), 'Menu');
  await page.locator('#mobile-menu-toggle').click();
  await expect(page.locator('#mobile-menu')).toHaveAttribute('data-open', '');
  await page.locator('#mobile-menu a[href="/stats"]').click();
  await expect(page).toHaveURL(/\/stats$/);
  await page.keyboard.press('Escape');

  await page.goto('/drill?drill=ALGORITHM_DRILL');
  await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
  await page.getByRole('button', { name: 'Connect cube' }).click();
  await expect(page.getByRole('button', { name: 'Start practice' })).toBeVisible();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.locator('#smart-cube-body')).toContainText('Rep 1 of 6');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#smart-cube-cancel').click();
  await expect(page.locator('#setup-screen')).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('#mobile-menu-toggle')).toBeHidden();
  await expect(page.locator('#mobile-menu')).toBeVisible();
  await assertMeasuredInViewport(page, page.locator('#home-daily-action'), 'desktop returning home CTA');
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await assertMeasuredInViewport(page, page.locator('#home-start-cta'), 'desktop home CTA');
});

test('staging-compatible routing and owner APIs stay relative without infrastructure changes', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const compose = readFileSync('docker-compose.yml', 'utf8');
  const nginx = readFileSync('nginx/nginx.conf', 'utf8');
  const dockerfile = readFileSync('frontend/Dockerfile', 'utf8');
  const serve = readFileSync('serve.py', 'utf8');
  expect(compose).toContain('API_BASE_URL: /api/v1');
  expect(compose).toContain('ALLOWED_ORIGINS');
  expect(nginx).toContain('location /api/');
  expect(nginx).toContain('proxy_pass http://backend');
  expect(dockerfile).toContain('API_BASE_URL=');
  expect(serve).toContain('API_BASE_URL');
  await page.goto('/');
  await expect(page.locator('#home-card')).toBeVisible();
  for (const path of ['/drill', '/stats', '/tutorials', '/settings', '/drill?activity=daily-drill', '/intro.html']) {
    const response = await page.goto(path);
    expect(response?.ok() || response?.status() === 304).toBeTruthy();
  }
});
