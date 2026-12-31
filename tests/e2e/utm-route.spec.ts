import { expect, test, type Page } from '@playwright/test';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;

test.beforeEach(async ({ page }) => {
  await page.route(ANALYTICS_HOST, route => route.abort());
});

async function dataLayer(page: Page): Promise<unknown[][]> {
  return page.evaluate(() => (window.dataLayer || []).map(item => Array.from(item as unknown[])));
}

test('legacy route URL keeps UTMs and preselects the drill', async ({ page }) => {
  await page.goto(
    '/index.html?route=/drill&utm_source=test&utm_medium=qa&utm_campaign=tracking-check&drill=EDGE_NOTATION_DRILL&lesson=2&count=5&email=secret@example.com'
  );
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(/\/drill\?/);
  expect(page.url()).toContain('utm_source=test');
  expect(page.url()).toContain('drill=EDGE_NOTATION_DRILL');
  expect(page.url()).toContain('count=5');
  await expect(page.locator('#drill-select')).toHaveValue('EDGE_NOTATION_DRILL');
  await expect(page.locator('#pair-count')).toHaveValue('5');

  const events = await dataLayer(page);
  const views = events.filter(item => item[0] === 'event' && item[1] === 'page_view');
  expect(views).toHaveLength(1);
  const params = views[0][2] as { page_path: string; page_location: string };
  expect(params.page_path).toBe('/drill');
  expect(params.page_location).not.toContain('email');
  expect(JSON.stringify(events)).not.toContain('secret@example.com');

  const configs = events.filter(item => item[0] === 'config');
  const campaign = configs.find(item => item[2] && typeof item[2] === 'object' && 'campaign_source' in (item[2] as object));
  expect(campaign?.[2]).toMatchObject({
    campaign_source: 'test',
    campaign_medium: 'qa',
    campaign_name: 'tracking-check'
  });
});
