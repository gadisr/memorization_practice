import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B', photoURL: null };

const ACTIVITY = '/drill?activity=blindfold-solve';
const LESSON_6 = '/guides/solving-edges.html';
const LESSON_8 = '/guides/parity.html';
const LESSON_9 = '/guides/first-blind-solve.html';
const LESSON_10 = '/guides/practice-and-troubleshooting.html';

test.use({ timezoneId: 'America/New_York' });

async function logAttempt(page: Page, options: {
  mode?: string;
  outcome: string;
  symptom?: string;
}): Promise<void> {
  await page.locator('#log-attempt-btn').click();
  await page.locator(`#attempt-mode-${options.mode ?? 'independent'}`).click();
  await page.locator(`#attempt-outcome-${options.outcome}`).click();
  if (options.symptom) await page.locator(`#attempt-symptom-${options.symptom}`).click();
  await page.locator('#attempt-save-btn').click();
  await expect(page.locator('#attempt-journal-status')).toContainText(/saved/i);
}

test('a guest logs a guided walkthrough and an independent miss from the dedicated activity', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await page.goto(ACTIVITY);
  await expect(page.locator('#attempt-journal-drill, #blindfold-solve-activity, #log-attempt-btn').first()).toBeVisible();
  await logAttempt(page, { mode: 'guided', outcome: 'solved' });
  await expect(page.locator('#attempt-history')).toContainText(/guided/i);
  await logAttempt(page, { mode: 'independent', outcome: 'unsuccessful', symptom: 'lost-memo' });
  await expect(page.locator('#attempt-recovery')).toContainText(/shorter story/i);
  await expect(page.locator('#attempt-recovery a[href*="improve-visualization-memory"]')).toBeVisible();
});

test('unsure and parity misses offer Lesson 10 and the odd/even exercise', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto(ACTIVITY);
  await logAttempt(page, { outcome: 'unsuccessful', symptom: 'unsure' });
  await expect(page.locator('#attempt-recovery')).toContainText(/eyes open/i);
  await expect(page.locator('#attempt-recovery a[href*="practice-and-troubleshooting"]')).toBeVisible();
  await logAttempt(page, { outcome: 'almost-solved', symptom: 'parity-swap' });
  await expect(page.locator('#attempt-recovery')).toContainText(/parity/i);
  await page.locator('#attempt-recovery-try-now').click();
  await expect(page.locator('#attempt-recovery-status')).toContainText(/try now/i);
});

test('Lessons 9 and 10 can log an attempt and keep an earlier first-solve milestone', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto(LESSON_9);
  await page.locator('#first-blind-solve-report').click();
  await expect(page.locator('#first-blind-solve-report')).toHaveText('Logged. Nice work.');
  await page.goto(LESSON_10);
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await expect(page.locator('#lesson-blindfold-solve-link')).toBeVisible();
  await expect(page.locator('#lesson-blindfold-solve-link')).toHaveAttribute('href', ACTIVITY);
  await page.locator('#lesson-blindfold-solve-link').click();
  await logAttempt(page, { outcome: 'unsuccessful', symptom: 'lost-memo' });
  await page.goto(LESSON_9);
  await expect(page.locator('#first-blind-solve-report')).toHaveText('Logged. Nice work.');
  const solves = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_practice_activities_v1') || '{}').entries
    .map((entry: { activity: { kind: string; source: string } }) => entry.activity)
    .filter((activity: { kind: string }) => activity.kind === 'solve'));
  expect(solves).toHaveLength(1);
  expect(solves[0].source).toBe('lesson-9');
});

test('correcting a journal success withdraws it, while history can be edited and deleted', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto(ACTIVITY);
  await logAttempt(page, { outcome: 'solved' });
  await expect(page.locator('#attempt-consistency-opt-in')).toBeVisible();
  await page.goto('/stats');
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await page.locator('#attempt-history [data-edit-attempt]').first().click();
  await page.locator('#attempt-outcome-unsuccessful').click();
  await page.locator('#attempt-symptom-unsure').click();
  await page.locator('#attempt-save-btn').click();
  await expect(page.locator('#attempt-history')).toContainText(/unsuccessful/i);
  await page.reload();
  await expect(page.locator('#attempt-history')).toContainText(/unsuccessful/i);
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#attempt-history [data-delete-attempt]').first().click();
  await expect(page.locator('#attempt-history')).not.toContainText(/unsuccessful/i);
});

test('written execution and odd/even decisions can be confirmed on the physical-practice lessons', async ({ page }) => {
  await page.goto(LESSON_6);
  await page.locator('#confirm-edge-execution').click();
  await expect(page.locator('#skill-evidence-status')).toContainText(/saved/i);
  await page.goto(LESSON_8);
  await page.locator('#parity-odd-choice').selectOption('odd');
  await page.locator('#parity-odd-submit').click();
  await expect(page.locator('#parity-odd-status')).toContainText(/odd/i);
  await page.locator('#parity-even-choice').selectOption('even');
  await page.locator('#parity-even-submit').click();
  await expect(page.locator('#parity-even-status')).toContainText(/even/i);
});

test('a signed-in journal stays on the account and a second learner cannot see it', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await page.goto(ACTIVITY);
  await signIn(page, learnerA);
  await logAttempt(page, { outcome: 'unsuccessful', symptom: 'lost-memo' });
  await expect.poll(() => backend.records.get('learner-a')?.attempts?.length ?? 0).toBeGreaterThan(0);
  await signOut(page);
  await signIn(page, learnerB);
  await page.goto(ACTIVITY);
  await expect(page.locator('#attempt-history')).not.toContainText(/lost the memo|lost-memo/i);
  expect(backend.records.get('learner-b')?.attempts ?? []).toHaveLength(0);
});
