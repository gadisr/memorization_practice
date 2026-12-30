import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;
const TALLY_HOST = /https?:\/\/([^/]*\.)?tally\.so\//i;
const HOSTED_SITE = /https:\/\/((www|preview|staging|test)\.)?blindfoldcubing\.com(?::\d+)?(?:\/|$)/i;
const CAPTURE_VIEWS = ['intro', 'hint', 'result', 'returning'] as const;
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

test.use({ timezoneId: 'America/New_York', deviceScaleFactor: 1 });
test.describe.configure({ timeout: 120_000 });

type QueuedEvent = {
  kind: string;
  variant?: string;
  attempt_id?: string;
  entry_source?: string;
};

type Hits = {
  analytics: string[];
  tally: string[];
  hosted: string[];
  productionApi: string[];
  measurement: unknown[];
};

async function intercept(page: Page): Promise<Hits> {
  const hits: Hits = { analytics: [], tally: [], hosted: [], productionApi: [], measurement: [] };
  await page.route(ANALYTICS_HOST, async route => {
    hits.analytics.push(route.request().url());
    await route.abort();
  });
  await page.route(TALLY_HOST, async route => {
    hits.tally.push(route.request().url());
    await route.abort();
  });
  await page.route('**/measurement/events', async route => {
    hits.measurement.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results: [] })
    });
  });
  return hits;
}

async function mockHostedSite(page: Page, hits: Hits, localBase: string): Promise<void> {
  await page.route(HOSTED_SITE, async route => {
    const url = new URL(route.request().url());
    hits.hosted.push(url.href);
    if (url.pathname.startsWith('/api/')) {
      hits.productionApi.push(url.href);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ results: [] })
      });
      return;
    }
    const target = new URL(url.pathname + url.search, localBase);
    const headers = { ...route.request().headers() };
    delete headers.host;
    const response = await page.request.fetch(target.toString(), {
      method: route.request().method(),
      headers,
      data: route.request().postDataBuffer() ?? undefined
    });
    await route.fulfill({ response });
  });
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

async function exposures(page: Page, posted: unknown[]): Promise<QueuedEvent[]> {
  return (await allEvents(page, posted)).filter(event => event.kind === 'home_exposure');
}

