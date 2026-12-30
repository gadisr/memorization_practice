import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B', photoURL: null };

const SHORT_EDGE_SET = '/drill?drill=EDGE_NOTATION_DRILL&count=5';
const ACTIVITY = '/drill?activity=blindfold-solve';
const ALL_DRILLS = [
  'FLASH_PAIRS',
  'EDGE_NOTATION_DRILL',
  'CORNER_NOTATION_DRILL',
  'EDGE_TRACING_DRILL',
  'CORNER_TRACING_DRILL',
  'EDGE_MEMORIZATION',
  'CORNER_MEMORIZATION',
  'ALGORITHM_DRILL',
  'LETTER_EXECUTION',
  'BLIND_SEQUENCE'
] as const;

test.use({ timezoneId: 'America/New_York' });
test.describe.configure({ timeout: 180_000 });

async function gradeShortEdgeSet(page: Page, answer = 'z'): Promise<void> {
  await page.goto(SHORT_EDGE_SET);
  await page.locator('#start-btn').click();
  await expect(page.locator('#notation-input')).toBeFocused();
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await page.locator('#notation-input').fill(answer);
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

async function reflectOnNotation(page: Page, note: string): Promise<void> {
  await page.locator('#notation-note-details summary').click();
  const form = page.locator('[data-drill-feedback]');
  await expect(form).toBeVisible();
  await expect(form).toContainText(/What did you struggle with\? \(optional\)/);
  await expect(page.locator('#notation-notes-input')).toHaveCount(0);
  await form.locator('input[value="letter-recall"]').check();
  await form.locator('textarea').fill(note);
  await form.locator('[data-feedback-save]').click();
  await expect(form.locator('[data-feedback-status]')).toContainText(/saved/i);
}

async function saveGradedSet(page: Page, note?: string): Promise<void> {
  await gradeShortEdgeSet(page);
  if (note) await reflectOnNotation(page, note);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.locator('#result-continue-btn').click();
  await expect(page.locator('#stats-screen')).toBeVisible();
}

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

async function logAttempt(page: Page, options: {
  mode?: string;
  outcome: string;
  symptom?: string;
  comment?: string;
}): Promise<void> {
  if (!page.url().includes('activity=blindfold-solve')) await page.goto(ACTIVITY);
  await page.locator('#log-attempt-btn').click();
  await page.locator(`#attempt-mode-${options.mode ?? 'independent'}`).click();
  await page.locator(`#attempt-outcome-${options.outcome}`).click();
  if (options.symptom) await page.locator(`#attempt-symptom-${options.symptom}`).click();
  if (options.comment !== undefined) await page.locator('#attempt-comment').fill(options.comment);
  await page.locator('#attempt-save-btn').click();
  await expect(page.locator('#attempt-journal-status')).toContainText(/saved/i);
}

async function expectHiddenWeekly(page: Page): Promise<void> {
  const weekly = page.locator('#weekly-practice');
  await expect(weekly).toBeHidden();
  await expect(weekly.locator('[data-week-day]')).toHaveCount(0);
  await expect(page.locator('#weekly-target')).toHaveCount(0);
}

async function expectFirstDay(page: Page): Promise<void> {
  const weekly = page.locator('#weekly-practice');
  await expect(weekly).toBeVisible();
  await expect(weekly).toHaveAttribute('data-weekly-visibility', 'first-day');
  await expect(weekly).toContainText('First learning day');
  await expect(weekly.locator('[data-week-day]')).toHaveCount(0);
  await expect(page.locator('#weekly-target')).toHaveCount(0);
  await expect(weekly).not.toContainText(/sign in|register|create an account/i);
}

async function expectGuestCalendar(page: Page): Promise<void> {
  const weekly = page.locator('#weekly-practice');
  await expect(weekly).toBeVisible();
  await expect(weekly).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(weekly.locator('[data-week-day]')).toHaveCount(7);
  await expect(page.locator('#weekly-target')).toBeVisible();
  await expect(weekly).toContainText('Saved on this device. Sign in to back up and sync your progress.');
}

test('a new guest can grade, reflect, earn weekly visibility, import, recover a solve miss, correct history and switch accounts', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));

  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toBeVisible();
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await expectHiddenWeekly(page);

  await saveGradedSet(page, 'Need the side names');
  await page.goto('/');
  await expectFirstDay(page);
  await expect(page.locator('#registration-prompt-container')).toBeHidden();
  await page.goto('/stats');
  await page.locator('#stats-sessions-tbody tr').first().click();
  await expect(page.locator('#session-detail-body')).toContainText('Need the side names');
  await expect(page.locator('#session-detail-body img')).toHaveCount(0);

  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await page.goto('/drill');
  await expect(page.locator('#daily-plan-drill')).toContainText(/Review eight edge stickers|due today/i);
  await expect(page.locator('#sticker-review-panel')).toBeHidden();
  await page.locator('#sticker-review-chooser').click();
  await expect(page.locator('#sticker-review-panel')).toBeVisible();
  await page.locator('#start-edge-review-btn').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  await answerReviewSet(page);
  await page.locator('#notation-note-details summary').click();
  await expect(page.locator('[data-drill-feedback]')).toBeVisible();
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.locator('#result-continue-btn').click();
  await expect(page.locator('#stats-screen')).toBeVisible();

  await page.goto('/');
  await expectGuestCalendar(page);
  await expect(page.locator('#weekly-practice [data-week-day="2026-06-10"]')).toHaveAttribute('data-learned', 'true');
  await expect(page.locator('#weekly-practice [data-week-day="2026-06-11"]')).toHaveAttribute('data-learned', 'true');
  const invitation = page.locator('#registration-prompt-container');
  await expect(invitation).toBeVisible();
  await expect(invitation).toContainText(/two days|Sign in to back up your progress/i);

  await page.goto('/intro.html');
  await page.goto('/');
  await signIn(page, learnerA);
  await expect(page.locator('#guest-progress-offer')).toBeVisible();
  await page.locator('#import-guest-progress').click();
  await expect.poll(() => backend.records.get('learner-a')?.notation.length ?? 0).toBeGreaterThan(0);
  await expect.poll(() => backend.records.get('learner-a')?.reviews.length ?? 0).toBeGreaterThan(0);
  await expect.poll(() => backend.records.get('learner-a')?.feedback.filter(row => !row.deleted).length ?? 0).toBeGreaterThan(0);
  expect(backend.records.get('learner-b')?.notation ?? []).toHaveLength(0);
  await page.goto('/');
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(page.locator('#weekly-practice')).not.toContainText('Saved on this device. Sign in to back up and sync your progress.');

  await page.goto(ACTIVITY);
  await logAttempt(page, { outcome: 'unsuccessful', symptom: 'lost-memo', comment: 'lost the story' });
  await expect(page.locator('#attempt-recovery')).toContainText(/shorter story/i);
  await page.goto('/');
  await page.reload();
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await page.locator('#daily-plan a').click();
  await expect(page.locator('#daily-plan-full')).toContainText(/shorter story|recall set|Lesson 5/i);
  await page.goto(ACTIVITY);
  await page.locator('#attempt-recovery-try-now').click();
  await expect(page.locator('#attempt-recovery-status')).toContainText(/try now/i);

  await logAttempt(page, { outcome: 'solved' });
  await expect(page.locator('#attempt-consistency-opt-in')).toBeVisible();
  await page.locator('#attempt-history [data-edit-attempt]').first().click();
  await page.locator('#attempt-outcome-unsuccessful').click();
  await page.locator('#attempt-symptom-unsure').click();
  await page.locator('#attempt-save-btn').click();
  await expect(page.locator('#attempt-history')).toContainText(/unsuccessful/i);
  await expect(page.locator('#attempt-consistency-opt-in')).toHaveCount(0);

  await page.goto('/stats');
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await expect(page.locator('#attempt-history')).toContainText(/unsuccessful/i);
  await expect(page.locator('#attempt-history li')).toHaveCount(2);
  const correctedId = await page.locator('#attempt-history [data-delete-attempt]').first().getAttribute('data-delete-attempt');
  expect(correctedId).toBeTruthy();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#attempt-history [data-delete-attempt]').first().click();
  await expect(page.locator('#attempt-history li')).toHaveCount(1);
  await expect(page.locator(`#attempt-history [data-delete-attempt="${correctedId}"]`)).toHaveCount(0);
  await expect(page.locator('#attempt-history')).toContainText(/lost the story/i);

  await signOut(page);
  await signIn(page, learnerB);
  await page.goto(ACTIVITY);
  await expect(page.locator('#attempt-history')).not.toContainText(/lost the story|unsuccessful|lost the memo/i);
  await page.goto('/stats');
  await expect(page.locator('body')).not.toContainText('Need the side names');
  expect(backend.records.get('learner-b')?.attempts ?? []).toHaveLength(0);
  expect(backend.records.get('learner-a')?.attempts.length ?? 0).toBeGreaterThan(0);
});

