import { expect, test, type Page } from '@playwright/test';

async function namedEvents(page: Page, name: string): Promise<unknown[][]> {
  const events = await page.evaluate(() => (window.dataLayer || []).map(item => Array.from(item as unknown[])));
  return events.filter(item => item[0] === 'event' && item[1] === name);
}

test('home to lesson 1 sends course_start once', async ({ page }) => {
  await page.goto('/');
  await page.locator('#home-start-cta').click();
  await expect(page).toHaveURL(/intro\.html/);
  await expect.poll(async () => (await namedEvents(page, 'course_start')).length).toBe(1);
  await expect.poll(async () => (await namedEvents(page, 'lesson_view')).length).toBeGreaterThan(0);
});

test('direct lesson 2 landing does not send course_skip', async ({ page }) => {
  await page.goto('/lettering-system.html?utm_source=test&utm_campaign=launch-2027-01');
  await page.waitForLoadState('networkidle');
  await expect.poll(async () => (await namedEvents(page, 'lesson_view')).length).toBeGreaterThan(0);
  expect(await namedEvents(page, 'course_skip')).toHaveLength(0);
});
