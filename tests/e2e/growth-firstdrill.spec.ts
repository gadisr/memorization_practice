import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;
const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B', photoURL: null };

test.use({ timezoneId: 'America/New_York' });

type QueuedEvent = { kind: string; variant?: string; drill_type?: string };

async function intercept(page: Page): Promise<string[]> {
  const analytics: string[] = [];
  await page.route(ANALYTICS_HOST, async route => {
    analytics.push(route.request().url());
    await route.abort();
  });
  await page.route('**/measurement/events', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results: [] })
    });
  });
  return analytics;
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

async function answerFive(page: Page): Promise<void> {
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

async function notationSaves(page: Page): Promise<number> {
  return page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length);
}

test('default fresh home stays course-first and records a control exposure', async ({ page }) => {
  const analytics = await intercept(page);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect(page.locator('#home-try-daily')).toHaveText(/Try today’s drill/);
  await expect(page.locator('#home-learn-method')).toBeHidden();
  await expect.poll(async () => (await queued(page)).some(event => event.kind === 'home_exposure' && event.variant === 'control')).toBeTruthy();
  expect(analytics).toEqual([]);
});

test('local preview shows both variants without changing the default config', async ({ page }) => {
  await intercept(page);
  await page.goto('/?home_preview=treatment');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-variant', 'treatment');
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await expect(page.locator('#home-card')).toContainText(/no account/i);
  await expect(page.locator('#home-card')).toContainText(/smart cube/i);
  await expect(page.locator('#home-learn-method')).toHaveText('Learn the method');
  await expect(page.locator('#home-try-daily')).toBeHidden();
  await page.goto('/?home_preview=control');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect(page.locator('#home-dashboard-screen')).not.toHaveAttribute('data-variant', 'treatment');
});

test('reversible config and opt-in split stay stable for a fresh guest', async ({ page }) => {
  await intercept(page);
  await page.goto('/?home_config=treatment');
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await page.reload();
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await page.goto('/?home_config=control');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await page.goto('/settings');
  await page.locator('#home-variant-switch').click();
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await page.goto('/settings');
  await page.locator('#home-variant-switch').click();
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await page.goto('/?home_config=split');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  const assigned = await page.locator('#home-dashboard-screen').getAttribute('data-variant');
  expect(assigned === 'control' || assigned === 'treatment').toBeTruthy();
  await page.reload();
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-variant', assigned ?? '');
});

test('treatment starts five stickers from one activation and grades a real set', async ({ page }) => {
  test.setTimeout(60_000);
  const analytics = await intercept(page);
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/?home_preview=treatment');
  await page.locator('#home-start-cta').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#setup-screen')).toHaveClass(/hidden/);
  await expect(page.locator('#start-btn')).toBeHidden();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await expect(page.locator('#notation-prompt')).toContainText(/highlighted/i);
  await expect(page.locator('#notation-input')).toBeVisible();
  await expect(page.locator('#color-squares-container .color-main, #color-squares-container [aria-label*="asked"]')).toHaveCount(1);
  await expect(page.locator('#notation-speffz-hint')).toBeVisible();
  await expect(page.locator('#notation-speffz-hint')).not.toHaveAttribute('open', '');
  await expect(page.locator('#notation-timer')).toBeHidden();
  await expect(page.locator('#notation-registration-prompt-container')).toBeHidden();
  await page.locator('#notation-speffz-hint summary').click();
  await expect(page.locator('#notation-speffz-hint')).toContainText(/orientation|highlighted/i);
  await expect(page.locator('#notation-speffz-hint')).toContainText(/example/i);
  await page.locator('#notation-input').focus();
  await page.keyboard.type('a');
  await page.keyboard.press('Enter');
  await expect(page.locator('#notation-feedback')).toBeVisible();
  await page.waitForTimeout(1100);
  for (let piece = 2; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expect(page.locator('#result-continue-btn')).toBeVisible();
  await expect(page.locator('#notation-note-details')).not.toHaveAttribute('open', '');
  await expect(page.locator('#result-review')).not.toHaveAttribute('open', '');
  expect(await notationSaves(page)).toBe(1);
  await expect(page.locator('#undo-result-btn')).toBeVisible();
  expect(analytics).toEqual([]);
});

test('five-sticker back, reload, cancel and custom setup stay intact', async ({ page }) => {
  test.setTimeout(60_000);
  await intercept(page);
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/?home_preview=treatment');
  await page.locator('#home-start-cta').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await page.goBack();
  await expect(page.locator('#home-dashboard-screen')).toBeVisible();
  await page.goto('/?home_preview=treatment');
  await page.locator('#home-start-cta').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await page.reload();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect(page.locator('#pair-count')).toHaveValue('5');
  await page.goto('/?home_preview=treatment');
  await page.locator('#home-start-cta').click();
  await page.locator('#cancel-notation-btn').click();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
  expect(await notationSaves(page)).toBe(0);
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=8');
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect(page.locator('#pair-count')).toHaveValue('8');
  await page.goto('/drill?activity=daily-drill');
  await expect(page.locator('#daily-drill-start')).toBeVisible();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
});

test('returning learners, delayed auth and owner switches keep the previous home', async ({ page }) => {
  await intercept(page);
  await installFakeAccounts(page, [learnerA, learnerB]);
  await page.goto('/intro.html');
  await page.goto('/?home_preview=treatment');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today’s practice');
  await expect(page.locator('#home-start-cta')).not.toHaveText('Try five stickers');
  await page.goto('/?home_config=treatment');
  await signIn(page, learnerA);
  await expect(page.locator('#guest-progress-offer')).toBeVisible();
  await page.locator('#keep-guest-progress').click();
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await signOut(page);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
});

test('blocked storage, no-JS fallback and a mobile keyboard path keep a usable intro', async ({ page, browser }) => {
  await intercept(page);
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/?home_preview=treatment');
  await expect(page.locator('#home-start-cta')).toBeVisible();
  const box = await page.locator('#home-start-cta').boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.locator('#home-start-cta').click();
  await expect(page.locator('#notation-input')).toBeVisible();
  await page.locator('#notation-input').fill('a');
  await page.locator('#notation-submit').click();
  await expect(page.locator('#notation-feedback')).toBeVisible();

  const blocked = await browser.newContext();
  const blockedPage = await blocked.newPage();
  await blockedPage.addInitScript(() => {
    const fail = () => { throw new Error('blocked'); };
    Storage.prototype.getItem = fail;
    Storage.prototype.setItem = fail;
    Storage.prototype.removeItem = fail;
  });
  await blockedPage.goto('/?home_preview=treatment');
  await expect(blockedPage.locator('#home-start-cta')).toBeVisible();
  await expect(blockedPage.locator('#home-start-cta')).toHaveText('Start the course');
  await blocked.close();

  const noscript = await browser.newContext({ javaScriptEnabled: false });
  const plain = await noscript.newPage();
  await plain.goto('/');
  await expect(plain.getByRole('heading', { name: 'Learn to solve a Rubik’s Cube blindfolded' })).toBeVisible();
  await plain.locator('#home-course summary').press('Enter');
  await expect(plain.locator('#course-map-list a[href="/intro.html"]')).toBeVisible();
  await noscript.close();
});

test('offline five-sticker answers save locally without analytics or a cube', async ({ page, context }) => {
  test.setTimeout(60_000);
  const analytics = await intercept(page);
  await page.goto('/?home_preview=treatment');
  await page.locator('#home-start-cta').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await context.setOffline(true);
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await answerFive(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Pending sync|Saved/);
  expect(await notationSaves(page)).toBe(1);
  expect(analytics).toEqual([]);
});
