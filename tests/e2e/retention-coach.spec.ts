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

test('a first visit keeps Start the course and the manual drill path', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta-label')).toHaveText('Start the course');
  await expect(page.locator('#daily-plan')).toHaveCount(0);
  await expect(page.locator('#home-try-daily')).toHaveAttribute('href', '/drill?activity=daily-drill');
  await expect(page.locator('#home-practice')).toBeHidden();
  await expect(page.locator('#course-map')).toBeVisible();
  await page.locator('#home-try-daily').click();
  await expect(page.locator('#daily-drill-start')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await page.goto('/drill');
  await expect(page.locator('#choose-another-drill')).toBeVisible();
  await expect(page.locator('#drill-configuration')).toBeHidden();
  await expect(page.locator('#daily-plan-drill')).toBeVisible();
  await expect(page.locator('#daily-plan-drill')).not.toContainText(/smart cube|Bluetooth/i);
});

test('home and drill share one resumable plan after a graded set', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.goto('/');
  const homePlan = page.locator('#daily-plan');
  await expect(homePlan).toBeVisible();
  await expect(homePlan).toContainText('View daily plan');
  await expect(page.locator('#home-practice')).toBeVisible();
  const actions = page.locator('#home-card a.bg-primary:visible, #home-card button.bg-primary:visible');
  await expect(actions).toHaveCount(1);
  await expect(actions).toHaveAttribute('id', 'home-daily-action');
  await expect(page.locator('#home-card #daily-plan a')).toHaveText('View daily plan');
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(actions).toHaveCount(1);
  await expect(page.locator('#home-daily-action')).toHaveAttribute('href', /drill\?(drill|review)=/);
  await expect(page.locator('#home-marketing')).toHaveCount(0);
  await expect(page.locator('#course-map')).toBeHidden();
  await page.locator('#home-course summary').click();
  await expect(page.locator('#course-map #home-start-cta')).toBeVisible();
  await expect(page.locator('#course-map-list li')).toHaveCount(10);
  await expect(page.locator('#course-map-list li').first()).toBeVisible();
  const planId = await homePlan.getAttribute('data-plan-id');
  expect(planId).toBeTruthy();
  await page.goto('/drill');
  await expect(page.locator('#daily-plan-drill')).toHaveAttribute('data-plan-id', planId!);
  await page.reload();
  await expect(page.locator('#daily-plan-drill')).toHaveAttribute('data-plan-id', planId!);
  await expect(page.locator('#daily-plan-start')).toBeVisible();
  await expect(page.locator('#daily-plan-drill button')).toHaveCount(1);
  await expect(page.locator('#choose-another-drill')).toBeVisible();
  await page.locator('#daily-plan-drill a', { hasText: 'View full daily plan' }).click();
  await expect(page).toHaveURL(/drill\?activity=daily-plan$/);
  await expect(page.locator('#home-dashboard-screen')).toBeHidden();
  await expect(page.locator('#drill-browser')).toBeHidden();
  await expect(page.locator('#daily-plan-full')).toHaveAttribute('data-plan-id', planId!);
  await expect(page.locator('#daily-plan-skip')).toBeVisible();
  await expect(page.locator('#daily-plan-short')).toBeVisible();
});

test('skip earns no completion and a two-minute option stays short', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.goto('/');
  await expect(page.locator('#daily-plan button')).toHaveCount(0);
  await page.locator('#daily-plan a').click();
  await page.locator('#daily-plan-skip').click();
  await expect(page.locator('#daily-plan-status')).toContainText(/skip/i);
  await expect(page.locator('#daily-plan-status')).not.toContainText(/plan complete/i);
  await page.locator('#daily-plan-short').click();
  await expect(page.locator('#daily-plan-full')).toContainText(/2 min|two-minute|about 2/i);
});

