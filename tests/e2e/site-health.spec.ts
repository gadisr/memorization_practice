import { expect, test, type ConsoleMessage } from '@playwright/test';
import { stubLocalPublicApi } from './public-api';

const pages = [
  '/',
  '/drill',
  '/stats',
  '/tutorials',
  '/playground',
  '/settings',
  '/practice/speffz-trainer.html',
  '/practice/letter-pairs.html',
  '/practice/edge-tracing.html',
  '/about.html'
];

test.describe('Site health', () => {
  for (const path of pages) {
    test(`${path} loads without console errors`, async ({ page, baseURL }) => {
      await stubLocalPublicApi(page, baseURL);
      const errors: string[] = [];
      page.on('console', (message: ConsoleMessage) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      page.on('pageerror', (error) => errors.push(String(error)));
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await page.waitForLoadState('domcontentloaded');
      if (path === '/') {
        await expect(page.locator('#main-navigation')).toBeVisible();
        expect(await page.content()).not.toContain('cdn.tailwindcss.com');
        await expect(page.locator('link[href*="tailwind.css"]')).toHaveCount(1);
      }
      if (path === '/about.html') {
        await expect(page.getByRole('link', { name: 'hello@blindfoldcubing.com' })).toBeVisible();
      }
      const broken = errors.filter((text) => {
        const expectedWithoutApi =
          text.includes('Failed to load resource') ||
          text.includes('net::ERR_FAILED') ||
          text.includes('ERR_CONNECTION_REFUSED') ||
          text.includes('Failed to fetch') ||
          text.includes('Error fetching population stats');
        return !expectedWithoutApi;
      });
      expect(broken, errors.join('\n')).toEqual([]);
    });
  }
});
