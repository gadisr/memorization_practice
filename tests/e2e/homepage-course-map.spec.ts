import { expect, test } from '@playwright/test';

test('homepage course map lists ten lessons and starts at lesson 1', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#course-map')).toBeHidden();
  await page.getByText('Browse all 10 lessons', { exact: true }).click();
  await expect(page.locator('#course-map')).toBeVisible();
  await expect(page.locator('#course-map-list li')).toHaveCount(10);
  await expect(page.locator('#course-map-list a').first()).toHaveAttribute('href', '/intro.html');
  await expect(page.locator('#home-start-cta')).toHaveAttribute('href', '/intro.html');
  await expect(page.locator('#course-map-list a[href="/intro.html"]')).toHaveCount(1);
  await expect(page.locator('#first-drill-hint')).not.toContainText('lesson 2: Letters');
});
