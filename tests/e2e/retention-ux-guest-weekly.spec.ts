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

async function expectHiddenWeekly(page: Page, placement: 'home' | 'stats'): Promise<void> {
  const weekly = page.locator(placement === 'home' ? '#weekly-practice' : '#weekly-practice-stats');
  await expect(weekly).toBeHidden();
  await expect(weekly.locator('[data-week-day]')).toHaveCount(0);
  await expect(page.locator(placement === 'home' ? '#weekly-target' : '#weekly-target-stats')).toHaveCount(0);
}

async function expectFirstDay(page: Page, placement: 'home' | 'stats'): Promise<void> {
  const weekly = page.locator(placement === 'home' ? '#weekly-practice' : '#weekly-practice-stats');
  await expect(weekly).toBeVisible();
  await expect(weekly).toHaveAttribute('data-weekly-visibility', 'first-day');
  await expect(weekly).toContainText('First learning day');
  await expect(weekly.locator('[data-week-day]')).toHaveCount(0);
  await expect(page.locator(placement === 'home' ? '#weekly-target' : '#weekly-target-stats')).toHaveCount(0);
  await expect(weekly).not.toContainText(/sign in|register|create an account/i);
}

async function expectGuestCalendar(page: Page, placement: 'home' | 'stats'): Promise<void> {
  const weekly = page.locator(placement === 'home' ? '#weekly-practice' : '#weekly-practice-stats');
  await expect(weekly).toBeVisible();
  await expect(weekly).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(weekly.locator('[data-week-day]')).toHaveCount(7);
  await expect(page.locator(placement === 'home' ? '#weekly-target' : '#weekly-target-stats')).toBeVisible();
  await expect(weekly).toContainText('Saved on this device. Sign in to back up and sync your progress.');
}

test('a new guest sees no weekly card and keeps start and drills prominent', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await expectHiddenWeekly(page, 'home');
  await expect(page.locator('#home-start-cta-label')).toHaveText(/Start the course|Continue/i);
  await page.goto('/drill');
  await expect(page.locator('#drill-catalog')).toBeVisible();
  await page.goto('/stats');
  await expectHiddenWeekly(page, 'stats');
  await expect(page.locator('#stats-empty-cta')).toBeVisible();
});

test('guest weekly visibility moves from zero to one to a repeated day to a second date', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await expectHiddenWeekly(page, 'home');

  await saveGradedSet(page);
  await page.goto('/');
  await expectFirstDay(page, 'home');
  await page.goto('/stats');
  await expectFirstDay(page, 'stats');
  await expect(page.locator('#registration-prompt-container')).toBeHidden();

  await page.clock.setFixedTime(new Date('2026-06-10T18:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectFirstDay(page, 'home');

  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectGuestCalendar(page, 'home');
  await expect(page.locator('#weekly-practice [data-week-day="2026-06-10"]')).toHaveAttribute('data-learned', 'true');
  await expect(page.locator('#weekly-practice [data-week-day="2026-06-11"]')).toHaveAttribute('data-learned', 'true');
  await page.goto('/stats');
  await expectGuestCalendar(page, 'stats');
});

test('a second learning day in a new week or year still unlocks the calendar', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-14T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectFirstDay(page, 'home');

  await page.clock.setFixedTime(new Date('2026-06-15T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectGuestCalendar(page, 'home');
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-week-start', '2026-06-15');
  await expect(page.locator('#weekly-practice [data-week-day="2026-06-15"]')).toHaveAttribute('data-learned', 'true');

  await page.goto('/stats');
  await expectGuestCalendar(page, 'stats');
});

test('year-boundary markers stay Monday–Sunday after two guest days', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T17:00:00Z'));
  await saveGradedSet(page);
  await page.clock.setFixedTime(new Date('2027-01-01T17:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/stats');
  await expectGuestCalendar(page, 'stats');
  await expect(page.locator('#weekly-practice-stats [data-week-day="2026-12-28"]')).toBeVisible();
  await expect(page.locator('#weekly-practice-stats [data-week-day="2027-01-03"]')).toBeVisible();
});

test('a DST Sunday still shows seven dated markers after two guest days', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-07T16:00:00Z'));
  await saveGradedSet(page);
  await page.clock.setFixedTime(new Date('2026-03-08T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectGuestCalendar(page, 'home');
  await expect(page.locator('#weekly-practice [data-week-day]')).toHaveCount(7);
  await expect(page.locator('#weekly-practice [data-week-day="2026-03-08"]')).toBeVisible();
});

test('an empty new week keeps an earned guest calendar and a previously selected target', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectGuestCalendar(page, 'home');
  await page.locator('#weekly-target').selectOption('5');
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-target', '4');

  await page.clock.setFixedTime(new Date('2026-06-16T16:00:00Z'));
  await page.reload();
  await expectGuestCalendar(page, 'home');
  await expect(page.locator('#weekly-practice [data-week-day="2026-06-15"]')).toHaveAttribute('data-learned', 'false');
  await expect(page.locator('#weekly-target')).toHaveValue('5');
});

test('multiple sources on the same date still count as one guest learning day', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/drill?activity=blindfold-solve');
  await page.locator('#log-attempt-btn').click();
  await page.locator('#attempt-mode-independent').click();
  await page.locator('#attempt-outcome-unsuccessful').click();
  await page.locator('#attempt-symptom-lost-memo').click();
  await page.locator('#attempt-save-btn').click();
  await expect(page.locator('#attempt-journal-status')).toContainText(/saved/i);
  await page.goto('/');
  await expectFirstDay(page, 'home');
});

test('registered users see the full calendar from the start, including an empty week', async ({ page }) => {
  await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await page.reload();
  const weekly = page.locator('#weekly-practice');
  await expect(weekly).toBeVisible();
  await expect(weekly).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(weekly.locator('[data-week-day]')).toHaveCount(7);
  await expect(page.locator('#weekly-target')).toBeVisible();
  await expect(weekly).not.toContainText('Saved on this device. Sign in to back up and sync your progress.');

  await saveGradedSet(page);
  await page.goto('/');
  await expect(weekly.locator('[data-week-day]')).toHaveCount(7);
  await expect(page.locator('#weekly-target')).toBeVisible();
  await page.goto('/stats');
  await expect(page.locator('#weekly-practice-stats')).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(page.locator('#weekly-practice-stats [data-week-day]')).toHaveCount(7);
});

test('challenge offer, accept and pause stay available before the guest calendar unlocks', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/?challenge=offer');
  await expectHiddenWeekly(page, 'home');
  await expect(page.locator('#home-challenge-link')).toBeVisible();
  await page.goto('/stats?challenge=offer');
  await expect(page.locator('#personal-challenge-stats')).toBeVisible();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'offered');
  await expect(page.locator('#challenge-accept-stats')).toBeVisible();

  await saveGradedSet(page);
  await page.goto('/');
  await expectFirstDay(page, 'home');
  await page.goto('/stats');
  await page.locator('#challenge-accept-stats').click();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'active');
  await page.locator('#challenge-pause-stats').click();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'paused');
  await page.goto('/');
  await expectFirstDay(page, 'home');
});

