import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B', photoURL: null };
const SHORT_EDGE_SET = '/drill?drill=EDGE_NOTATION_DRILL&count=5';

test.use({ timezoneId: 'America/New_York' });

async function gradeShortEdgeSet(page: Page, missLast = false): Promise<void> {
  await page.goto(SHORT_EDGE_SET);
  await page.locator('#start-btn').click();
  await expect(page.locator('#notation-input')).toBeFocused();
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    const fill = missLast && piece === 5 ? 'b' : 'a';
    await page.locator('#notation-input').fill(fill);
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

async function notationCount(page: Page): Promise<number> {
  return page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length);
}

async function waitForSavedNotation(page: Page, count = 1): Promise<void> {
  await expect.poll(() => notationCount(page)).toBe(count);
}

test('a graded guest set saves once without a manual Save and shows one compact summary', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page, true);
  await waitForSavedNotation(page);
  await expect(page.getByRole('button', { name: 'Save & Continue' })).toHaveCount(0);
  const summary = page.locator('#notation-result-summary, #result-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText(/\/ 5 correct/);
  await expect(summary).toContainText(/% accuracy/);
  await expect(page.locator('#result-continue-btn')).toBeVisible();
  await expect(page.locator('#notation-practice-again-btn')).toBeVisible();
  await expect(page.locator('#result-review, details').filter({ hasText: 'Review answers' }).first()).toBeVisible();
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved/);
  await expect(summary).toBeFocused();
  expect(await notationCount(page)).toBe(1);
});

test('Continue does not save again and Practice again starts a new eligible session', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await waitForSavedNotation(page);
  const firstId = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(item => item.startsWith('bld_notation_session_'));
    return key ? JSON.parse(localStorage.getItem(key) || '{}').id : null;
  });
  await page.locator('#notation-practice-again-btn').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  for (let piece = 1; piece <= 5; piece++) {
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await waitForSavedNotation(page, 2);
  const ids = await page.evaluate(() => Object.keys(localStorage)
    .filter(key => key.startsWith('bld_notation_session_'))
    .map(key => JSON.parse(localStorage.getItem(key) || '{}').id));
  expect(new Set(ids).size).toBe(2);
  expect(ids).toContain(firstId);
  await page.locator('#result-continue-btn').click();
  await expect(page).toHaveURL(/\/stats|\/drill/);
  expect(await notationCount(page)).toBe(2);
});

test('a failed save keeps the result, reports failure and Retry stores it once', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA], { 'learner-a': { notationWriteStatus: 503 } });
  const account = backend.records.get('learner-a')!;
  await page.goto('/');
  await signIn(page, learnerA);
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Save failed|Pending sync/);
  await expect(page.locator('#retry-save-notation-btn')).toBeVisible();
  expect(account.notation).toHaveLength(0);
  await expect(page.locator('#notation-result-summary, #result-summary')).toBeVisible();
  account.notationWriteStatus = 200;
  await page.locator('#retry-save-notation-btn').click();
  await expect.poll(() => account.notation.length).toBe(1);
  await expect(page.locator('#result-save-status')).toContainText(/Saved|Pending sync|Saved on this device/);
  expect(account.notation).toHaveLength(1);
});

test('Undo save asks for confirmation and removes only this result', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await waitForSavedNotation(page);
  await gradeShortEdgeSet(page);
  await waitForSavedNotation(page, 2);
  await page.locator('#undo-result-btn').click();
  await expect.poll(() => notationCount(page)).toBe(1);
  const leftover = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_practice_activities_v1') || '{}').entries
    ?.map((entry: { activity: { outcome?: string } }) => entry.activity.outcome) ?? []);
  expect(leftover.filter((outcome: string) => outcome === 'saved')).toHaveLength(1);
  expect(leftover).toContain('discarded');
});

test('cancelling an unfinished set does not save a result', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await page.goto(SHORT_EDGE_SET);
  await page.locator('#start-btn').click();
  await page.locator('#notation-input').fill('a');
  await page.locator('#notation-submit').click();
  await page.locator('#cancel-notation-btn').click();
  expect(await notationCount(page)).toBe(0);
});

test('a lesson set stays on results after the automatic save and Continue follows the lesson', async ({ page }) => {
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5');
  await page.locator('#start-btn').click();
  for (let piece = 1; piece <= 5; piece++) {
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
  await waitForSavedNotation(page);
  await expect(page).not.toHaveURL(/\/stats/);
  await expect(page.locator('#notation-continue-btn')).toBeVisible();
  await page.locator('#notation-continue-btn').click();
  await expect(page).toHaveURL(/CORNER_NOTATION_DRILL|lettering-system|tutorials/);
  expect(await notationCount(page)).toBe(1);
});

test('recall drills still require learner input and a quality rating before they save', async ({ page }) => {
  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await page.locator('#start-btn').click();
  await page.locator('#next-btn').click();
  await page.locator('#next-btn').click();
  await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('bld_trainer_sessions') || '[]').length);
  expect(await saved()).toBe(0);
  await page.locator('#empty-recall-btn').click();
  expect(await saved()).toBe(0);
  await page.locator('input[name="quality"][value="3"]').check();
  await page.locator('#empty-recall-btn').click();
  await expect.poll(saved).toBe(1);
  await expect(page.locator('#rating-continue-btn')).toBeVisible();
  await expect(page.locator('#practice-again-btn')).toBeVisible();
});

test('tracing and a discarded owner stay isolated after undo', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await page.goto('/');
  await signIn(page, learnerA);
  await page.goto('/drill?drill=EDGE_TRACING_DRILL');
  await page.locator('#start-btn').click();
  await page.locator('#tracing-sequence').fill('a b c');
  await page.locator('#submit-tracing').click();
  await expect(page.locator('#tracing-results')).toBeVisible();
  await expect(page.locator('#tracing-continue-btn')).toBeVisible();
  await expect.poll(() => backend.records.get('learner-a')?.traces.length ?? 0).toBe(1);
  await page.locator('#tracing-undo-btn').click();
  await expect.poll(() => backend.records.get('learner-a')?.traces.length ?? 0).toBe(0);
  await signIn(page, learnerB);
  expect(backend.records.get('learner-b')?.traces ?? []).toHaveLength(0);
});
