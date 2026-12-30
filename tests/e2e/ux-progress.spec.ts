import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'progress-a', email: 'progress-a@example.com', displayName: 'Progress A', photoURL: null };
const learnerB: FakeUser = { uid: 'progress-b', email: 'progress-b@example.com', displayName: 'Progress B', photoURL: null };
const SHORT_EDGE_SET = '/drill?drill=EDGE_NOTATION_DRILL&count=5';
const EDGE_COLORS: Record<string, string> = {
  'rgb(255, 255, 255)': 'white',
  'rgb(255, 215, 0)': 'yellow',
  'rgb(229, 57, 53)': 'red',
  'rgb(255, 111, 0)': 'orange',
  'rgb(67, 160, 71)': 'green',
  'rgb(30, 136, 229)': 'blue'
};

test.use({ timezoneId: 'America/New_York' });

async function edgeLetters(page: Page): Promise<Record<string, string>> {
  const response = await page.request.get('/public/data/edge-notation.json');
  const pieces = await response.json() as { colors: [string, string]; notation: string }[];
  return Object.fromEntries(pieces.map(piece => [piece.colors.join('|'), piece.notation]));
}

async function gradeShortEdgeSet(page: Page, missLast = false): Promise<string> {
  const letters = await edgeLetters(page);
  await page.goto(SHORT_EDGE_SET);
  await page.locator('#start-btn').click();
  await expect(page.locator('#notation-input')).toBeFocused();
  let missed = '';
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    const colors = await page.locator('#color-squares-container .color-square').evaluateAll(nodes =>
      nodes.map(node => getComputedStyle(node).backgroundColor)
    );
    const letter = letters[colors.map(color => EDGE_COLORS[color]).join('|')];
    const wrong = letter === 'a' ? 'b' : 'a';
    if (missLast && piece === 5) missed = letter.toUpperCase();
    await page.locator('#notation-input').fill(missLast && piece === 5 ? wrong : letter);
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
  return missed;
}

async function notationCount(page: Page): Promise<number> {
  return page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length);
}

async function completeLessonOne(page: Page): Promise<void> {
  await page.goto('/intro.html');
  await page.getByRole('link', { name: /2\. Letters|Next/i }).first().click();
  await expect(page).toHaveURL(/lettering-system\.html/);
}

async function expectNoBeginnerClaim(page: Page): Promise<void> {
  await expect(page.locator('body')).not.toContainText(/No practice history yet/i);
  await expect(page.locator('#home-dashboard-screen')).not.toHaveAttribute('data-mode', 'new');
}

test('guest grade-and-leave keeps one result, one learning day and review context after reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/drill');
  await expect(page.locator('#daily-plan-drill')).toBeVisible();
  await expect(page.locator('#first-drill-hint')).toBeVisible();
  const missed = await gradeShortEdgeSet(page, true);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expectNoBeginnerClaim(page);
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'first-day');
  await page.reload();
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('#daily-plan')).toBeVisible();
  await page.locator('#daily-plan a').click();
  await expect(page.locator('#daily-plan-full')).toBeVisible();
  await expect(page.locator('#daily-plan-full')).not.toContainText(/No practice history yet/i);
  await expect(page.locator('#daily-plan-full')).toContainText(/tomorrow|review/i);
  expect(missed.length).toBe(1);
  await page.goto('/stats');
  await expect(page.locator('#stats-empty-state')).toBeHidden();
  await expect(page.locator('#stats-sessions-tbody tr')).toHaveCount(1);
  await expect(page.locator('#weekly-practice-stats')).toHaveAttribute('data-weekly-visibility', 'first-day');
  await expect(page.locator('[data-skill-checks]')).toBeVisible();
  expect(await notationCount(page)).toBe(1);
  await page.goto('/drill');
  await expect(page.locator('#first-drill-hint')).toBeHidden();
  await page.goto('/');
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody tr')).toHaveCount(1);
});

test('signed-in grade-and-leave keeps one synced result after reload', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await gradeShortEdgeSet(page, true);
  await expect(page.locator('#result-save-status')).toContainText(/Saved|Pending sync|Saved on this device/);
  await page.goto('/');
  await page.reload();
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('body')).not.toContainText(/No practice history yet/i);
  await page.goto('/drill?activity=daily-plan');
  await expect(page.locator('#daily-plan-full')).not.toContainText(/No practice history yet/i);
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody tr')).toHaveCount(1);
  await expect.poll(() => backend.records.get('progress-a')?.notation.length ?? 0).toBe(1);
  await expect(page.locator('#weekly-practice-stats')).toHaveAttribute('data-weekly-visibility', 'calendar');
});