async function edgeLetters(page: Page): Promise<Record<string, string>> {
  const pieces = await page.evaluate(async () => {
    const response = await fetch('/public/data/edge-notation.json');
    return response.json() as Promise<{ colors: [string, string]; notation: string }[]>;
  });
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

async function startFiveStickers(page: Page, mode: 'preview' | 'config' = 'config'): Promise<void> {
  const search = mode === 'preview' ? '/?home_preview=treatment' : '/?home_config=treatment';
  await page.goto(search);
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await page.locator('#home-start-cta').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await expect(page.locator('#notation-prompt')).toContainText(/highlighted/i);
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

async function gradeOpenReview(page: Page): Promise<void> {
  const letters = await edgeLetters(page);
  for (let piece = 1; piece <= 12; piece++) {
    if (await page.locator('#notation-results-screen').evaluate(node => !node.classList.contains('hidden'))) break;
    await expect(page.locator('#notation-counter')).toContainText(`Piece ${piece} of`);
    const letter = await currentLetter(page, letters);
    await answerCurrent(page, letter);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

async function visibleText(page: Page, selector: string): Promise<string> {
  return page.locator(selector).evaluate(node => {
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return '';
    return (node as HTMLElement).innerText;
  });
}

async function countVisible(page: Page, root: string, pattern: RegExp): Promise<number> {
  const text = await visibleText(page, root);
  return text.match(pattern)?.length ?? 0;
}

async function expectOneResultSummary(page: Page, missed: string): Promise<void> {
  await expect(page.locator('#notation-result-summary')).toBeVisible();
  await expect(page.locator('#notation-result-summary')).toContainText('4 / 5 correct');
  await expect(page.locator('#notation-result-summary')).toContainText(`You missed ${missed}`);
  await expect(page.locator('#notation-result-summary')).toContainText('Next review 2026-06-11');
  expect(await countVisible(page, '#notation-results-screen', /Next review/gi)).toBe(1);
  expect(await countVisible(page, '#notation-results-screen', /tomorrow/gi)).toBe(0);
  await expect(page.locator('#notation-results-screen')).not.toContainText(/First set saved/i);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expect(page.locator('#result-continue-btn')).toBeVisible();
}

async function expectReturningFirstDay(page: Page): Promise<void> {
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today’s practice');
  await expect(page.locator('#home-daily-action')).toBeVisible();
  await expect(page.locator('#weekly-practice')).toBeVisible();
  await expect(page.locator('#weekly-practice')).toContainText('First learning day');
  expect(await countVisible(page, '#home-dashboard-screen', /First learning day/g)).toBe(1);
  await expect(page.locator('#weekly-practice')).toContainText('Saved on this device.');
}

async function expectIntro(page: Page): Promise<void> {
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await expect(page.locator('#notation-prompt')).toContainText(/highlighted/i);
  await expect(page.locator('#notation-input')).toBeVisible();
  await expect(page.locator('#notation-submit')).toBeVisible();
  await expect(page.locator('#notation-speffz-hint')).toBeVisible();
  await expect(page.locator('#notation-speffz-hint')).not.toHaveAttribute('open', '');
  await expect(page.locator('#notation-five-orientation')).toBeHidden();
  const visible = await visibleText(page, '#notation-screen');
  expect(visible).not.toMatch(/Keep a steady cube orientation/);
  expect(visible).not.toMatch(/The first answer is the highlighted sticker/);
}

async function expectHint(page: Page): Promise<void> {
  const hint = page.locator('#notation-speffz-hint');
  if (!(await hint.getAttribute('open'))) await hint.locator('summary').click();
  await expect(hint).toHaveAttribute('open', '');
  await expect(page.locator('#notation-five-orientation')).toBeVisible();
  await expect(hint).toContainText(/orientation/i);
  await expect(hint).toContainText(/example/i);
  await expect(hint).toContainText(/highlighted is a/i);
}

async function notationCount(page: Page): Promise<number> {
  return page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length);
}

async function captureView(page: Page, view: typeof CAPTURE_VIEWS[number], width: number): Promise<void> {
  const directory = process.env.FIX_CAPTURE_DIR;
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

async function prepareCaptureState(page: Page, view: typeof CAPTURE_VIEWS[number]): Promise<void> {
  switch (view) {
    case 'intro':
      await startFiveStickers(page, 'preview');
      await expectIntro(page);
      return;
    case 'hint':
      await startFiveStickers(page, 'preview');
      await expectHint(page);
      return;
    case 'result':
      await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
      await startFiveStickers(page, 'preview');
      await expectOneResultSummary(page, await gradeOpenSet(page, true));
      return;
    case 'returning':
      await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
      await startFiveStickers(page, 'preview');
      await gradeOpenSet(page, true);
      await page.goto('/');
      await expectReturningFirstDay(page);
      return;
    default: {
      const unexpected: never = view;
      throw new Error(String(unexpected));
    }
  }
}

test('viewport captures record intro, hint, result and returning at 360 and 1440', async ({ page }) => {
  test.setTimeout(360_000);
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

test('default control and genuine treatment stay distinct and capture exposure', async ({ page }) => {
  const hits = await intercept(page);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect(page.locator('#home-try-daily')).toBeVisible();
  await expect.poll(async () => (await exposures(page, hits.measurement)).map(event => event.variant)).toEqual(['control']);

  await page.goto('/?home_config=treatment');
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await expect(page.locator('#home-learn-method')).toHaveText('Learn the method');
  await expect.poll(async () => (await exposures(page, hits.measurement)).map(event => event.variant)).toEqual(['control']);

  await page.goto('/?home_preview=treatment');
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await page.waitForTimeout(400);
  expect((await exposures(page, hits.measurement)).map(event => event.variant)).toEqual(['control']);

  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  expect(hits.analytics).toEqual([]);
});

test('fresh treatment guest answers five, misses one, sees one summary, first day and second-day review', async ({ page }) => {
  test.setTimeout(180_000);
  const hits = await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/');
  await expect.poll(async () => (await exposures(page, hits.measurement)).some(event => event.variant === 'control')).toBeTruthy();

  await startFiveStickers(page, 'config');
  await expectIntro(page);
  await expect.poll(async () => (await exposures(page, hits.measurement)).map(event => event.variant)).toEqual(['control']);
  const missed = await gradeOpenSet(page, true);
  expect(missed.length).toBe(1);
  await expect.poll(() => notationCount(page)).toBe(1);
  await expectOneResultSummary(page, missed);

  const events = await allEvents(page, hits.measurement);
  const start = events.find(event => event.kind === 'drill_start');
  const answer = events.find(event => event.kind === 'first_answer');
  expect(start?.attempt_id).toBeTruthy();
  expect(answer?.attempt_id).toBe(start?.attempt_id);
  expect(events.filter(event => event.kind === 'first_answer')).toHaveLength(1);
  expect(hits.analytics).toEqual([]);

  await page.goto('/');
  await expectReturningFirstDay(page);
  await expect(page.locator('#home-drill-title')).toContainText(/min/);

  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('#home-drill-title')).toContainText(/1 missed edge sticker/i);
  await expect(page.locator('#home-daily-action')).toHaveText('Start sticker review');
  await expect(page.locator('#weekly-practice')).toContainText('First learning day');
  expect(await countVisible(page, '#home-dashboard-screen', /First learning day/g)).toBe(1);
  await page.locator('#home-daily-action').click();
  await expect(page.locator('#notation-counter')).toContainText(/Piece 1 of/);
  await gradeOpenReview(page);
  await expect.poll(() => notationCount(page)).toBe(2);
  await page.goto('/');
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(page.locator('#weekly-practice')).not.toContainText(/First learning day/);
});

test('mocked permitted hosts capture experiment exposure separately from preview and production', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const localBase = baseURL ?? process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000';

  const production = await browser.newContext({
    baseURL: 'https://blindfoldcubing.com',
    ignoreHTTPSErrors: true,
    timezoneId: 'America/New_York'
  });
  const productionPage = await production.newPage();
  const productionHits = await intercept(productionPage);
  await mockHostedSite(productionPage, productionHits, localBase);
  await productionPage.goto('/');
  await expect(productionPage.locator('#home-start-cta')).toHaveText('Start the course');
  await expect.poll(async () => (await exposures(productionPage, productionHits.measurement)).map(event => event.variant)).toEqual(['control']);
  await expect.poll(() => productionHits.analytics.some(url => url.includes('googletagmanager.com'))).toBeTruthy();
  expect(await productionPage.evaluate(() => window.location.hostname)).toBe('blindfoldcubing.com');
  expect(await productionPage.evaluate(() => window.location.protocol)).toBe('https:');
  expect(productionHits.analytics.every(url => /googletagmanager|google-analytics/.test(url))).toBeTruthy();
  expect(productionHits.productionApi).toEqual([]);
  expect(productionHits.hosted.length).toBeGreaterThan(0);

  const www = await browser.newContext({
    baseURL: 'https://www.blindfoldcubing.com',
    ignoreHTTPSErrors: true,
    timezoneId: 'America/New_York'
  });
  const wwwPage = await www.newPage();
  const wwwHits = await intercept(wwwPage);
  await mockHostedSite(wwwPage, wwwHits, localBase);
  await wwwPage.goto('/?home_config=treatment');
  await expect(wwwPage.locator('#home-start-cta')).toHaveText('Try five stickers');
  await expect.poll(async () => (await exposures(wwwPage, wwwHits.measurement)).map(event => event.variant)).toEqual(['treatment']);
  await expect.poll(() => wwwHits.analytics.some(url => url.includes('googletagmanager.com'))).toBeTruthy();
  expect(wwwHits.analytics.every(url => /googletagmanager|google-analytics/.test(url))).toBeTruthy();
  expect(wwwHits.productionApi).toEqual([]);

  const preview = await browser.newContext({
    baseURL: 'https://preview.blindfoldcubing.com',
    ignoreHTTPSErrors: true,
    timezoneId: 'America/New_York'
  });
  const previewPage = await preview.newPage();
  const previewHits = await intercept(previewPage);
  await mockHostedSite(previewPage, previewHits, localBase);
  await previewPage.goto('/?home_preview=treatment');
  await expect(previewPage.locator('#home-start-cta')).toHaveText('Try five stickers');
  await previewPage.waitForTimeout(500);
  expect(await exposures(previewPage, previewHits.measurement)).toEqual([]);
  expect(previewHits.analytics).toEqual([]);
  expect(previewHits.productionApi).toEqual([]);
  expect(await previewPage.locator('script[src*="googletagmanager.com"]').count()).toBe(0);
  await previewPage.goto('/?home_preview=control');
  await expect(previewPage.locator('#home-start-cta')).toHaveText('Start the course');
  await previewPage.waitForTimeout(400);
  expect(await exposures(previewPage, previewHits.measurement)).toEqual([]);
  expect(previewHits.analytics).toEqual([]);

  await production.close();
  await www.close();
  await preview.close();
});

test('360 intro keeps the highlighted sticker and input together', async ({ page }) => {
  await intercept(page);
  await page.setViewportSize({ width: 360, height: 760 });
  await startFiveStickers(page, 'preview');
  await expectIntro(page);
  for (const selector of ['#color-squares-container .color-main', '#notation-input', '#notation-submit']) {
    const locator = page.locator(selector);
    await expect(locator).toBeVisible();
    const box = await locator.boundingBox();
    expect(box, selector).toBeTruthy();
    expect(box!.y + box!.height).toBeLessThanOrEqual(761);
  }
});