test('reload and offline keep the earned guest calendar', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectGuestCalendar(page, 'home');
  await page.reload();
  await expectGuestCalendar(page, 'home');

  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller) || document.readyState === 'complete');
  await context.setOffline(true);
  await page.reload();
  await expectGuestCalendar(page, 'home');
  await context.setOffline(false);
});

test('guest import and keep separate keep weekly visibility owner-bounded', async ({ page }) => {
  await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/intro.html');
  await page.goto('/');
  await expectGuestCalendar(page, 'home');
  await page.locator('#weekly-target').selectOption('5');

  await signIn(page, learnerA);
  await expect(page.locator('#guest-progress-offer')).toBeVisible();
  await page.locator('#keep-guest-progress').click();
  await page.reload();
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(page.locator('#weekly-practice')).not.toHaveAttribute('data-target', '5');
  await expect(page.locator('#weekly-target')).not.toHaveValue('5');
  await signOut(page);
  await page.goto('/');
  // Confirmed sign-in already moved guest drill dates to the account. Keep separate
  // leaves course progress for the next guest, so weekly visibility follows the
  // remaining guest evidence rather than the signed-in account calendar.
  await expectHiddenWeekly(page, 'home');
  await page.goto('/stats');
  await expectHiddenWeekly(page, 'stats');
  const guestHabits = await page.evaluate(() => {
    const raw = localStorage.getItem('bld_weekly_practice_v1');
    return raw ? JSON.parse(raw) as { currentTarget?: number; pendingTarget?: number | null } : null;
  });
  expect(guestHabits?.pendingTarget ?? guestHabits?.currentTarget).toBe(5);
});

test('sign-out and account switching reset stale weekly markup', async ({ page }) => {
  await installFakeAccounts(page, [learnerA, learnerB]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await saveGradedSet(page);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'calendar');
  await page.locator('#weekly-target').selectOption('3');

  await signOut(page);
  await page.goto('/');
  await expectHiddenWeekly(page, 'home');

  await signIn(page, learnerB);
  await page.reload();
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(page.locator('#weekly-practice')).not.toHaveAttribute('data-target', '3');
});

test('earned registration stays dismissible and independent of the first-day card', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectFirstDay(page, 'home');
  await expect(page.locator('#registration-prompt-container')).toBeHidden();

  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectGuestCalendar(page, 'home');
  const home = page.locator('#registration-prompt-container');
  await expect(home).toBeVisible();
  await expect(home).toContainText(/two days|Sign in to back up your progress/i);
  await home.locator('.registration-close-btn').click();
  await expect(home).toBeHidden();
  await page.reload();
  await expect(home).toBeHidden();
  await expectGuestCalendar(page, 'home');
  await expect(page.locator('#login-button-nav')).toBeVisible();
});

test('weekly cards remain usable at 360px with keyboard access', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectFirstDay(page, 'home');
  let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(8);

  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  await expectGuestCalendar(page, 'home');
  overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(8);
  await page.locator('#weekly-target').focus();
  await expect(page.locator('#weekly-target')).toBeFocused();
});
