import { expect, test } from '@playwright/test';
import { installFakeAccounts } from './fake-account';

test.beforeEach(async ({ page }) => {
  await installFakeAccounts(page, []);
});

test('catalog gives one recommendation and hides setup until a drill is selected', async ({ page }) => {
  await page.goto('/drill');
  await expect(page.locator('#daily-plan-drill button')).toHaveCount(1);
  await expect(page.locator('#daily-plan-start')).toHaveText('Open Lesson 1');
  await expect(page.locator('#daily-plan-drill')).toContainText('Recommended for you');
  await expect(page.locator('#drill-catalog-choices').locator(':scope > *')).toHaveCount(6);
  await expect(page.locator('#drill-configuration')).toBeHidden();
  await expect(page.locator('#sticker-review-panel')).toBeHidden();
  await expect(page.locator('#blindfold-solve-activity')).toBeHidden();
  await page.locator('[data-drill-group="Letter recognition"] summary').click();
  await page.locator('[data-drill-choice="EDGE_NOTATION_DRILL"]').click();
  await expect(page.locator('#drill-browser')).toBeHidden();
  await expect(page.locator('#drill-configuration-title')).toHaveText('Edge Notation');
  await expect(page.locator('#start-btn')).toBeVisible();
  await page.locator('#notation-count-presets a', { hasText: '5' }).click();
  await expect(page.locator('#pair-count')).toHaveValue('5');
  await page.reload();
  await expect(page.locator('#pair-count')).toHaveValue('5');
  await page.locator('#drill-back').click();
  await expect(page.locator('#drill-catalog')).toBeVisible();
  await expect(page).toHaveURL(/\/drill$/);
  await page.goBack();
  await expect(page.locator('#pair-count')).toHaveValue('5');
});

test('deep links, review and physical solve each get a focused page', async ({ page }) => {
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5');
  await expect(page.locator('#drill-browser')).toBeHidden();
  await expect(page.locator('#lesson-practice-bar')).toBeVisible();
  await expect(page.locator('#pair-count')).toHaveValue('5');
  await expect(page.locator('#notation-count-presets')).toBeHidden();
  await page.locator('#drill-back').click();
  await page.locator('#sticker-review-chooser').click();
  await expect(page.locator('#sticker-review-panel')).toBeVisible();
  await expect(page.locator('#drill-browser')).toBeHidden();
  await expect(page.locator('#drill-configuration')).toBeHidden();
  await page.locator('#drill-back').click();
  await page.locator('#blindfold-solve-chooser').click();
  await expect(page.locator('#log-attempt-btn')).toBeVisible();
  await expect(page.locator('#drill-browser')).toBeHidden();
  await expect(page.locator('#sticker-review-panel')).toBeHidden();
  await expect(page.locator('#drill-configuration')).toBeHidden();
});

test('manual catalog is usable with keyboard, a narrow viewport and coaching disabled', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/drill?coach=0');
  await expect(page.locator('#daily-plan-drill')).toHaveCount(0);
  await expect(page.locator('#drill-catalog')).toBeVisible();
  const summary = page.locator('[data-drill-group="Tracing"] summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-drill-choice="EDGE_TRACING_DRILL"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#drill-configuration-title')).toHaveText('Edge Tracing');
  await expect(page.locator('#drill-count-field')).toBeHidden();
  await expect(page.locator('#start-btn')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a lesson recommendation opens the named lesson', async ({ page }) => {
  await page.goto('/drill');
  await page.getByRole('button', { name: 'Open Lesson 1', exact: true }).click();
  await expect(page).toHaveURL(/\/intro\.html/);
});

test('direct plan link with coaching off keeps access to the catalog', async ({ page }) => {
  await page.goto('/drill?activity=daily-plan&coach=0');
  await expect(page.locator('#plan-disabled')).toBeVisible();
  await page.locator('#drill-back').click();
  await expect(page.locator('#drill-catalog')).toBeVisible();
});

test('daily drill has a stable link and bypasses first-visit lessons', async ({ page }) => {
  await page.goto('/drill');
  const daily = page.locator('#drill-browser a[href="/drill?activity=daily-drill"]');
  await daily.click();
  await expect(page.locator('#drill-browser')).toBeHidden();
  const action = page.locator('#daily-drill-start');
  await expect(action).toHaveText('Start');
  await page.reload();
  await action.click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await expect(page.locator('#lesson-practice-bar')).toBeHidden();
  await page.goBack();
  await expect(page.locator('#daily-drill-start')).toBeVisible();
  await page.locator('#daily-drill-plan').click();
  await expect(page.locator('#daily-plan-full')).toBeVisible();
});

test('daily drill works with coaching off and a mobile menu', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/drill?coach=0');
  await page.locator('#mobile-menu-toggle').click();
  await page.locator('#mobile-menu a', { hasText: 'Daily drill' }).click();
  await expect(page.locator('#daily-drill-start')).toBeVisible();
  await expect(page.locator('#daily-drill-plan')).toBeHidden();
});
