import { test, expect, type Page } from '@playwright/test';

async function startShortEdgeDrill(page: Page): Promise<void> {
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
  await page.locator('#start-btn').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
}

async function answerAndAdvance(page: Page, piece: number, total: number): Promise<void> {
  await page.locator('#notation-input').fill('a');
  await page.locator('#notation-submit').click();
  await expect(page.locator('#notation-feedback')).toBeVisible();
  if (piece < total) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece + 1} of ${total}`);
  }
}

test.describe('Notation drill input', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem('pw-storage-ready')) return;
      window.localStorage.clear();
      window.sessionStorage.clear();
      window.sessionStorage.setItem('pw-storage-ready', '1');
    });
  });

  test('empty Enter does not submit a blank answer', async ({ page }) => {
    await startShortEdgeDrill(page);
    await page.locator('#notation-input').press('Enter');
    await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
    await expect(page.locator('#notation-feedback')).toHaveClass(/hidden/);
    await expect(page.locator('#notation-results-screen')).toHaveClass(/hidden/);
  });

  test('repeated Enter during feedback advances only one piece', async ({ page }) => {
    await startShortEdgeDrill(page);
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-input').press('Enter');
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.locator('#notation-input').press('Enter');
    await page.locator('#notation-input').press('Enter');
    await page.locator('#notation-input').press('Enter');
    await expect(page.locator('#notation-counter')).toHaveText('Piece 2 of 5');
    await expect(page.locator('#notation-feedback')).toHaveClass(/hidden/);

    for (let piece = 2; piece <= 5; piece++) {
      await answerAndAdvance(page, piece, 5);
    }

    await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#notation-results-container')).not.toContainText('(no answer)');
    await expect(page.locator('#notation-results-container .attempt-item')).toHaveCount(5);
  });

  test('cancelling during feedback and restarting begins on piece 1', async ({ page }) => {
    await startShortEdgeDrill(page);
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();

    page.once('dialog', dialog => dialog.accept());
    await page.locator('#cancel-notation-btn').click();
    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
    await page.locator('#start-btn').click();
    await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
    await page.waitForTimeout(1100);
    await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
    await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  });
});