test('keep separate leaves guest course progress on this device after the calendar unlocks', async ({ page }) => {
  await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/intro.html');
  await page.goto('/');
  await expectGuestCalendar(page);
  await signIn(page, learnerA);
  await expect(page.locator('#guest-progress-offer')).toBeVisible();
  await page.locator('#keep-guest-progress').click();
  await page.reload();
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'calendar');
  await signOut(page);
  await page.goto('/');
  await expectHiddenWeekly(page);
});

test('360px, desktop, keyboard, offline reload and duplicate actions stay usable', async ({ page, context }) => {
  await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toBeVisible();
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(8);

  await page.goto(SHORT_EDGE_SET);
  await page.locator('#start-btn').focus();
  await expect(page.locator('#start-btn')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#notation-input')).toBeFocused();
  await page.keyboard.type('a');
  await page.keyboard.press('Enter');
  await expect(page.locator('#notation-feedback')).toBeVisible();

  await saveGradedSet(page, 'Need a clearer image of the side');
  await page.goto('/');
  await expectFirstDay(page);
  overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(8);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/drill');
  await expect(page.locator('#daily-plan-start')).toBeVisible();
  await expect(page.locator('#choose-another-drill')).toBeVisible();
  await expect(page.locator('#blindfold-solve-chooser')).toBeVisible();

  await page.goto(ACTIVITY);
  await page.locator('#log-attempt-btn').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#attempt-log-form')).toBeVisible();
  await page.locator('#attempt-outcome-unsuccessful').focus();
  await page.keyboard.press('Enter');
  await page.locator('#attempt-symptom-lost-memo').click();
  await page.locator('#attempt-save-btn').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#attempt-journal-status')).toContainText(/saved/i);

  await page.goto('/');
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller) || document.readyState === 'complete');
  const planId = await page.locator('#daily-plan').getAttribute('data-plan-id');
  await context.setOffline(true);
  await page.reload();
  await expectFirstDay(page);
  await expect(page.locator('#daily-plan')).toHaveAttribute('data-plan-id', planId!);
  await page.goto(ACTIVITY);
  await expect(page.locator('#attempt-history')).toContainText(/unsuccessful/i);
  await context.setOffline(false);

  await page.goto(SHORT_EDGE_SET);
  await gradeShortEdgeSet(page, 'a');
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.locator('#result-continue-btn').click();
  await expect(page.locator('#stats-screen')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length)).toBeGreaterThan(0);
});

