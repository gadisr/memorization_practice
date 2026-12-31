import { expect, test, type Page } from '@playwright/test';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;
const EDGE_COLORS: Record<string, string> = {
  'rgb(255, 255, 255)': 'white',
  'rgb(255, 215, 0)': 'yellow',
  'rgb(229, 57, 53)': 'red',
  'rgb(255, 111, 0)': 'orange',
  'rgb(67, 160, 71)': 'green',
  'rgb(30, 136, 229)': 'blue'
};

type QueuedEvent = { kind: string; attempt_id?: string; event_id?: string };

test.use({ timezoneId: 'America/New_York' });
test.describe.configure({ timeout: 90_000 });

async function intercept(page: Page): Promise<{ analytics: string[]; measurement: unknown[] }> {
  const analytics: string[] = [];
  const measurement: unknown[] = [];
  await page.route(ANALYTICS_HOST, async route => {
    analytics.push(route.request().url());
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
  return { analytics, measurement };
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

async function postedEvents(measurement: unknown[]): Promise<QueuedEvent[]> {
  return measurement.flatMap(body => {
    const events = (body as { events?: QueuedEvent[] } | null)?.events;
    return Array.isArray(events) ? events : [];
  });
}

async function edgeLetters(page: Page): Promise<Record<string, string>> {
  const response = await page.request.get('/public/data/edge-notation.json');
  const pieces = await response.json() as { colors: [string, string]; notation: string }[];
  return Object.fromEntries(pieces.map(piece => [piece.colors.join('|'), piece.notation]));
}

async function startFiveStickers(page: Page): Promise<void> {
  await page.goto('/?home_preview=treatment');
  await page.locator('#home-start-cta').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#setup-screen')).toHaveClass(/hidden/);
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await expect(page.locator('#notation-prompt')).toContainText(/highlighted/i);
}

async function currentLetter(page: Page, letters: Record<string, string>): Promise<string> {
  const colors = await page.locator('#color-squares-container .color-square').evaluateAll(nodes =>
    nodes.map(node => getComputedStyle(node).backgroundColor)
  );
  return letters[colors.map(color => EDGE_COLORS[color]).join('|')];
}

async function visiblePageText(page: Page): Promise<string> {
  return page.locator('#notation-screen').evaluate(node => (node as HTMLElement).innerText);
}

async function boxesTogether(page: Page, selectors: string[]): Promise<void> {
  const viewport = page.viewportSize();
  expect(viewport).toBeTruthy();
  for (const selector of selectors) {
    const locator = page.locator(selector);
    await expect(locator).toBeVisible();
    const box = await locator.boundingBox();
    expect(box, selector).toBeTruthy();
    expect(box!.y).toBeGreaterThanOrEqual(-1);
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height + 1);
    const uncovered = await locator.evaluate(node => {
      const rect = node.getBoundingClientRect();
      const x = Math.min(Math.max(rect.left + rect.width / 2, 1), window.innerWidth - 2);
      const y = Math.min(Math.max(rect.top + rect.height / 2, 1), window.innerHeight - 2);
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && (node === hit || node.contains(hit) || hit.contains(node)));
    });
    expect(uncovered, `${selector} is covered`).toBe(true);
  }
}

async function stickerInputGap(page: Page): Promise<number> {
  const sticker = await page.locator('#color-squares-container').boundingBox();
  const input = await page.locator('#notation-input').boundingBox();
  expect(sticker).toBeTruthy();
  expect(input).toBeTruthy();
  return input!.y - (sticker!.y + sticker!.height);
}

async function notationSaves(page: Page): Promise<number> {
  return page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length);
}

test('five-sticker intro shows one short instruction, progress and input', async ({ page }) => {
  await intercept(page);
  await page.setViewportSize({ width: 360, height: 760 });
  await startFiveStickers(page);
  await expect(page.locator('#notation-prompt')).toBeVisible();
  await expect(page.locator('#notation-prompt')).toContainText(/highlighted/i);
  await expect(page.locator('#notation-prompt')).toContainText(/white|yellow|red|orange|green|blue/i);
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await expect(page.locator('#notation-input')).toBeVisible();
  await expect(page.locator('#notation-input')).toBeFocused();
  await expect(page.locator('#notation-input')).toHaveAttribute('type', 'text');
  await expect(page.locator('#notation-submit')).toBeVisible();
  await expect(page.locator('#cancel-notation-btn')).toBeVisible();
  await expect(page.locator('#notation-timer')).toBeHidden();
  const asked = page.locator('#color-squares-container .color-main');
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
  await expect(page.locator('#notation-five-orientation')).toBeHidden();
  await expect(page.locator('#notation-five-example')).toBeHidden();
  const visible = await visiblePageText(page);
  expect(visible).not.toMatch(/Keep a steady cube orientation/);
  expect(visible).not.toMatch(/Keep the same cube orientation/);
  expect(visible).not.toMatch(/The first answer is the highlighted sticker/);
  expect((visible.match(/Type the Speffz letter/g) ?? []).length).toBe(1);
});

