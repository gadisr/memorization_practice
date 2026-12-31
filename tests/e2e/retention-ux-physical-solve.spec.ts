import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B', photoURL: null };

const ACTIVITY = '/drill?activity=blindfold-solve';
const LESSON_9 = '/guides/first-blind-solve.html';
const LESSON_10 = '/guides/practice-and-troubleshooting.html';

test.use({ timezoneId: 'America/New_York' });

async function logAttempt(page: Page, options: {
  mode?: string;
  outcome: string;
  symptom?: string;
  memo?: string;
  execution?: string;
  comment?: string;
}): Promise<void> {
  await page.locator('#log-attempt-btn').click();
  await page.locator(`#attempt-mode-${options.mode ?? 'independent'}`).click();
  await page.locator(`#attempt-outcome-${options.outcome}`).click();
  if (options.symptom) await page.locator(`#attempt-symptom-${options.symptom}`).click();
  if (options.memo !== undefined) await page.locator('#attempt-memo-seconds').fill(options.memo);
  if (options.execution !== undefined) await page.locator('#attempt-execution-seconds').fill(options.execution);
  if (options.comment !== undefined) await page.locator('#attempt-comment').fill(options.comment);
  await page.locator('#attempt-save-btn').click();
  await expect(page.locator('#attempt-journal-status')).toContainText(/saved/i);
}

test('homepage has no solve form and the activity is reachable for new and experienced learners', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await expect(page.locator('#attempt-log-form')).toHaveCount(0);
  await expect(page.locator('#home-blindfold-solve-link')).toHaveCount(0);

  await page.goto('/drill');
  await expect(page.locator('#blindfold-solve-chooser')).toBeVisible();
  await page.locator('#blindfold-solve-chooser').click();
  await expect(page).toHaveURL(/activity=blindfold-solve/);
  await expect(page.locator('#log-attempt-btn')).toBeVisible();
  await expect(page.getByText('Log a solve attempt')).toBeVisible();
  await expect(page.locator('#start-btn')).toBeHidden();

  await page.reload();
  await expect(page).toHaveURL(/activity=blindfold-solve/);
  await expect(page.locator('#log-attempt-btn')).toBeVisible();

  await page.goto('/');
  await page.goto(ACTIVITY);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await page.goForward();
  await expect(page.locator('#log-attempt-btn')).toBeVisible();
});

test('a guest logs guided and independent attempts with optional times and a private comment', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto(ACTIVITY);
  await logAttempt(page, { mode: 'guided', outcome: 'solved' });
  await expect(page.locator('#attempt-history')).toContainText(/guided/i);
  await logAttempt(page, {
    mode: 'independent',
    outcome: 'unsuccessful',
    symptom: 'lost-memo',
    memo: '0',
    execution: '45',
    comment: '<b>lost the story</b>'
  });
  await expect(page.locator('#attempt-recovery')).toContainText(/shorter story/i);
  await expect(page.locator('#attempt-history')).toContainText('lost the story');
  await expect(page.locator('#attempt-history b')).toHaveCount(0);
  await expect(page.locator('#attempt-history')).toContainText(/45/);
});

test('history shows attempts with edit and delete and no new-attempt form', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto(ACTIVITY);
  await logAttempt(page, { outcome: 'solved' });
  await page.goto('/stats');
  await expect(page.locator('#attempt-history')).toContainText(/solved/i);
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await page.locator('#attempt-history [data-edit-attempt]').first().click();
  await page.locator('#attempt-outcome-unsuccessful').click();
  await page.locator('#attempt-symptom-unsure').click();
  await page.locator('#attempt-save-btn').click();
  await expect(page.locator('#attempt-history')).toContainText(/unsuccessful/i);
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#attempt-history [data-delete-attempt]').first().click();
  await expect(page.locator('#attempt-history')).not.toContainText(/unsuccessful/i);
});

test('lessons 9 and 10 link to the activity and keep the first-solve milestone', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto(LESSON_9);
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await expect(page.locator('#lesson-blindfold-solve-link')).toBeVisible();
  await expect(page.locator('#lesson-blindfold-solve-link')).toHaveAttribute('href', ACTIVITY);
  await expect(page.locator('.lesson-nav a[rel="next"]')).toHaveAttribute('href', '/guides/practice-and-troubleshooting.html');
  await page.locator('#first-blind-solve-report').click();
  await expect(page.locator('#first-blind-solve-report')).toHaveText('Logged. Nice work.');
  await page.goto(LESSON_10);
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

test('invalid times are refused and blank times stay unknown', async ({ page }) => {
  await page.goto(ACTIVITY);
  await page.locator('#log-attempt-btn').click();
  await page.locator('#attempt-outcome-solved').click();
  await page.locator('#attempt-memo-seconds').fill('-1');
  await page.locator('#attempt-save-btn').click();
  await expect(page.locator('#attempt-journal-status')).toContainText(/second|time|invalid|finite/i);
  await page.locator('#attempt-memo-seconds').fill('');
  await page.locator('#attempt-execution-seconds').fill('');
  await page.locator('#attempt-save-btn').click();
  await expect(page.locator('#attempt-journal-status')).toContainText(/saved/i);
});

test('a signed-in journal stays on the account after logging from the activity', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await page.goto(ACTIVITY);
  await signIn(page, learnerA);
  await logAttempt(page, { outcome: 'unsuccessful', symptom: 'lost-memo', comment: 'keep private' });
  await expect.poll(() => backend.records.get('learner-a')?.attempts?.length ?? 0).toBeGreaterThan(0);
  await signOut(page);
  await signIn(page, learnerB);
  await page.goto(ACTIVITY);
  await expect(page.locator('#attempt-history')).not.toContainText(/lost the memo|lost-memo|keep private/i);
  expect(backend.records.get('learner-b')?.attempts ?? []).toHaveLength(0);
});

test('360px, keyboard and offline reload keep the activity usable', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(ACTIVITY);
  await expect(page.locator('#log-attempt-btn')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(8);
  await page.locator('#log-attempt-btn').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#attempt-log-form')).toBeVisible();
  await page.locator('#attempt-outcome-unsuccessful').focus();
  await page.keyboard.press('Enter');
  await page.locator('#attempt-symptom-lost-memo').click();
  await page.locator('#attempt-save-btn').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#attempt-journal-status')).toContainText(/saved/i);

  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller) || document.readyState === 'complete');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#attempt-history')).toContainText(/unsuccessful/i);
  await expect(page.locator('#attempt-recovery')).toContainText(/shorter story/i);
  await context.setOffline(false);
});

test('home offers a compact link after physical lessons or solve history', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto(ACTIVITY);
  await logAttempt(page, { outcome: 'unsuccessful', symptom: 'lost-memo' });
  await page.goto('/');
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await expect(page.locator('#home-blindfold-solve-link')).toBeVisible();
  await expect(page.locator('#home-blindfold-solve-link')).toHaveAttribute('href', ACTIVITY);
  await expect(page.locator('#attempt-recovery, #home-solve-summary')).toContainText(/shorter story|Blindfold Solve/i);
});
