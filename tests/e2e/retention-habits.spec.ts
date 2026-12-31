import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B', photoURL: null };

test.use({ timezoneId: 'America/New_York' });

async function gradeShortEdgeSet(page: Page): Promise<void> {
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
  await page.locator('#start-btn').click();
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

async function saveGradedSet(page: Page): Promise<void> {
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
}

async function saveTwoLearningDays(page: Page, first: string, second: string): Promise<void> {
  await page.clock.setFixedTime(new Date(first));
  await saveGradedSet(page);
  await page.clock.setFixedTime(new Date(second));
  await saveGradedSet(page);
}

test('a Friday starter sees practiced days without a failed first week', async ({ page }) => {
  await saveTwoLearningDays(page, '2026-06-12T16:00:00Z', '2026-06-13T16:00:00Z');
  await page.goto('/');
  const weekly = page.locator('#weekly-practice');
  await expect(weekly).toBeVisible();
  await expect(weekly).toContainText(/learning day/i);
  await expect(weekly.locator('[data-week-day="2026-06-12"]')).toHaveAttribute('data-learned', 'true');
  await expect(weekly.locator('[data-week-day="2026-06-13"]')).toHaveAttribute('data-learned', 'true');
  await expect(weekly).not.toContainText(/fail|missed the goal|behind/i);
});

test('the weekly markers stay on Monday–Sunday across a year boundary', async ({ page }) => {
  await saveTwoLearningDays(page, '2027-01-02T17:00:00Z', '2027-01-03T17:00:00Z');
  await page.goto('/stats');
  const weekly = page.locator('#weekly-practice-stats');
  await expect(page.locator('#stats-screen')).toBeVisible();
  await expect(weekly).toBeVisible();
  await expect(weekly.locator('[data-week-day="2026-12-28"]')).toBeVisible();
  await expect(weekly.locator('[data-week-day="2027-01-03"]')).toBeVisible();
});

test('a DST week still shows seven dated markers', async ({ page }) => {
  await saveTwoLearningDays(page, '2026-03-07T16:00:00Z', '2026-03-08T16:00:00Z');
  await page.goto('/');
  await expect(page.locator('#weekly-practice [data-week-day]')).toHaveCount(7);
  await expect(page.locator('#weekly-practice [data-week-day="2026-03-08"]')).toBeVisible();
});

test('a first saved set does not ask the learner to register', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#notation-registration-prompt-container')).toBeHidden();
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expect(page.locator('#notation-registration-prompt-container')).toBeHidden();
  await page.goto('/');
  await expect(page.locator('#registration-prompt-container')).toBeHidden();
  await page.goto('/stats');
  await expect(page.locator('#stats-registration-prompt-container')).toBeHidden();
  await expect(page.locator('#login-button-nav')).toBeVisible();
});

test('an earned invitation is shared, dismissible, and keeps sign-in available', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  const home = page.locator('#registration-prompt-container');
  await expect(home).toBeVisible();
  await expect(home).toContainText(/two days|Sign in to back up your progress/i);
  await expect(home).toContainText(/this device/i);
  await expect(page.locator('#login-button-nav')).toBeVisible();
  await home.locator('.registration-close-btn').click();
  await expect(home).toBeHidden();
  await page.goto('/stats');
  await expect(page.locator('#stats-registration-prompt-container')).toBeHidden();
  await page.goto('/settings');
  await expect(page.locator('#settings-sign-in-btn')).toBeVisible();
});

test('Keep separate does not import guest weekly history or a challenge', async ({ page }) => {
  await installFakeAccounts(page, [learnerA, learnerB]);
  await saveTwoLearningDays(page, '2026-06-10T16:00:00Z', '2026-06-11T16:00:00Z');
  await page.goto('/intro.html');
  await page.goto('/');
  await page.locator('#weekly-target').selectOption('5');
  await page.goto('/stats');
  await page.locator('#challenge-accept-stats').click();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'active');

  await page.goto('/');
  await signIn(page, learnerA);
  await expect(page.locator('#guest-progress-offer')).toBeVisible();
  await page.locator('#keep-guest-progress').click();
  await page.goto('/stats');
  await page.reload();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', /none|offered/);
  await page.goto('/');
  await expect(page.locator('#weekly-practice')).not.toHaveAttribute('data-target', '5');
});

test('a campaign link can offer a challenge without enrolling', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/?challenge=offer');
  await expect(page.locator('#home-challenge-link')).toHaveAttribute('href', '/stats?challenge=offer');
  await page.goto('/stats?challenge=offer');
  await expect(page.locator('#personal-challenge-stats')).toBeVisible();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'offered');
  await expect(page.locator('#challenge-accept-stats')).toBeVisible();
  await page.reload();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'offered');
});

test('a private challenge can be edited, paused, lapse and cancelled', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/stats');
  await page.locator('#challenge-accept-stats').click();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'active');
  await expect(page.locator('#personal-challenge-stats')).toContainText('2026-07-09');
  await page.locator('#challenge-end-date-stats').fill('2026-07-20');
  await page.locator('#challenge-save-date-stats').click();
  await expect(page.locator('#personal-challenge-stats')).toContainText('2026-07-20');
  await page.locator('#challenge-pause-stats').click();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'paused');
  await page.locator('#challenge-resume-stats').click();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'active');

  await page.clock.setFixedTime(new Date('2026-07-21T16:00:00Z'));
  await page.reload();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'lapsed');
  await page.goto('/');
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'first-day');
  await expect(page.locator('#weekly-practice')).toContainText('First learning day');
  await page.goto('/stats');
  await page.locator('#challenge-accept-stats').click();
  await page.locator('#challenge-cancel-stats').click();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'cancelled');
  await page.goto('/');
  await expect(page.locator('#weekly-practice')).toContainText(/First learning day|learning day/i);
});

test('a signed-in weekly goal stays with that account', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await saveGradedSet(page);
  await page.goto('/');
  await page.locator('#weekly-target').selectOption('3');
  await expect.poll(() => backend.records.get('learner-a')?.weekly?.pending_target ?? backend.records.get('learner-a')?.weekly?.current_target).toBeTruthy();
  await signOut(page);
  await signIn(page, learnerB);
  await page.reload();
  expect(backend.records.get('learner-b')?.challenge?.status ?? 'none').toBe('none');
});
