import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B', photoURL: null };

test.use({ timezoneId: 'America/New_York' });

async function finishFlashPairs(page: Page): Promise<void> {
  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await page.locator('#pair-count').fill('2');
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('[data-drill-feedback]')).toHaveCount(0);
  await page.locator('#next-btn').click();
  await page.locator('#next-btn').click();
  await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);
  await page.locator('input[name="quality"][value="3"]').check();
  await page.locator('#empty-recall-btn').click();
  await expect(page.locator('#recall-feedback')).toBeVisible();
  await expect(page.locator('#session-result-actions')).toBeVisible();
  await page.locator('#rating-note-details summary').click();
}

async function finishNotation(page: Page, drill: string): Promise<void> {
  await page.goto(`/drill?drill=${drill}&count=5`);
  await page.locator('#start-btn').click();
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await page.locator('#notation-input').fill(drill.startsWith('CORNER') ? 'A' : 'a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.locator('#notation-note-details summary').click();
}

async function finishTracing(page: Page, drill: string, sequence: string): Promise<void> {
  await page.goto(`/drill?drill=${drill}`);
  await page.locator('#start-btn').click();
  await expect(page.locator('#tracing-sequence')).toBeVisible();
  await expect(page.locator('[data-drill-feedback]')).toHaveCount(0);
  await page.locator('#tracing-sequence').fill(sequence);
  await page.locator('#submit-tracing').click();
  await expect(page.locator('#tracing-results')).toBeVisible();
  await page.locator('#tracing-note-details summary').click();
}

async function finishMemo(page: Page, drill: string): Promise<void> {
  await page.goto(`/drill?drill=${drill}&count=2`);
  await page.locator('#pair-count').fill('2');
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  await page.locator('#next-btn').click();
  await page.locator('#next-btn').click();
  await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);
  await page.locator('input[name="quality"][value="3"]').check();
  await page.locator('#empty-recall-btn').click();
  await expect(page.locator('#session-result-actions')).toBeVisible();
  await page.locator('#rating-note-details summary').click();
}

test('flash pairs shows optional feedback after the graded result and saves an empty form', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await finishFlashPairs(page);
  const form = page.locator('[data-drill-feedback]');
  await expect(form).toBeVisible();
  await expect(form).toContainText(/What did you struggle with\? \(optional\)/);
  await expect(form.locator('[data-feedback-save]')).toBeHidden();
  await expect(page.locator('#notes-input')).toHaveCount(0);
  await page.locator('#practice-again-btn').click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_drill_feedback_v1') || '{"items":[]}').items);
  expect(saved.filter((row: { deleted?: boolean }) => !row.deleted)).toHaveLength(0);
});

test('a guest can save tags and a private note once, then edit them from history', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await finishFlashPairs(page);
  await page.locator('[data-drill-feedback] input[value="image-recall"]').check();
  await page.locator('[data-drill-feedback] textarea').fill('Need a clearer image');
  await page.locator('[data-drill-feedback] [data-feedback-save]').click();
  await expect(page.locator('[data-drill-feedback] [data-feedback-status]')).toContainText(/saved/i);
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
  const items = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_drill_feedback_v1') || '{"items":[]}').items
    .filter((row: { deleted?: boolean }) => !row.deleted));
  expect(items).toHaveLength(1);
  expect(items[0].note).toBe('Need a clearer image');
  await page.goto('/stats');
  await page.locator('#stats-sessions-tbody tr').first().click();
  await expect(page.locator('#session-detail-body')).toContainText('Need a clearer image');
  await page.locator('#session-detail-body [data-feedback-edit]').click();
  await page.locator('#session-detail-body textarea').fill('<img src=x onerror=alert(1)>');
  await page.locator('#session-detail-body [data-feedback-save]').click();
  await expect(page.locator('#session-detail-body')).toContainText('<img src=x onerror=alert(1)>');
  await expect(page.locator('#session-detail-body img')).toHaveCount(0);
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#session-detail-body [data-feedback-delete]').click();
  await expect(page.locator('#session-detail-body')).not.toContainText('<img src=x onerror=alert(1)>');
});

