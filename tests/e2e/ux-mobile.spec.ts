import { expect, test, type Locator, type Page } from '@playwright/test';

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

test.use({ timezoneId: 'America/New_York' });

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

    const state = { facelets: solved, connected: false };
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
          const packet = frame(2, [...faceletsToGoCubeState(state.facelets)]);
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
        state.connected = true;
        return this;
      },
      disconnect() {
        this.connected = false;
        state.connected = false;
        device.dispatchEvent(new Event('gattserverdisconnected'));
      },
      async getPrimaryService() { return service; }
    };
    const device = new EventTarget() as EventTarget & { name: string; gatt: typeof gatt };
    device.name = 'GoCube_TEST';
    device.gatt = gatt;

    Object.defineProperty(navigator, 'bluetooth', {
      configurable: true,
      value: {
        async requestDevice() {
          return device;
        }
      }
    });
  }, SOLVED);
}

async function boxOf(locator: Locator): Promise<ViewportBox> {
  const box = await locator.boundingBox();
  expect(box, `missing box for ${await locator.evaluate(node => (node as HTMLElement).id || node.tagName)}`).toBeTruthy();
  return box!;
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

async function assertTogether(page: Page, items: Array<[Locator, string]>): Promise<void> {
  for (const [locator, label] of items) {
    await assertMeasuredInViewport(page, locator, label);
  }
}

async function notationControls(page: Page): Promise<Array<[Locator, string]>> {
  return [
    [page.locator('#notation-counter'), 'counter'],
    [page.locator('#cancel-notation-btn'), 'cancel'],
    [page.locator('#notation-prompt'), 'prompt'],
    [page.locator('#color-squares-container .color-main'), 'target'],
    [page.locator('#notation-sticker-hint'), 'hint'],
    [page.locator('#notation-speffz-hint'), 'speffz hint'],
    [page.locator('#notation-input'), 'input'],
    [page.locator('#notation-submit'), 'submit']
  ];
}

async function startGuestFirstSet(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('#home-try-daily').click();
  await expect(page).toHaveURL(/drill\?activity=daily-drill$/);
  await page.locator('#daily-drill-start').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
}

async function expectPracticeChrome(page: Page): Promise<void> {
  await expect(page.locator('html')).toHaveClass(/practice-active/);
  await expect(page.locator('#main-footer')).toBeHidden();
  await expect(page.locator('#main-navigation')).toBeVisible();
}

async function expectRestoredChrome(page: Page): Promise<void> {
  await expect(page.locator('html')).not.toHaveClass(/practice-active/);
  await expect(page.locator('#main-footer')).toBeVisible();
  await expect(page.locator('#main-navigation')).toBeVisible();
  await expect(page.locator('#main-footer a[href="/privacy.html"]')).toBeVisible();
}

async function pageCanScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const body = document.body;
    const overflowY = getComputedStyle(body).overflowY;
    const htmlOverflowY = getComputedStyle(root).overflowY;
    if (overflowY === 'hidden' || htmlOverflowY === 'hidden') return false;
    window.scrollTo(0, 40);
    const moved = window.scrollY > 0 || root.scrollHeight <= window.innerHeight + 1;
    window.scrollTo(0, 0);
    return moved || root.scrollHeight <= window.innerHeight + 1;
  });
}

test('viewport policy keeps zoom and scrolling available', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/');
  const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
  expect(viewport).toMatch(/width=device-width/);
  expect(viewport).not.toMatch(/user-scalable\s*=\s*no/i);
  expect(viewport).not.toMatch(/maximum-scale\s*=\s*1(\.0)?/i);
  await startGuestFirstSet(page);
  await expectPracticeChrome(page);
  expect(await pageCanScroll(page)).toBe(true);
});

