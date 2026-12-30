import { expect, test, type Page } from '@playwright/test';

const ALL_DRILLS = [
  'FLASH_PAIRS',
  'EDGE_NOTATION_DRILL',
  'CORNER_NOTATION_DRILL',
  'EDGE_TRACING_DRILL',
  'CORNER_TRACING_DRILL',
  'EDGE_MEMORIZATION',
  'CORNER_MEMORIZATION',
  'ALGORITHM_DRILL',
  'LETTER_EXECUTION',
  'BLIND_SEQUENCE'
] as const;

const SMART_DRILLS = ['ALGORITHM_DRILL', 'LETTER_EXECUTION', 'BLIND_SEQUENCE'] as const;
const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

test.use({ timezoneId: 'America/New_York' });

async function gradeShortEdgeSet(page: Page): Promise<void> {
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
  await page.locator('#start-btn').click();
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

async function installMockCube(page: Page, options: { failConnect?: boolean; unsupported?: boolean } = {}): Promise<void> {
  await page.addInitScript(({ failConnect, unsupported, solved }) => {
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

    const state = {
      facelets: solved,
      connected: false,
      requestDeviceCalls: 0
    };
    (window as unknown as { __cube: typeof state; __disconnectCube: () => void }).__cube = state;

    if (unsupported) {
      Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: undefined });
      return;
    }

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
          const payload = faceletsToGoCubeState(state.facelets);
          const packet = frame(2, [...payload]);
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
        if (failConnect) throw new Error('Connection failed');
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
    const device = new EventTarget() as EventTarget & {
      name: string;
      gatt: typeof gatt;
    };
    device.name = 'GoCube_TEST';
    device.gatt = gatt;

    (window as unknown as { __disconnectCube: () => void }).__disconnectCube = () => gatt.disconnect();

    Object.defineProperty(navigator, 'bluetooth', {
      configurable: true,
      value: {
        async requestDevice() {
          state.requestDeviceCalls += 1;
          if (failConnect) throw new Error('No cube chosen');
          return device;
        }
      }
    });
  }, { failConnect: Boolean(options.failConnect), unsupported: Boolean(options.unsupported), solved: SOLVED });
}

async function startCounts(page: Page): Promise<number> {
  return page.evaluate(() => (window.dataLayer || []).filter(item => {
    const row = Array.from(item as unknown[]);
    return row[0] === 'event' && row[1] === 'training_session_start';
  }).length);
}

async function expectVisiblePractice(page: Page): Promise<void> {
  await expect(page.locator('#notation-screen:not(.hidden), #session-screen:not(.hidden), #tracing-screen:not(.hidden)')).toHaveCount(1);
}

