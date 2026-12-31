import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;
const learnerA: FakeUser = { uid: 'variant-learner-a', email: 'va@example.com', displayName: 'Variant A', photoURL: null };
const learnerB: FakeUser = { uid: 'variant-learner-b', email: 'vb@example.com', displayName: 'Variant B', photoURL: null };

type QueuedEvent = { kind: string; variant?: string; entry_source?: string; event_id?: string };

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

test('default fresh home records one visible control exposure', async ({ page }) => {
  const hits = await intercept(page);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect(page.locator('#home-card')).toBeVisible();
  await expect.poll(async () => (await exposures(page, hits.measurement)).map(event => event.variant)).toEqual(['control']);
  await page.reload();
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect.poll(async () => (await exposures(page, hits.measurement)).length).toBe(1);
  expect(hits.analytics).toEqual([]);
});

test('genuine treatment home records treatment and keeps one exposure', async ({ page }) => {
  const hits = await intercept(page);
  await page.goto('/?home_config=treatment');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await expect(page.locator('#home-learn-method')).toBeVisible();
  await expect.poll(async () => (await exposures(page, hits.measurement)).map(event => event.variant)).toEqual(['treatment']);
  await page.goto('/?home_config=control');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect.poll(async () => (await exposures(page, hits.measurement)).map(event => event.variant)).toEqual(['treatment']);
});

test('preview then a genuine eligible visit attributes the real home', async ({ page }) => {
  const hits = await intercept(page);
  await page.goto('/?home_preview=treatment');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-variant', 'treatment');
  await expect(page.locator('#home-start-cta')).toHaveText('Try five stickers');
  await expect.poll(async () => (await allEvents(page, hits.measurement)).some(event => event.kind === 'visit')).toBeTruthy();
  expect(await exposures(page, hits.measurement)).toEqual([]);
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect(page.locator('#home-dashboard-screen')).not.toHaveAttribute('data-variant', 'treatment');
  await expect.poll(async () => (await exposures(page, hits.measurement)).map(event => event.variant)).toEqual(['control']);
});

test('catalog visit does not invent a home exposure until home is shown', async ({ page }) => {
  const hits = await intercept(page);
  await page.goto('/drill');
  await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
  await expect.poll(async () => (await allEvents(page, hits.measurement)).some(event => event.kind === 'visit')).toBeTruthy();
  expect(await exposures(page, hits.measurement)).toEqual([]);
  await page.goto('/');
  await expect(page.locator('#home-card')).toBeVisible();
  await expect.poll(async () => (await exposures(page, hits.measurement)).map(event => event.variant)).toEqual(['control']);
});

test('settings and hidden home cards do not record an experiment exposure', async ({ page }) => {
  const hits = await intercept(page);
  await page.goto('/settings');
  await expect(page.locator('#settings-screen')).not.toHaveClass(/hidden/);
  await page.waitForTimeout(500);
  expect(await exposures(page, hits.measurement)).toEqual([]);
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect.poll(async () => (await exposures(page, hits.measurement)).length).toBe(1);
});

test('opt-out and internal traffic keep experiment exposure off', async ({ page, browser, baseURL }) => {
  const hits = await intercept(page);
  await page.addInitScript(() => {
    localStorage.setItem('bld_measurement_opt_out', '1');
  });
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  expect(await exposures(page, hits.measurement)).toEqual([]);

  const isolated = await browser.newContext({ baseURL });
  const isolatedPage = await isolated.newPage();
  await intercept(isolatedPage);
  await isolatedPage.addInitScript(() => {
    localStorage.setItem('bld_internal_traffic', '1');
  });
  await isolatedPage.goto('/');
  await expect(isolatedPage.locator('#home-start-cta')).toHaveText('Start the course');
  await isolatedPage.waitForTimeout(500);
  expect(await exposures(isolatedPage, [])).toEqual([]);
  await isolated.close();
});

test('returning learners, delayed auth and owner switches stay isolated', async ({ page }) => {
  const hits = await intercept(page);
  await installFakeAccounts(page, [learnerA, learnerB]);
  await page.goto('/');
  await expect.poll(async () => (await exposures(page, hits.measurement)).map(event => event.variant)).toEqual(['control']);
  await page.goto('/intro.html');
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today’s practice');
  await expect.poll(async () => (await exposures(page, hits.measurement)).length).toBe(1);

  await signIn(page, learnerA);
  await expect(page.locator('#guest-progress-offer')).toBeVisible();
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await page.locator('#keep-guest-progress').click();
  await expect(page.locator('#guest-progress-offer')).toBeHidden();
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  const afterKeep = await exposures(page, hits.measurement);
  expect(afterKeep.some(event => event.variant === 'control')).toBeTruthy();
  expect(afterKeep.every(event => event.variant === 'control' || event.variant === 'treatment')).toBeTruthy();

  await signOut(page);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  const afterSignOut = await exposures(page, hits.measurement);
  expect(afterSignOut.length).toBe(afterKeep.length);
  expect(afterSignOut.length).toBeGreaterThanOrEqual(1);

  await signIn(page, learnerB);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toBeVisible();
  const variants = (await exposures(page, hits.measurement)).map(event => event.variant);
  expect(variants.every(variant => variant === 'control' || variant === 'treatment')).toBeTruthy();
  expect(hits.analytics).toEqual([]);
});

test('offline home keeps the queued exposure without a live analytics call', async ({ page, context }) => {
  const hits = await intercept(page);
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect.poll(async () => (await exposures(page, hits.measurement)).length).toBeGreaterThan(0);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  const stored = await queued(page);
  expect(stored.some(event => event.kind === 'home_exposure' && event.variant === 'control')
    || (await exposures(page, hits.measurement)).some(event => event.variant === 'control')).toBeTruthy();
  expect(hits.analytics).toEqual([]);
});
