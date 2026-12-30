import { expect, test } from '@playwright/test';

const population = (count: number) => ({
  avg_accuracy: 80,
  avg_speed: 1,
  avg_quality: 3,
  percentiles: {
    accuracy: { p25: 1, p50: 1, p75: 1, p90: 1 },
    speed: { p25: 1, p50: 1, p75: 1, p90: 1 },
    quality: { p25: 1, p50: 1, p75: 1, p90: 1 }
  },
  improvement_benchmarks: [],
  drill_popularity: {},
  completed_session_count: count
});

test('hides social proof below the threshold', async ({ page }) => {
  await page.route('**/api/v1/stats/population', async route => {
    await route.fulfill({ json: population(12) });
  });
  await page.goto('/');
  await expect(page.locator('#course-map-list li')).toHaveCount(10);
  await expect(page.locator('#social-proof')).toHaveCount(0);
  await expect(page.locator('#outcome-preview')).toHaveCount(0);
  await expect(page.locator('#home-card')).toBeVisible();
});

test('shows the real completed-session count above the threshold', async ({ page }) => {
  await page.route('**/api/v1/stats/population', async route => {
    await route.fulfill({ json: population(128) });
  });
  await page.goto('/');
  await expect(page.locator('#home-card')).toBeVisible();
  await expect(page.locator('#social-proof')).toHaveCount(0);
  await expect(page.locator('#home-marketing')).toHaveCount(0);
});

test('hides social proof when the API is unavailable', async ({ page }) => {
  await page.route('**/api/v1/stats/population', async route => {
    await route.fulfill({ status: 503, json: { detail: 'unavailable' } });
  });
  await page.goto('/');
  await expect(page.locator('#home-card')).toBeVisible();
  await expect(page.locator('#home-start-cta')).toBeVisible();
  await expect(page.locator('#social-proof')).toHaveCount(0);
});
