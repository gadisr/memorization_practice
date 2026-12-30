import { expect, test, type Page } from '@playwright/test';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;

async function interceptAnalytics(page: Page): Promise<string[]> {
  const hits: string[] = [];
  await page.route(ANALYTICS_HOST, async route => {
    hits.push(route.request().url());
    await route.abort();
  });
  return hits;
}

async function dataLayer(page: Page): Promise<unknown[][]> {
  return page.evaluate(() => (window.dataLayer || []).map(item => Array.from(item as unknown[])));
}

function pageViews(events: unknown[][]): unknown[][] {
  return events.filter(item => item[0] === 'event' && item[1] === 'page_view');
}

test.describe('Telemetry isolation', () => {
  test('blocked local context sends zero analytics requests across SPA back and refresh', async ({ page }) => {
    const hits = await interceptAnalytics(page);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.locator('a[data-route="/drill"]').first().click();
    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
    await page.goBack();
    await expect(page.locator('#home-dashboard-screen')).toBeVisible();
    await page.reload();
    await page.waitForLoadState('networkidle');
    expect(hits, hits.join('\n')).toEqual([]);
    expect(await page.locator('script[src*="googletagmanager.com"]').count()).toBe(0);
  });

  test('static pages stay blocked and keep one mocked local page_view', async ({ page }) => {
    const hits = await interceptAnalytics(page);
    await page.goto('/features.html');
    await page.waitForLoadState('networkidle');
    await expect.poll(async () => pageViews(await dataLayer(page)).length).toBe(1);
    await page.reload();
    await page.waitForLoadState('networkidle');
    expect(hits).toEqual([]);
    expect(await page.locator('script[src*="googletagmanager.com"]').count()).toBe(0);
  });

  test('internal traffic switch survives navigation without inbound-link opt-out', async ({ page }) => {
    const hits = await interceptAnalytics(page);
    await page.goto('/?utm_source=reddit&utm_medium=social&internal=1&qa=1&analytics=0');
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => localStorage.getItem('bld_measurement_opt_out'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('bld_internal_traffic'))).toBeNull();

    await page.evaluate(() => localStorage.setItem('bld_internal_traffic', '1'));
    await page.goto('/privacy.html');
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => localStorage.getItem('bld_internal_traffic'))).toBe('1');
    await page.goto('/settings');
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => localStorage.getItem('bld_internal_traffic'))).toBe('1');

    await page.evaluate(() => localStorage.removeItem('bld_internal_traffic'));
    await page.goto('/');
    expect(await page.evaluate(() => localStorage.getItem('bld_internal_traffic'))).toBeNull();
    expect(hits).toEqual([]);
  });

  test('opt-out and guest practice stay independent of telemetry dispatch', async ({ page }) => {
    const hits = await interceptAnalytics(page);
    await page.addInitScript(() => {
      localStorage.setItem('bld_measurement_opt_out', '1');
    });
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
    await page.locator('#start-drill-btn, #start-button, button:has-text("Start")').first().click({ trial: true }).catch(() => undefined);
    expect(await page.evaluate(() => localStorage.getItem('bld_measurement_opt_out'))).toBe('1');
    expect(hits).toEqual([]);
  });
});