test('notation, review, tracing and memorization results all offer drill-specific tags', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await finishNotation(page, 'EDGE_NOTATION_DRILL');
  await expect(page.locator('[data-drill-feedback]')).toBeVisible();
  await expect(page.locator('[data-drill-feedback] input[value="sticker-side"]')).toBeVisible();
  await expect(page.locator('#notation-notes-input')).toHaveCount(0);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);

  await page.goto('/drill');
  await page.locator('#sticker-review-chooser').click();
  await page.locator('#start-corner-review-btn').click();
  for (let step = 0; step < 20; step++) {
    if (await page.locator('#notation-results-screen').evaluate(node => !node.classList.contains('hidden'))) break;
    await page.locator('#notation-input').fill('A');
    await page.locator('#notation-submit').click();
    await page.waitForTimeout(1100);
  }
    await page.locator('#notation-note-details summary').click();
    await expect(page.locator('[data-drill-feedback] input[value="letter-recall"]')).toBeVisible();
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);

  await finishNotation(page, 'CORNER_NOTATION_DRILL');
  await expect(page.locator('[data-drill-feedback] input[value="orientation"]')).toBeVisible();
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);

  await finishTracing(page, 'EDGE_TRACING_DRILL', 'a b c');
  await expect(page.locator('[data-drill-feedback] input[value="cycle-break"]')).toBeVisible();
  await expect(page.locator('[data-drill-feedback] [data-feedback-save]')).toBeHidden();
  await page.locator('[data-drill-feedback] input[value="cycle-break"]').check();
  await page.locator('[data-drill-feedback] [data-feedback-save]').click();

  await finishTracing(page, 'CORNER_TRACING_DRILL', 'A B C');
  await expect(page.locator('[data-drill-feedback] input[value="buffer"]')).toBeVisible();

  await finishMemo(page, 'EDGE_MEMORIZATION');
  await expect(page.locator('[data-drill-feedback] input[value="lost-memo"]')).toBeVisible();

  await finishMemo(page, 'CORNER_MEMORIZATION');
  await expect(page.locator('[data-drill-feedback] input[value="concentration"]')).toBeVisible();
});

test('smart cube setup has no feedback prompt and letter execution tags stay drill-specific', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/drill?drill=LETTER_EXECUTION');
  await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('[data-drill-feedback]')).toHaveCount(0);
  await page.goto('/drill?drill=BLIND_SEQUENCE');
  await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('[data-drill-feedback]')).toHaveCount(0);
  await page.evaluate(() => {
    const sessions = [{
      id: 'cube-1',
      date: '2026-06-10T16:00:00.000Z',
      drillType: 'LETTER_EXECUTION',
      pairCount: 2,
      pairs: [],
      timings: [1],
      averageTime: 1,
      recallAccuracy: 50,
      notes: '1 of 2 letters.'
    }];
    localStorage.setItem('bld_trainer_sessions', JSON.stringify(sessions));
    localStorage.setItem('bld_drill_feedback_v1', JSON.stringify({
      version: 1,
      items: [{
        sourceKind: 'session',
        sourceId: 'cube-1',
        drillType: 'LETTER_EXECUTION',
        tags: ['setup'],
        note: 'Setup felt slow',
        version: 1,
        deleted: false
      }]
    }));
  });
  await page.goto('/stats');
  await page.locator('#stats-sessions-tbody tr').first().click();
  await expect(page.locator('#session-detail-body')).toContainText('1 of 2 letters.');
  await expect(page.locator('#session-detail-body')).toContainText('Setup felt slow');
});

test('feedback stays usable at 360px and does not require typing', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await finishFlashPairs(page);
  const form = page.locator('[data-drill-feedback]');
  await expect(form).toBeVisible();
  await expect(form.locator('[data-feedback-save]')).toBeHidden();
  const box = await form.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(360);
  await page.locator('[data-drill-feedback] input[value="other"]').check();
  await expect(form.locator('[data-feedback-save]')).toBeVisible();
  await page.locator('[data-drill-feedback] [data-feedback-save]').click();
  await expect(page.locator('[data-drill-feedback] [data-feedback-status]')).toContainText(/saved/i);
});

test('a signed-in learner migrates guest feedback with the session and another account cannot see it', async ({ page }) => {
  await installFakeAccounts(page, [learnerA, learnerB]);
  await finishFlashPairs(page);
  await page.locator('[data-drill-feedback] textarea').fill('Guest only note');
  await page.locator('[data-drill-feedback] [data-feedback-save]').click();
  await expect(page.locator('[data-drill-feedback] [data-feedback-status]')).toContainText(/saved/i);
  await signIn(page, learnerA);
  await page.goto('/stats');
  await page.locator('#stats-sessions-tbody tr').first().click();
  await expect(page.locator('#session-detail-body')).toContainText('Guest only note');
  await signOut(page);
  await signIn(page, learnerB);
  await page.goto('/stats');
  await expect(page.locator('body')).not.toContainText('Guest only note');
});

test('account switch does not attach a draft to the next learner', async ({ page }) => {
  await installFakeAccounts(page, [learnerA, learnerB]);
  await page.goto('/');
  await signIn(page, learnerA);
  await finishFlashPairs(page);
  await page.locator('[data-drill-feedback] textarea').fill('Learner A draft');
  await signOut(page);
  await signIn(page, learnerB);
  await finishFlashPairs(page);
  await expect(page.locator('[data-drill-feedback] textarea')).toHaveValue('');
});