test('started skill evidence is available in history while unused rows stay collapsed', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  for (const path of ['/', '/drill']) {
    await page.goto(path);
    await expect(page.locator('[data-skill-checks]:visible')).toHaveCount(0);
  }
  await page.goto('/stats');
  const checks = page.locator('[data-skill-checks]').first();
  await expect(checks).toBeVisible();
  await expect(checks.locator('details')).toHaveCount(1);
  await expect(checks.locator('[data-skill="parity"]')).toHaveCount(0);
  await expect(checks.locator('[data-skill="edge-tracing"]')).toHaveCount(0);
  await expect(checks.locator('[data-skill="memorization"]')).toHaveCount(0);
  await expect(checks.locator('details[open]')).toHaveCount(0);
  await expect(checks).not.toContainText(/Try this next/);
  const letters = checks.locator('[data-skill="letters"]');
  await expect(letters).toBeVisible();
  await expect(letters.locator('summary')).toContainText('Edges 5/48');
  await expect(letters.locator('summary')).toContainText('In progress');
  await page.setViewportSize({ width: 360, height: 740 });
  await letters.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(letters.getByText('Practice corner letters')).toBeVisible();
  await expect(checks.locator('details[open]')).toHaveCount(1);
  expect(await checks.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await expect(checks).not.toContainText(/guarantee|ready to solve/i);
});

test('a lesson deep link stays in charge of the drill', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.goto('/drill?drill=CORNER_NOTATION_DRILL&lesson=2&count=5');
  await expect(page.locator('#drill-select')).toHaveValue('CORNER_NOTATION_DRILL');
  await expect(page.locator('#pair-count')).toHaveValue('5');
  await expect(page.locator('#drill-configuration')).toBeVisible();
  await expect(page.locator('#daily-plan-drill')).toBeHidden();
});

test('validated pair counts apply and unsupported values fall back', async ({ page }) => {
  await page.goto('/drill?drill=FLASH_PAIRS&count=4');
  await expect(page.locator('#drill-select')).toHaveValue('FLASH_PAIRS');
  await expect(page.locator('#pair-count')).toHaveValue('4');
  await page.goto('/drill?drill=FLASH_PAIRS&count=80');
  await expect(page.locator('#pair-count')).toHaveValue('8');
});

test('the plan stays usable offline and after a reload', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.goto('/');
  const planId = await page.locator('#daily-plan').getAttribute('data-plan-id');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#daily-plan')).toHaveAttribute('data-plan-id', planId!);
  await expect(page.locator('#home-daily-action')).toBeVisible();
  await context.setOffline(false);
});

test('the coaching switch is reversible and independent of mail', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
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
});

test('mobile and desktop keep plan actions reachable', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await expect(page.locator('#daily-plan a')).toHaveAttribute('href', '/drill?activity=daily-plan');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/drill');
  await expect(page.locator('#daily-plan-start')).toBeVisible();
  await expect(page.locator('#choose-another-drill')).toBeVisible();
});

test('results name only evidenced progress and a next step', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  const summary = page.locator('#notation-result-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText(/\/ 5 correct/);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expect(summary).not.toContainText(/You got M and Q right today/);
  await expect(page.locator('#notation-results-screen')).not.toContainText(/First set saved/i);
});

test('a signed-in plan syncs and stays hidden from the next account', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.goto('/');
  await expect(page.locator('#daily-plan')).toBeVisible();
  await expect.poll(() => backend.records.get('learner-a')?.plans?.length ?? 0).toBeGreaterThan(0);
  await signOut(page);
  await signIn(page, learnerB);
  await page.reload();
  expect(backend.records.get('learner-b')?.plans ?? []).toHaveLength(0);
});

test('signed-in history beyond 100 sessions still informs the plan', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA]);
  const sessions = Array.from({ length: 101 }, (_, index) => ({
    id: `session-${index}`,
    session_date: `2026-06-09T16:${String(index % 60).padStart(2, '0')}:00.000Z`,
    drill_type: 'FLASH_PAIRS',
    pair_count: index === 100 ? 6 : 5,
    pairs: [],
    timings: [2],
    average_time: 2,
    recall_accuracy: 100,
    client_session_id: `session-${index}`
  }));
  backend.records.get('learner-a')!.sessions = sessions;
  await page.goto('/');
  await signIn(page, learnerA);
  await page.goto('/stats');
  const checks = page.locator('[data-skill-checks]').first();
  await expect(checks).toBeVisible();
  await checks.locator('[data-skill="memorization"] summary').click();
  await expect(checks.locator('[data-skill="memorization"]')).toContainText(/met|Ready to practice|confirmed/i);
});