async function expectDailyPlanVisible(page: Page): Promise<void> {
  await expect(page.locator('#plan-view')).toBeVisible();
  await expect(page.locator('#daily-plan-full')).toBeVisible();
  await expect(page.locator('#daily-plan-full')).toContainText(/Today’s practice|Today's practice/);
}

async function answerReviewUntilResults(page: Page): Promise<void> {
  for (let step = 0; step < 20; step++) {
    if (await page.locator('#notation-results-screen').evaluate(node => !node.classList.contains('hidden'))) return;
    await expect(page.locator('#notation-input')).toBeVisible();
    await page.locator('#notation-input').fill('z');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

test('returning homepage starts the recommended drill in one activation', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('#home-daily-action')).toHaveText(/Start daily drill|Start sticker review/);
  await expect(page.locator('#home-daily-action')).toHaveAttribute('href', /drill\?(drill|review)=/);
  await page.locator('#home-daily-action').click();
  await expectVisiblePractice(page);
  await expect(page.locator('#start-btn')).toBeHidden();
  await expect(page.locator('#setup-screen')).toHaveClass(/hidden/);
  expect(page.url()).not.toMatch(/intro\.html|lesson=/);
});

test('guest Daily drill preview keeps one Start button and does not begin on load', async ({ page }) => {
  await page.goto('/');
  await page.locator('#home-try-daily').click();
  await expect(page).toHaveURL(/drill\?activity=daily-drill$/);
  await expect(page.locator('#daily-drill-view')).toBeVisible();
  await expect(page.locator('#daily-drill-start')).toHaveText('Start');
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
  await expect(page.locator('#session-screen')).toHaveClass(/hidden/);
  expect(await startCounts(page)).toBe(0);
  await page.locator('#main-navigation a[href="/drill?activity=daily-drill"]').click();
  await expect(page.locator('#main-navigation a[href="/drill?activity=daily-drill"]')).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(page.locator('#daily-drill-start')).toBeVisible();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
  await page.locator('#daily-drill-start').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await page.goBack();
  await expect(page.locator('#daily-drill-view')).toBeVisible();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
  await page.goForward();
  await expect(page.locator('#drill-configuration:not(.hidden), #daily-drill-view:not(.hidden), #notation-screen:not(.hidden)')).toHaveCount(1);
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
});

test('daily plan navigation, reload and back stay intact', async ({ page }) => {
  await page.goto('/drill?activity=daily-plan');
  await expectDailyPlanVisible(page);
  await page.reload();
  await expect(page).toHaveURL(/drill\?activity=daily-plan$/);
  await expectDailyPlanVisible(page);
  await page.locator('#drill-back').click();
  await expect(page).toHaveURL(/\/drill$/);
  await page.goBack();
  await expect(page).toHaveURL(/drill\?activity=daily-plan$/);
});

test('a shared drill link and a catalog choice still open setup, not a running session', async ({ page }) => {
  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect(page.locator('#pair-count')).toHaveValue('2');
  await expect(page.locator('#session-screen')).toHaveClass(/hidden/);
  expect(await startCounts(page)).toBe(0);
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5');
  await expect(page.locator('#pair-count')).toHaveValue('5');
  await expect(page.locator('#lesson-practice-bar')).toBeVisible();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
});

test('catalog recommendation never starts a lesson from a practice action', async ({ page }) => {
  await page.goto('/drill');
  await expect(page.getByRole('button', { name: 'Open Lesson 1', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open Lesson 1', exact: true }).click();
  await expect(page).toHaveURL(/intro\.html/);
});

test('a recommended sticker review launches from the homepage action', async ({ page }) => {
  test.setTimeout(60_000);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/drill?activity=sticker-review');
  await page.locator('#start-edge-review-btn').click();
  await expect(page.locator('#notation-counter')).toContainText('Piece 1 of');
  await answerReviewUntilResults(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await page.goto('/');
  await expect(page.locator('#home-daily-action')).toHaveText('Start sticker review');
  await expect(page.locator('#home-daily-action')).toHaveAttribute('href', /review=/);
  await page.locator('#home-daily-action').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#notation-counter')).toContainText('Piece 1 of');
});

test('duplicate taps do not start two sessions', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.goto('/');
  await page.locator('#home-daily-action').dblclick();
  await expectVisiblePractice(page);
  if (await page.locator('#notation-counter').isVisible()) {
    await expect(page.locator('#notation-counter')).toContainText('Piece 1 of');
  }
  expect(await startCounts(page)).toBeLessThanOrEqual(1);
});

test('the smart cube catalog group stays scannable without repeated device suffixes', async ({ page }) => {
  await page.goto('/drill');
  await page.locator('[data-drill-group="Smart cube"] summary').click();
  await expect(page.locator('[data-drill-choice="ALGORITHM_DRILL"]')).toHaveText('Algorithms');
  await expect(page.locator('[data-drill-choice="LETTER_EXECUTION"]')).toHaveText('Letter Execution');
  await expect(page.locator('[data-drill-choice="BLIND_SEQUENCE"]')).toHaveText('Blind Sequence');
  await expect(page.locator('[data-drill-group="Smart cube"]')).not.toContainText('(Smart Cube)');
});

test('Algorithms uses one setup screen with six default reps and no pre-setup start', async ({ page }) => {
  await installMockCube(page);
  await page.goto('/drill?drill=ALGORITHM_DRILL');
  await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#drill-configuration')).toBeHidden();
  await expect(page.locator('#start-btn')).toBeHidden();
  await expect(page.locator('#algorithm-choice option')).toHaveText(['Edge swap', 'Corner swap', 'Parity', 'All three in order']);
  await expect(page.locator('#smart-cube-count')).toHaveValue('6');
  await expect(page.locator('#algorithm-guide')).toBeVisible();
  await expect(page.locator('#smart-cube-body')).toContainText(/White up, green front/);
  await expect(page.locator('#smart-cube-status')).toContainText(/not connected|Cube not connected/i);
  await expect(page.getByRole('button', { name: 'Connect cube' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start practice' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __cube: { requestDeviceCalls: number } }).__cube.requestDeviceCalls)).toBe(0);
  await page.locator('#algorithm-choice').selectOption('Parity');
  await page.locator('#algorithm-guide').check();
  await page.locator('#smart-cube-count').fill('4');
  await page.getByRole('button', { name: 'Connect cube' }).click();
  await expect(page.locator('#smart-cube-status')).toHaveText('Cube connected');
  await expect(page.getByRole('button', { name: 'Start practice' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible();
  await expect(page.locator('#algorithm-choice')).toHaveValue('Parity');
  await expect(page.locator('#algorithm-guide')).toBeChecked();
  await expect(page.locator('#smart-cube-count')).toHaveValue('4');
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.locator('#smart-cube-body')).toContainText('Rep 1 of 4');
  await expect(page.locator('#smart-cube-body')).toContainText('Parity');
});

test('Letter Execution and Blind Sequence keep piece choice and memo on one setup screen', async ({ page }) => {
  await installMockCube(page);
  await page.goto('/drill?drill=LETTER_EXECUTION&count=3');
  await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#start-btn')).toBeHidden();
  await expect(page.locator('#smart-cube-pieces')).toBeVisible();
  await expect(page.locator('#smart-cube-count')).toHaveValue('3');
  await page.locator('#smart-cube-pieces').selectOption('corners');
  await page.getByRole('button', { name: 'Connect cube' }).click();
  await expect(page.getByRole('button', { name: 'Start practice' })).toBeVisible();
  await expect(page.locator('#smart-cube-pieces')).toHaveValue('corners');
  await page.goto('/drill?drill=BLIND_SEQUENCE&count=2');
  await expect(page.locator('#smart-cube-pieces')).toBeVisible();
  await page.getByRole('button', { name: 'Connect cube' }).click();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.getByRole('button', { name: /Hide letters and execute/ })).toBeVisible();
});

test('unsupported browsers get setup guidance and connection failure keeps choices', async ({ page }) => {
  await installMockCube(page, { unsupported: true });
  await page.goto('/drill?drill=ALGORITHM_DRILL');
  await expect(page.locator('#smart-cube-status')).toContainText(/Chrome or Edge/);
  await expect(page.getByRole('button', { name: 'Connect cube' })).toHaveCount(0);
  await expect(page.locator('#smart-cube-body')).toContainText(/Chrome or Edge|Bluetooth/i);

  await installMockCube(page, { failConnect: true });
  await page.goto('/drill?drill=ALGORITHM_DRILL');
  await page.locator('#algorithm-choice').selectOption('Corner swap');
  await page.getByRole('button', { name: 'Connect cube' }).click();
  await expect(page.locator('#smart-cube-notice')).not.toHaveText('');
  await expect(page.locator('#algorithm-choice')).toHaveValue('Corner swap');
  await expect(page.getByRole('button', { name: 'Connect cube' })).toBeVisible();
});

test('all ten drills can start, cancel and restart without real hardware', async ({ page }) => {
  test.setTimeout(180_000);
  await installMockCube(page);
  for (const drill of ALL_DRILLS) {
    await page.goto(`/drill?drill=${drill}`);
    if ((SMART_DRILLS as readonly string[]).includes(drill)) {
      await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
      await page.getByRole('button', { name: 'Connect cube' }).click();
      await page.getByRole('button', { name: 'Start practice' }).click();
      if (drill === 'BLIND_SEQUENCE') {
        await page.getByRole('button', { name: /Hide letters and execute/ }).click();
      }
      page.once('dialog', dialog => dialog.accept());
      await page.locator('#smart-cube-cancel').click();
    } else {
      await page.locator('#start-btn').click();
      if (drill.includes('TRACING')) {
        await expect(page.locator('#tracing-screen')).not.toHaveClass(/hidden/);
        await page.locator('#back-to-menu').click();
      } else if (drill.includes('NOTATION')) {
        await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
        page.once('dialog', dialog => dialog.accept());
        await page.locator('#cancel-notation-btn').click();
      } else {
        await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
        page.once('dialog', dialog => dialog.accept());
        await page.locator('#session-screen').getByRole('button', { name: 'Cancel', exact: true }).click();
      }
    }
    await expect(page.locator('#setup-screen')).toBeVisible();
    await expect(page.locator('#drill-catalog')).toBeVisible();
    await page.goto(`/drill?drill=${drill}`);
    if ((SMART_DRILLS as readonly string[]).includes(drill)) {
      await expect(page.getByRole('button', { name: /Connect cube|Start practice/ })).toBeVisible();
    } else {
      await expect(page.locator('#start-btn')).toBeVisible();
    }
  }
});

test('smart cube reconnect and repeated starts keep the chosen setup', async ({ page }) => {
  await installMockCube(page);
  await page.goto('/drill?drill=ALGORITHM_DRILL&count=2');
  await page.locator('#algorithm-choice').selectOption('Parity');
  await page.getByRole('button', { name: 'Connect cube' }).click();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.locator('#smart-cube-body')).toContainText('Rep 1 of 2');
  await page.evaluate(() => (window as unknown as { __disconnectCube: () => void }).__disconnectCube());
  await expect(page.getByRole('button', { name: 'Reconnect' })).toBeVisible();
  await page.getByRole('button', { name: 'Reconnect' }).click();
  await expect(page.locator('#smart-cube-status')).toHaveText('Cube connected');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#smart-cube-cancel').click();
  await page.goto('/drill?drill=ALGORITHM_DRILL&count=2');
  await expect(page.locator('#algorithm-choice')).toHaveValue('Edge swap');
  await page.getByRole('button', { name: /Connect cube|Start practice/ }).click();
  if (await page.getByRole('button', { name: 'Start practice' }).count()) {
    await page.getByRole('button', { name: 'Start practice' }).click();
  }
  await expect(page.locator('#smart-cube-body')).toContainText('Rep 1 of 2');
});
