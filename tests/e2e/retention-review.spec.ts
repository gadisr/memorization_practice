import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };

test.use({ timezoneId: 'America/New_York' });

async function answerReviewSet(page: Page, fill = 'a'): Promise<void> {
  for (let step = 0; step < 20; step++) {
    if (await page.locator('#notation-results-screen').evaluate(node => !node.classList.contains('hidden'))) return;
    await expect(page.locator('#notation-input')).toBeVisible();
    await page.locator('#notation-input').fill(fill);
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

test('a guest can start the eight-sticker review from /drill and see the next due date', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/drill');
  await page.locator('#sticker-review-chooser').click();
  const review = page.locator('#sticker-review-panel');
  await expect(review).toBeVisible();
  await expect(page.locator('#sticker-review-status')).toContainText(/due|Mixed practice/i);
  await page.locator('#start-edge-review-btn').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#notation-timer')).toHaveClass(/hidden/);
  await answerReviewSet(page);
  const results = page.locator('#notation-result-summary');
  await expect(results).toBeVisible();
  await expect(results).toContainText(/Next review/i);
  await expect(results).toContainText(/correct|miss/i);
  await expect(page.locator('#notation-review-outcome')).not.toContainText(/Next review/i);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.goto('/drill?activity=sticker-review');
  await expect(page.locator('#sticker-review-next-due')).toContainText('2026-06-11');
});

test('repeating the review on the same date keeps the same eight stickers', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/drill?activity=sticker-review');
  await page.locator('#start-edge-review-btn').click();
  const first: string[] = [];
  for (let piece = 1; piece <= 8; piece++) {
    await expect(page.locator('#notation-counter')).toContainText(`Piece ${piece} of`);
    first.push(await page.locator('#notation-sticker-hint').innerText());
    await page.locator('#notation-input').fill('z');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await page.goto('/drill?activity=sticker-review');
  await page.locator('#start-edge-review-btn').click();
  const second: string[] = [];
  for (let piece = 1; piece <= 8; piece++) {
    await expect(page.locator('#notation-counter')).toContainText(`Piece ${piece} of`);
    second.push(await page.locator('#notation-sticker-hint').innerText());
    await page.locator('#notation-input').fill('z');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  expect(second).toEqual(first);
});

test('a signed-in review stays on the account after reload', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await page.goto('/drill?activity=sticker-review');
  await page.locator('#start-corner-review-btn').click();
  await answerReviewSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expect.poll(() => backend.records.get('learner-a')?.reviews?.length ?? 0).toBeGreaterThan(0);
  await page.reload();
  await page.goto('/drill?activity=sticker-review');
  await expect(page.locator('#sticker-review-next-due')).toBeVisible();
});
