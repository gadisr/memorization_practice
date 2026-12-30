import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B', photoURL: null };

const LESSON_9 = '/guides/first-blind-solve.html';
const LESSON_10 = '/guides/practice-and-troubleshooting.html';
const SHORT_EDGE_SET = '/drill?drill=EDGE_NOTATION_DRILL&count=5';

async function countEvents(page: Page, name: string): Promise<number> {
  return page.evaluate(event => (window.dataLayer || [])
    .map(item => Array.from(item as unknown[]))
    .filter(item => item[0] === 'event' && item[1] === event).length, name);
}

async function gradeShortEdgeSet(page: Page): Promise<void> {
  await page.goto(SHORT_EDGE_SET);
  await page.locator('#start-btn').click();
  await expect(page.locator('#notation-input')).toBeFocused();
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

const reportButton = (page: Page) => page.locator('#first-blind-solve-report');
const reportStatus = (page: Page) => page.locator('#first-blind-solve-status');

// Late evening in New York is already the next date in UTC
test.use({ timezoneId: 'America/New_York' });

test('a guest reports one first solve from either lesson and keeps it after a reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T03:30:00Z'));
  await page.goto(LESSON_9);
  await reportButton(page).click();
  await expect(reportButton(page)).toHaveText('Logged. Nice work.');
  await expect(reportButton(page)).toBeFocused();
  await expect(reportStatus(page)).toContainText('Saved on this device');
  expect(await countEvents(page, 'first_blind_solve_report')).toBe(1);

  await page.reload();
  await expect(reportButton(page)).toHaveText('Logged. Nice work.');
  await page.goto(LESSON_10);
  await expect(reportButton(page)).toHaveText('Logged. Nice work.');
  await expect(reportButton(page)).toHaveAttribute('aria-disabled', 'true');

  const solves = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_practice_activities_v1') || '{}').entries
    .map((entry: { activity: { kind: string; source: string; localDate: string } }) => entry.activity));
  expect(solves).toHaveLength(1);
  expect(solves[0]).toMatchObject({ kind: 'solve', source: 'lesson-9', localDate: '2026-06-09', timeZone: 'America/New_York' });
});

test('a failed save keeps the graded date and a retry saves once', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA], { 'learner-a': { notationWriteStatus: 503 } });
  const account = backend.records.get('learner-a')!;
  await page.goto('/');
  await signIn(page, learnerA);
  await gradeShortEdgeSet(page);
  await expect.poll(() => account.activities.map(activity => activity.outcome)).toEqual(['graded']);

  await expect(page.locator('#result-save-status')).toContainText(/Save failed|Pending sync/);
  await expect(page.locator('#retry-save-notation-btn')).toBeVisible();
  account.notationWriteStatus = 200;
  await page.locator('#retry-save-notation-btn').click();
  await expect.poll(() => account.activities.map(activity => activity.outcome)).toEqual(['saved']);
  expect(account.notation).toHaveLength(1);
  expect(account.notation[0].client_session_id).toBe(account.activities[0].id);
});

test('discarding a graded set keeps its date without saving a session', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA]);
  const account = backend.records.get('learner-a')!;
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/');
  await signIn(page, learnerA);
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.locator('#undo-result-btn').click();
  await expect.poll(() => account.activities.map(activity => activity.outcome)).toEqual(['discarded']);
  expect(account.notation).toHaveLength(0);
});

test('a solve reported while the account is unavailable syncs after a reload and on a second device', async ({ page, browser }) => {
  const { backend } = await installFakeAccounts(page, [learnerA], { 'learner-a': { activityStatus: 503 } });
  const account = backend.records.get('learner-a')!;
  await page.goto('/');
  await signIn(page, learnerA);
  await page.waitForFunction(() => localStorage.getItem('bld_active_account') === 'learner-a');
  await page.goto(LESSON_10);
  await reportButton(page).click();
  await expect(reportStatus(page)).toContainText('Completed on this device');
  expect(account.activities).toHaveLength(0);

  account.activityStatus = 200;
  await page.reload();
  await expect(reportStatus(page)).toContainText('Saved to your account');
  expect(account.activities.map(activity => activity.source)).toEqual(['lesson-10']);

  const otherDevice = await browser.newContext();
  const otherPage = await otherDevice.newPage();
  await installFakeAccounts(otherPage, [learnerA], {}, backend);
  await otherPage.goto('/');
  await signIn(otherPage, learnerA);
  await otherPage.waitForFunction(() => localStorage.getItem('bld_active_account') === 'learner-a');
  await otherPage.goto(LESSON_9);
  await expect(reportButton(otherPage)).toHaveText('Logged. Nice work.');
  expect(account.activities).toHaveLength(1);
  await otherDevice.close();
});

test('a guest solve stays separate until the learner chooses Import', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  const solvesOf = (uid: string) => backend.records.get(uid)!.activities.filter(activity => activity.kind === 'solve');
  await page.goto(LESSON_9);
  await reportButton(page).click();

  await page.goto('/');
  await signIn(page, learnerA);
  await page.locator('#keep-guest-progress').click();
  await page.goto(LESSON_9);
  await expect(reportButton(page)).toHaveText('I did my first blind solve');
  expect(solvesOf('learner-a')).toHaveLength(0);

  await page.goto('/');
  await signIn(page, learnerB);
  await page.locator('#import-guest-progress').click();
  await expect.poll(() => solvesOf('learner-b').length).toBe(1);
  expect(solvesOf('learner-a')).toHaveLength(0);
});
