import { expect, test, type Page } from '@playwright/test';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;

test.beforeEach(async ({ page }) => {
  await page.route(ANALYTICS_HOST, route => route.abort());
});

async function dataLayer(page: Page): Promise<unknown[][]> {
  return page.evaluate(() => (window.dataLayer || []).map(item => Array.from(item as unknown[])));
}

function pageViews(events: unknown[][]): unknown[][] {
  return events.filter(item => item[0] === 'event' && item[1] === 'page_view');
}

test.describe('GA4 page views', () => {
  for (const path of [
    '/features.html',
    '/tutorials',
    '/privacy.html',
    '/guides/progress-tracking.html',
    '/guides/speffz-notation.html'
  ]) {
    test(`one page_view on ${path}`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expect.poll(async () => pageViews(await dataLayer(page)).length).toBe(1);
      const view = pageViews(await dataLayer(page))[0][2] as { page_path: string };
      expect(view.page_path).toBe(path);
    });
  }

  test('SPA sends one page_view per resolved route', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect.poll(async () => pageViews(await dataLayer(page)).length).toBe(1);
    await page.locator('a[data-route="/drill"]').first().click();
    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
    await page.locator('a[data-route="/stats"]').first().click();
    await expect(page.locator('#stats-screen')).not.toHaveClass(/hidden/);
    await expect.poll(async () => pageViews(await dataLayer(page)).length).toBe(3);
  });
});