test('360x760 guest first set keeps question, counter and Cancel visible after focus', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await startGuestFirstSet(page);
  await expect(page.locator('#notation-input')).toBeFocused();
  await expectPracticeChrome(page);
  await assertTogether(page, await notationControls(page));
  const asked = page.locator('#color-squares-container .color-main');
  const other = page.locator('#color-squares-container .color-additional');
  await expect(asked).toHaveAttribute('aria-label', /asked/i);
  const borders = await page.evaluate(() => {
    const main = document.querySelector('#color-squares-container .color-main') as HTMLElement;
    const extra = document.querySelector('#color-squares-container .color-additional') as HTMLElement;
    return {
      main: Number.parseFloat(getComputedStyle(main).borderTopWidth),
      extra: Number.parseFloat(getComputedStyle(extra).borderTopWidth)
    };
  });
  expect(borders.main).toBeGreaterThan(borders.extra);
  await expect(page.locator('#notation-sticker-hint')).toContainText(/thicker border|highlighted/i);
  await expect(other).toBeVisible();
});

test('wrong answers, hint expansion and five-item progression keep measured controls', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 360, height: 760 });
  await startGuestFirstSet(page);
  await page.locator('#notation-input').fill('z');
  await page.locator('#notation-submit').click();
  await expect(page.locator('#notation-feedback')).toBeVisible();
  await expect(page.locator('#notation-feedback')).toContainText(/incorrect|wrong|correct letter/i);
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await page.locator('#notation-speffz-hint summary').click();
  await expect(page.locator('#notation-speffz-hint')).toHaveAttribute('open', '');
  await assertMeasuredInViewport(page, page.locator('#notation-input'), 'input after hint');
  await assertMeasuredInViewport(page, page.locator('#notation-submit'), 'submit after hint');
  await assertMeasuredInViewport(page, page.locator('#cancel-notation-btn'), 'cancel after hint');
  await page.waitForTimeout(1100);

  for (let piece = 2; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await expect(page.locator('#notation-input')).toBeFocused();
    await assertTogether(page, await notationControls(page));
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }

  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
  await expectRestoredChrome(page);
  const heading = page.locator('#notation-results-screen h2').first();
  await assertMeasuredInViewport(page, heading, 'results heading');
  const scrollY = await page.evaluate(() => window.scrollY);
  expect(scrollY).toBeLessThan(24);
});

test('cancellation, re-entry, back and route exit restore chrome', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await startGuestFirstSet(page);
  await expectPracticeChrome(page);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#cancel-notation-btn').click();
  await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
  await expectRestoredChrome(page);

  await startGuestFirstSet(page);
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await expectPracticeChrome(page);
  await page.goBack();
  await expect(page.locator('#daily-drill-view')).toBeVisible();
  await expectRestoredChrome(page);

  await page.locator('#daily-drill-start').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  await page.locator('#main-navigation .nav-logo').click();
  await expect(page.locator('#home-dashboard-screen')).not.toHaveClass(/hidden/);
  await expectRestoredChrome(page);
});

test('320px width and landscape keep the active notation controls reachable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await startGuestFirstSet(page);
  await expect(page.locator('#notation-input')).toBeFocused();
  await assertTogether(page, [
    [page.locator('#notation-counter'), 'counter'],
    [page.locator('#cancel-notation-btn'), 'cancel'],
    [page.locator('#notation-prompt'), 'prompt'],
    [page.locator('#notation-input'), 'input'],
    [page.locator('#notation-submit'), 'submit']
  ]);
  await expect(page.locator('#color-squares-container .color-main')).toBeVisible();

  await page.setViewportSize({ width: 760, height: 360 });
  await assertTogether(page, [
    [page.locator('#notation-counter'), 'landscape counter'],
    [page.locator('#cancel-notation-btn'), 'landscape cancel'],
    [page.locator('#notation-input'), 'landscape input'],
    [page.locator('#notation-submit'), 'landscape submit']
  ]);
  await expect(page.locator('#notation-prompt')).toBeVisible();
});

test('a reduced viewport keeps the input visible without trapping scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await startGuestFirstSet(page);
  await page.setViewportSize({ width: 360, height: 380 });
  await page.locator('#notation-input').focus();
  await assertMeasuredInViewport(page, page.locator('#notation-input'), 'input under reduced viewport');
  await expect(page.locator('#notation-prompt')).toBeVisible();
  await expect(page.locator('#cancel-notation-btn')).toBeVisible();
  expect(await pageCanScroll(page)).toBe(true);
  const overflow = await page.evaluate(() => getComputedStyle(document.body).overflow);
  expect(overflow).not.toBe('hidden');
});

