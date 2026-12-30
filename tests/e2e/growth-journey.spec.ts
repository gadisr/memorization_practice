import { expect, test, type Page } from '@playwright/test';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;

type QueuedEvent = {
  kind: string;
  entry_source?: string;
  attempt_id?: string;
  drill_type?: string;
  variant?: string;
};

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

async function allJourneyEvents(page: Page, posted: unknown[]): Promise<QueuedEvent[]> {
  const fromPosts = posted.flatMap(body => {
    const events = (body as { events?: QueuedEvent[] } | null)?.events;
    return Array.isArray(events) ? events : [];
  });
  return [...fromPosts, ...(await queued(page))];
}

async function dataLayer(page: Page): Promise<unknown[][]> {
  return page.evaluate(() => (window.dataLayer || []).map(item => Array.from(item as unknown[])));
}

test.describe('Learner journey measurement', () => {
  test('home visit is deduplicated with a coarse source and no live analytics', async ({ page }) => {
    const hits = await intercept(page);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.reload();
    await page.waitForLoadState('networkidle');
    const events = await allJourneyEvents(page, hits.measurement);
    const visits = events.filter(event => event.kind === 'visit');
    expect(visits.length).toBeGreaterThan(0);
    expect(new Set(visits.map(event => event.entry_source))).toEqual(new Set(['home']));
    expect(hits.analytics).toEqual([]);
    await expect.poll(async () => (await allJourneyEvents(page, hits.measurement)).some(event => event.kind === 'home_exposure' && event.variant === 'control')).toBeTruthy();
  });

  test('lesson drill links set up the drill without counting a start', async ({ page }) => {
    const hits = await intercept(page);
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
    const events = await allJourneyEvents(page, hits.measurement);
    expect(events.some(event => event.kind === 'drill_setup' && event.entry_source === 'lesson')).toBeTruthy();
    expect(events.some(event => event.kind === 'drill_start')).toBeFalsy();
    expect(events.some(event => event.kind === 'first_answer')).toBeFalsy();
    expect(hits.analytics).toEqual([]);
  });

  test('short edge set records start, first answer and grade on one attempt', async ({ page }) => {
    const hits = await intercept(page);
    page.on('dialog', dialog => dialog.accept());
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
    await page.waitForLoadState('networkidle');
    await page.locator('#start-btn').click();
    await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
    let events = await allJourneyEvents(page, hits.measurement);
    expect(events.some(event => event.kind === 'drill_start')).toBeTruthy();
    expect(events.some(event => event.kind === 'first_answer')).toBeFalsy();

    await page.locator('#notation-speffz-hint').evaluate((node: HTMLDetailsElement) => { node.open = true; }).catch(() => undefined);
    events = await allJourneyEvents(page, hits.measurement);
    expect(events.some(event => event.kind === 'first_answer')).toBeFalsy();

    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    events = await allJourneyEvents(page, hits.measurement);
    const answers = events.filter(event => event.kind === 'first_answer');
    const starts = events.filter(event => event.kind === 'drill_start');
    expect(answers.length).toBeGreaterThan(0);
    expect(starts.length).toBeGreaterThan(0);
    expect(answers[0].attempt_id).toBe(starts[0].attempt_id);

    await page.locator('#cancel-notation-btn').click();
    events = await allJourneyEvents(page, hits.measurement);
    expect(events.some(event => event.kind === 'drill_cancel')).toBeTruthy();

    const ga = await dataLayer(page);
    const dumped = JSON.stringify(ga);
    expect(dumped.includes(starts[0].attempt_id || 'missing-attempt')).toBeFalsy();
    expect(hits.analytics).toEqual([]);
  });

  test('unknown static landings stay unknown and share landings stay share', async ({ page }) => {
    const hits = await intercept(page);
    await page.goto('/privacy.html');
    await page.waitForLoadState('networkidle');
    let events = await allJourneyEvents(page, hits.measurement);
    expect(events.find(event => event.kind === 'visit')?.entry_source).toBe('unknown');
    hits.measurement.length = 0;

    await page.evaluate(() => {
      localStorage.removeItem('bld_measurement_queue_v1');
      localStorage.removeItem('bld_measurement_guest_id');
      localStorage.removeItem('bld_journey_entry_v1');
    });
    await page.goto('/?utm_source=blindfoldcubing&utm_medium=share&utm_campaign=site');
    await page.waitForLoadState('networkidle');
    events = await allJourneyEvents(page, hits.measurement);
    expect(events.find(event => event.kind === 'visit')?.entry_source).toBe('share');
    expect(JSON.stringify(events)).not.toMatch(/utm_campaign|https:\/\//);
    expect(hits.analytics).toEqual([]);
  });

  test('smart cube URL opens setup without a phantom start or answer', async ({ page }) => {
    const hits = await intercept(page);
    await page.goto('/drill?drill=ALGORITHM_DRILL');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#smart-cube-screen')).toBeVisible();
    const events = await allJourneyEvents(page, hits.measurement);
    expect(events.some(event => event.kind === 'drill_setup' || event.kind === 'drill_select')).toBeTruthy();
    expect(events.some(event => event.kind === 'drill_start')).toBeFalsy();
    expect(events.some(event => event.kind === 'first_answer')).toBeFalsy();
    expect(events.some(event => event.kind === 'first_action')).toBeFalsy();
    expect(hits.analytics).toEqual([]);
  });
});
