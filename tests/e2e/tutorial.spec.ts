import { test, expect } from '@playwright/test';

test.describe('Tutorials Page', () => {
  test('should load tutorials.html static page', async ({ page }) => {
    await page.context().addInitScript(() => {
      window.localStorage.clear();
    });
    
    await page.goto('/tutorials.html');
    await page.waitForLoadState('networkidle');

    const title = page.locator('h1').filter({ hasText: /tutorials/i });
    await expect(title).toBeVisible({ timeout: 5000 });
    
    // Verify it's the static page
    expect(page.url()).toContain('/tutorials.html');
  });

  test('should load the static tutorials index at /tutorials', async ({ page }) => {
    await page.context().addInitScript(() => {
      window.localStorage.clear();
    });
    
    await page.goto('/tutorials');
    await page.waitForLoadState('networkidle');

    const title = page.locator('h1').filter({ hasText: /tutorials/i });
    await expect(title).toBeVisible({ timeout: 5000 });
    expect(page.url()).toMatch(/\/tutorials\/?$/);
    await expect(page.getByRole('link', { name: 'Tracing edges' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Memorization' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Your first blind solve' })).toBeVisible();
  });

  test('SPA tutorials screen still opens from in-app navigation', async ({ page }) => {
    await page.context().addInitScript(() => {
      window.localStorage.clear();
    });

    await page.goto('/');
    await page.locator('a[data-route="/tutorials"]').first().click();
    const title = page.locator('#tutorials-screen').getByText(/guides & resources/i);
    await expect(title).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#tutorials-guides-grid')).toContainText('Tracing');
  });
});