test('pairs, tracing, memorization and smart cube keep cancel and primary actions accessible', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 760 });

  await page.goto('/drill?drill=FLASH_PAIRS&count=4');
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  await expectPracticeChrome(page);
  await assertTogether(page, [
    [page.locator('#pair-counter'), 'pair counter'],
    [page.locator('#cancel-session-btn'), 'pair cancel'],
    [page.locator('#current-pair'), 'pair target'],
    [page.locator('#next-btn'), 'pair next']
  ]);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#cancel-session-btn').click();
  await expectRestoredChrome(page);

  await page.goto('/drill?drill=EDGE_TRACING_DRILL');
  await page.locator('#start-btn').click();
  await expect(page.locator('#tracing-sequence')).toBeVisible();
  await expectPracticeChrome(page);
  await assertTogether(page, [
    [page.locator('#back-to-menu'), 'tracing cancel'],
    [page.locator('#scramble-string'), 'scramble'],
    [page.locator('#tracing-sequence'), 'tracing input'],
    [page.locator('#submit-tracing'), 'tracing submit']
  ]);
  await page.locator('#tracing-sequence').fill('a b c');
  await page.locator('#submit-tracing').click();
  await expect(page.locator('#tracing-results')).toBeVisible();
  await expectRestoredChrome(page);
  await expect(page.locator('#tracing-result-summary')).toBeVisible();
  await expect(page.locator('#tracing-result-summary')).toContainText(/\/ 1 correct/);
  await expect(page.locator('#tracing-result-review')).toBeVisible();
  const tracingScroll = await page.evaluate(() => window.scrollY);
  expect(tracingScroll).toBeLessThan(40);

  await page.goto('/drill?drill=EDGE_MEMORIZATION&count=3');
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  await expectPracticeChrome(page);
  await assertTogether(page, [
    [page.locator('#session-screen .session-progress'), 'memo progress'],
    [page.locator('#cancel-btn'), 'memo cancel'],
    [page.locator('#color-squares-container .color-main'), 'memo target'],
    [page.locator('#next-btn'), 'memo next']
  ]);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#cancel-btn').click();
  await expectRestoredChrome(page);

  await installMockCube(page);
  await page.goto('/drill?drill=ALGORITHM_DRILL&count=2');
  await page.getByRole('button', { name: 'Connect cube' }).click();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.locator('#smart-cube-body')).toContainText('Rep 1 of 2');
  await expectPracticeChrome(page);
  await assertTogether(page, [
    [page.locator('#smart-cube-cancel'), 'cube cancel'],
    [page.locator('#smart-cube-body'), 'cube prompt'],
    [page.locator('#smart-cube-actions button').first(), 'cube action']
  ]);
});

test('desktop shortcuts, native field editing and dialog Escape stay intact', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
  await page.locator('#start-btn').click();
  await expect(page.locator('#notation-input')).toBeFocused();
  await page.locator('#notation-input').press('Enter');
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await page.locator('#notation-input').fill('a');
  await page.locator('#notation-input').press('Enter');
  await expect(page.locator('#notation-feedback')).toBeVisible();
  await page.waitForTimeout(1100);
  await expect(page.locator('#notation-counter')).toHaveText('Piece 2 of 5');

  await page.goto('/drill?drill=FLASH_PAIRS&count=3');
  await page.locator('#start-btn').click();
  await expect(page.locator('#pair-counter')).toHaveText('Pair 1 of 3');
  await page.locator('#next-btn').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#pair-counter')).toHaveText(/Pair 2 of 3/);

  await page.evaluate(() => {
    const dialog = document.createElement('dialog');
    dialog.id = 'ux-mobile-escape-dialog';
    dialog.innerHTML = '<button type="button" id="ux-mobile-escape-close">Close</button>';
    document.body.append(dialog);
    dialog.showModal();
    document.getElementById('ux-mobile-escape-close')?.addEventListener('click', () => dialog.close());
  });
  await expect(page.locator('#ux-mobile-escape-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#ux-mobile-escape-dialog')).toBeHidden();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
});