test('hint keeps orientation, a scheme example and the Speffz rule behind one control', async ({ page }) => {
  await intercept(page);
  await startFiveStickers(page);
  const hint = page.locator('#notation-speffz-hint');
  await expect(hint).toBeVisible();
  await expect(hint).not.toHaveAttribute('open', '');
  await expect(page.locator('#notation-speffz-hint')).toHaveCount(1);
  await hint.locator('summary').click();
  await expect(hint).toHaveAttribute('open', '');
  await expect(page.locator('#notation-five-orientation')).toBeVisible();
  await expect(hint).toContainText(/orientation/i);
  await expect(hint).toContainText(/example/i);
  await expect(hint).toContainText(/white–blue|white-blue/i);
  await expect(hint).toContainText(/highlighted is a/i);
  await expect(hint).toContainText(/letter/i);
  await hint.locator('summary').click();
  await expect(hint).not.toHaveAttribute('open', '');
  await expect(page.locator('#notation-five-orientation')).toBeHidden();
});

test('custom scheme letters appear in the hint example and still grade', async ({ page }) => {
  await intercept(page);
  await page.route('**/public/data/edge-notation.json', async route => {
    const response = await route.fetch();
    const pieces = await response.json() as { colors: [string, string]; notation: string }[];
    const custom = pieces.map(piece =>
      piece.colors[0] === 'white' && piece.colors[1] === 'blue' ? { ...piece, notation: 'z' } : piece
    );
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(custom)
    });
  });
  await startFiveStickers(page);
  await page.locator('#notation-speffz-hint summary').click();
  await expect(page.locator('#notation-five-example')).toContainText(/highlighted is z/i);
  await expect(page.locator('#notation-speffz-hint')).not.toContainText(/highlighted is a\./);
  const letters = { ...(await edgeLetters(page)), 'white|blue': 'z' };
  const colors = await page.locator('#color-squares-container .color-square').evaluateAll(nodes =>
    nodes.map(node => getComputedStyle(node).backgroundColor)
  );
  const asked = colors.map(color => EDGE_COLORS[color]).join('|');
  const letter = letters[asked];
  await page.locator('#notation-input').fill(letter);
  await page.locator('#notation-submit').click();
  await expect(page.locator('#notation-feedback')).toBeVisible();
  await expect(page.locator('#notation-feedback')).toContainText(/correct/i);
  await expect(page.locator('#notation-feedback')).not.toContainText(/incorrect|wrong/i);
});

test('keyboard answers a complete five-question run and saves once', async ({ page }) => {
  const hits = await intercept(page);
  page.on('dialog', dialog => dialog.accept());
  const letters = await edgeLetters(page);
  expect(Object.values(letters)).toEqual(expect.arrayContaining(['b', 'm']));
  await startFiveStickers(page);
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await expect(page.locator('#notation-input')).toBeFocused();
    const letter = await currentLetter(page, letters);
    await page.keyboard.type(letter);
    await page.keyboard.press('Enter');
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#notation-result-summary')).toContainText(/5 \/ 5 correct/);
  expect(await notationSaves(page)).toBe(1);
  const events = [...await queued(page), ...await postedEvents(hits.measurement)];
  const firstAnswers = new Map(events.filter(event => event.kind === 'first_answer').map(event => [event.event_id ?? event.attempt_id ?? 'first', event]));
  expect(firstAnswers.size).toBe(1);
  expect(events.some(event => event.kind === 'drill_start')).toBeTruthy();
  expect(hits.analytics).toEqual([]);
});

test('360x760 keeps the highlighted sticker and input together without scrolling', async ({ page }) => {
  await intercept(page);
  await page.setViewportSize({ width: 360, height: 760 });
  await startFiveStickers(page);
  await boxesTogether(page, [
    '#notation-counter',
    '#notation-prompt',
    '#color-squares-container .color-main',
    '#notation-input',
    '#notation-submit',
    '#cancel-notation-btn'
  ]);
  const scroll = await page.evaluate(() => window.scrollY);
  expect(scroll).toBeLessThan(8);
  await page.locator('#notation-speffz-hint summary').click();
  await expect(page.locator('#notation-speffz-hint')).toHaveAttribute('open', '');
  await boxesTogether(page, ['#color-squares-container .color-main', '#notation-input']);
});

test('desktop five-sticker gap stays compact while other notation drills keep their layout', async ({ page }) => {
  await intercept(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startFiveStickers(page);
  const introGap = await stickerInputGap(page);
  expect(introGap).toBeGreaterThan(0);
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
  await page.locator('#start-btn').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await expect(page.locator('#notation-sticker-hint')).toBeVisible();
  await expect(page.locator('#notation-prompt')).toBeVisible();
  await expect(page.locator('#notation-input')).toBeVisible();
  await expect(page.locator('#notation-submit')).toBeVisible();
  await expect(page.locator('#cancel-notation-btn')).toBeVisible();
  const catalogGap = await stickerInputGap(page);
  expect(catalogGap).toBeGreaterThan(0);
  expect(introGap).toBeLessThan(catalogGap);
});

test('cancel leaves the five-sticker intro without a save', async ({ page }) => {
  await intercept(page);
  page.on('dialog', dialog => dialog.accept());
  await startFiveStickers(page);
  await page.locator('#cancel-notation-btn').click();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
  expect(await notationSaves(page)).toBe(0);
});