test('course, ten drills, smart-cube opt-in, stats, mail preferences and the coaching switch still work', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));

  await page.goto('/tutorials');
  await expect(page.getByRole('heading', { name: /tutorials/i })).toBeVisible();
  await expect(page.locator('#tutorials-guides-grid a[href="/intro.html"]')).toBeVisible();
  await page.goto('/');
  await page.locator('a[data-route="/tutorials"]').first().click();
  await expect(page.locator('#tutorials-screen')).toBeVisible();
  await expect(page.locator('#tutorials-guides-grid')).toContainText('Tracing');
  await page.goto('/intro.html');
  await expect(page.locator('body')).toContainText(/lesson|blind/i);

  await page.goto('/drill');
  for (const drill of ALL_DRILLS) {
    await page.goto('/drill');
    const choice = page.locator(`[data-drill-choice="${drill}"]`);
    await page.locator('[data-drill-group]').filter({ has: choice }).locator('summary').click();
    await choice.click();
    await expect(page.locator('#drill-select')).toHaveValue(drill);
    if (drill === 'ALGORITHM_DRILL' || drill === 'LETTER_EXECUTION' || drill === 'BLIND_SEQUENCE') {
      await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
      await expect(page.locator('#start-btn')).toBeHidden();
    } else {
      await expect(page.locator('#start-btn')).toBeVisible();
    }
  }
  await page.goto('/drill?drill=ALGORITHM_DRILL');
  await expect(page.locator('#smart-cube-count')).toHaveValue('6');
  await expect(page.locator('#algorithm-choice option')).toHaveText(['Edge swap', 'Corner swap', 'Parity', 'All three in order']);
  await page.locator('#algorithm-choice').selectOption('Parity');
  await page.locator('#algorithm-guide').check();
  await expect(page.locator('#smart-cube-pieces')).toHaveCount(0);
  await page.goto('/drill?drill=LETTER_EXECUTION');
  await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('[data-drill-feedback]')).toHaveCount(0);

  await saveGradedSet(page);
  await page.goto('/stats');
  await expect(page.locator('#stats-screen')).toBeVisible();
  await expect(page.locator('#stats-sessions-tbody tr').first()).toBeVisible();

  await page.goto('/');
  await expect(page.locator('#daily-plan')).toBeVisible();
  await page.goto('/settings');
  await page.locator('#coaching-switch').click();
  await page.goto('/');
  await expect(page.locator('#daily-plan')).toHaveCount(0);
  await expect(page.locator('#home-daily-action')).toBeVisible();
  await page.goto('/settings');
  await page.locator('#coaching-switch').click();
  await page.goto('/');
  await expect(page.locator('#daily-plan')).toBeVisible();
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'first-day');

  await page.goto('/settings');
  await signIn(page, learnerA);
  const prefs = page.locator('#settings-mail-preferences');
  await expect(prefs).toBeVisible();
  await expect(page.locator('#mail-pref-welcome')).not.toBeChecked();
  await expect(page.locator('#mail-pref-reminder')).not.toBeChecked();
  await expect(page.locator('#mail-pref-recap')).not.toBeChecked();
  await page.locator('#mail-pref-welcome').check();
  await page.locator('#mail-pref-save').click();
  await expect.poll(() => backend.records.get('learner-a')?.mail?.welcome).toBe(true);
  await page.locator('#mail-pref-unsubscribe').click();
  await expect.poll(() => backend.records.get('learner-a')?.mail?.unsubscribed).toBe(true);
  await expect(page.locator('#settings-mail-status')).toContainText(/unsubscribed/i);
});