test('undo of the only result removes the learning day and restores a fresh invite', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#undo-result-btn')).toBeVisible();
  await page.locator('#undo-result-btn').click();
  await expect(page).toHaveURL(/\/stats/);
  await expect(page.locator('#stats-empty-state')).toBeVisible();
  await expect(page.locator('#weekly-practice-stats')).toHaveAttribute('data-weekly-visibility', 'hidden');
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await page.goto('/drill');
  await expect(page.locator('#first-drill-hint')).toBeVisible();
  expect(await notationCount(page)).toBe(0);
});

test('undo beside another activity keeps the surviving result and learning day', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect.poll(() => notationCount(page)).toBe(1);
  await gradeShortEdgeSet(page);
  await expect.poll(() => notationCount(page)).toBe(2);
  await page.locator('#undo-result-btn').click();
  await expect.poll(() => notationCount(page)).toBe(1);
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody tr')).toHaveCount(1);
  await expect(page.locator('#weekly-practice-stats')).toHaveAttribute('data-weekly-visibility', 'first-day');
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
});

test('a failed signed-in save stays visible on History with retry', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA], { 'progress-a': { notationWriteStatus: 503 } });
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Save failed|Pending sync/);
  await page.goto('/stats');
  await expect(page.locator('#stats-empty-state')).toBeHidden();
  await expect(page.locator('body')).toContainText(/Save failed|Pending sync|Retry/i);
  await expect(page.locator('#stats-sessions-tbody tr, [data-pending-result]')).not.toHaveCount(0);
  expect(backend.records.get('progress-a')?.notation ?? []).toHaveLength(0);
});

test('a lesson-only day counts without saved sessions and explains that distinction', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await completeLessonOne(page);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'first-day');
  await page.goto('/stats');
  await expect(page.locator('#stats-empty-state')).not.toContainText(/Complete your first drill/i);
  await expect(page.locator('body')).toContainText(/lesson/i);
  await expect(page.locator('#weekly-practice-stats')).toHaveAttribute('data-weekly-visibility', 'first-day');
  await expect(page.locator('[data-skill-checks]')).toHaveCount(0);
  await page.goto('/drill');
  await expect(page.locator('#first-drill-hint')).toBeHidden();
  await page.goto('/drill?activity=daily-plan');
  await expect(page.locator('#daily-plan-full')).not.toContainText(/No practice history yet/i);
});

test('midnight keeps the previous learning day and opens a new plan', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-11T03:50:00Z'));
  await gradeShortEdgeSet(page, true);
  await expect.poll(() => notationCount(page)).toBe(1);
  await page.goto('/');
  const firstPlan = await page.locator('#daily-plan').getAttribute('data-plan-id');
  await page.clock.setFixedTime(new Date('2026-06-11T04:10:00Z'));
  await page.reload();
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'first-day');
  const nextPlan = await page.locator('#daily-plan').getAttribute('data-plan-id');
  expect(nextPlan).toBeTruthy();
  expect(nextPlan).not.toBe(firstPlan);
  await page.goto('/drill?activity=daily-plan');
  await expect(page.locator('#daily-plan-full')).toContainText(/review|missed|due/i);
  expect(await notationCount(page)).toBe(1);
});

test('coaching opt-out hides the plan and keeps history', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect.poll(() => notationCount(page)).toBe(1);
  await page.goto('/settings');
  await page.locator('#coaching-switch').click();
  await page.goto('/');
  await expect(page.locator('#daily-plan')).toHaveCount(0);
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody tr')).toHaveCount(1);
  await expect(page.locator('[data-skill-checks]')).toHaveCount(0);
});

test('owner switching isolates history, plan and learning days', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await gradeShortEdgeSet(page);
  await expect.poll(() => backend.records.get('progress-a')?.notation.length ?? 0).toBe(1);
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody')).toContainText(/Edge Notation/i);
  await signOut(page);
  await expect(page.locator('#stats-sessions-tbody')).not.toContainText(/Edge Notation/i);
  await signIn(page, learnerB);
  await page.goto('/stats');
  await expect(page.locator('#stats-empty-state')).toBeVisible();
  await expect(page.locator('#stats-sessions-tbody')).not.toContainText(/Edge Notation/i);
  expect(backend.records.get('progress-b')?.notation ?? []).toHaveLength(0);
});

test('offline recovery keeps the saved guest result after reload', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect.poll(() => notationCount(page)).toBe(1);
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker?.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody tr')).toHaveCount(1);
  expect(await notationCount(page)).toBe(1);
  await context.setOffline(false);
});
