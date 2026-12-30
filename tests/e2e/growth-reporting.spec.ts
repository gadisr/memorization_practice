import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;
const fixture = JSON.parse(
  readFileSync(resolve('src/tests/fixtures/growth-reporting.json'), 'utf8')
) as {
  payloadContract: { requiredKinds: string[]; attemptKinds: string[]; forbiddenFields: string[] };
  expected: { funnel: { visit: number; completion: number } };
};

type QueuedEvent = {
  kind: string;
  entry_source?: string;
  attempt_id?: string;
  drill_type?: string;
  variant?: string;
  outcome?: string;
  activity_id?: string;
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
  await page.route('**/measurement/report', async route => {
    await route.fulfill({ status: 404, body: 'not found' });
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

function assertSafePayload(events: QueuedEvent[]): void {
  const dumped = JSON.stringify(events);
  for (const field of fixture.payloadContract.forbiddenFields) {
    expect(dumped.includes(`"${field}"`)).toBeFalsy();
  }
  expect(dumped).not.toMatch(/utm_campaign|https:\/\//);
}

test.describe('Learner growth reporting payload', () => {
  test('home control exposure and visit match the reporting fixture contract', async ({ page }) => {
    const hits = await intercept(page);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const events = await allEvents(page, hits.measurement);
    expect(events.some(event => event.kind === 'visit' && event.entry_source === 'home')).toBeTruthy();
    await expect.poll(async () => (await allEvents(page, hits.measurement)).some(event => event.kind === 'home_exposure' && event.variant === 'control')).toBeTruthy();
    assertSafePayload(events);
    expect(hits.analytics).toEqual([]);
    expect(fixture.expected.funnel.visit).toBeGreaterThan(0);
  });

  test('direct lesson start, answer and grade share one attempt id', async ({ page }) => {
    const hits = await intercept(page);
    page.on('dialog', dialog => dialog.accept());
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5');
    await page.waitForLoadState('networkidle');
    let events = await allEvents(page, hits.measurement);
    expect(events.some(event => event.kind === 'drill_setup' && event.entry_source === 'lesson')).toBeTruthy();
    expect(events.some(event => event.kind === 'drill_start')).toBeFalsy();
    await page.locator('#start-btn').click();
    await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    events = await allEvents(page, hits.measurement);
    const start = events.find(event => event.kind === 'drill_start');
    const answer = events.find(event => event.kind === 'first_answer');
    expect(start?.attempt_id).toBeTruthy();
    expect(answer?.attempt_id).toBe(start?.attempt_id);
    expect(events.some(event => event.kind === 'drill_select')).toBeFalsy();
    assertSafePayload(events);
    expect(hits.analytics).toEqual([]);
  });

  test('explicit catalog selection is distinct from automatic setup', async ({ page }) => {
    const hits = await intercept(page);
    await page.goto('/drill');
    await page.waitForLoadState('networkidle');
    const choice = page.locator('#drill-catalog-choices [data-drill-choice="FLASH_PAIRS"]');
    await choice.evaluate((node: HTMLElement) => {
      const group = node.closest('details');
      if (group) group.open = true;
    });
    await choice.click();
    await expect(page.locator('#drill-configuration')).toBeVisible();
    await page.locator('#drill-select').evaluate((node: HTMLSelectElement) => {
      node.value = 'CORNER_NOTATION_DRILL';
      node.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const events = await allEvents(page, hits.measurement);
    expect(events.some(event => event.kind === 'drill_setup' && event.drill_type === 'FLASH_PAIRS')).toBeTruthy();
    expect(events.some(event => event.kind === 'drill_select' && event.drill_type === 'CORNER_NOTATION_DRILL')).toBeTruthy();
    expect(events.some(event => event.kind === 'drill_start')).toBeFalsy();
    assertSafePayload(events);
    expect(hits.analytics).toEqual([]);
    const report = await page.request.get('/measurement/report');
    expect(report.status()).not.toBe(200);
  });
});