test('tracing feedback can be edited later from history without creating a session', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/drill?drill=EDGE_TRACING_DRILL');
  await page.locator('#start-btn').click();
  await expect(page.locator('#tracing-sequence')).toBeVisible();
  await page.locator('#tracing-sequence').fill('a b c');
  await page.locator('#submit-tracing').click();
  await expect(page.locator('#tracing-results')).toBeVisible();
  await page.locator('#tracing-note-details summary').click();
  await expect(page.locator('[data-drill-feedback] input[value="cycle-break"]')).toBeVisible();
  await page.locator('[data-drill-feedback] textarea').fill('Lost the first break');
  await page.locator('[data-drill-feedback] [data-feedback-save]').click();
  await expect(page.locator('[data-drill-feedback] [data-feedback-status]')).toContainText(/saved/i);

  await page.goto('/stats');
  await expect(page.locator('#tracing-history')).toBeVisible();
  await expect(page.locator('#tracing-history')).toContainText(/Edge Tracing/i);
  await page.locator('#tracing-history [data-tracing-result]').first().click();
  await expect(page.locator('#session-detail-body')).toContainText('Lost the first break');
  await page.locator('#session-detail-body [data-feedback-edit]').click();
  await page.locator('#session-detail-body textarea').fill('<img src=x onerror=alert(1)>');
  await page.locator('#session-detail-body [data-feedback-save]').click();
  await expect(page.locator('#session-detail-body')).toContainText('<img src=x onerror=alert(1)>');
  await expect(page.locator('#session-detail-body img')).toHaveCount(0);
  const sessions = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_trainer_session_') || key.startsWith('bld_notation_session_')).length);
  expect(sessions).toBe(0);
});
