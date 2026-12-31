import { expect, test } from '@playwright/test';

test('homepage course map lists ten lessons and starts at lesson 1', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#course-map')).toBeHidden();
  await page.getByText('Browse all 10 lessons', { exact: true }).click();
  await expect(page.locator('#course-map')).toBeVisible();
  await expect(page.locator('#course-map-list li')).toHaveCount(10);
  await expect(page.locator('#course-map-list a').first()).toHaveAttribute('href', '/intro.html');
  await expect(page.locator('#course-map-start')).toHaveAttribute('href', '/intro.html');
  await expect(page.locator('#first-drill-hint')).not.toContainText('lesson 2: Letters');
});

test.describe('mobile homepage without JavaScript', () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 375, height: 667 } });

  test('course navigation works by keyboard before the app loads', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#home-start-cta')).toBeInViewport();
    await expect(page.locator('#home-drills-link')).toHaveAttribute('href', '/drill');
    await page.locator('#home-course summary').press('Enter');
    await expect(page.locator('#course-map')).toBeVisible();
    await expect(page.locator('#course-map-list a')).toHaveCount(10);
    await page.locator('#home-start-cta').press('Enter');
    await expect(page).toHaveURL(/intro\.html$/);
  });
});
