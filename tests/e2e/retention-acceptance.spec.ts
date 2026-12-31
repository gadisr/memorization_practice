import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B', photoURL: null };

const SHORT_EDGE_SET = '/drill?drill=EDGE_NOTATION_DRILL&count=5';
const ACTIVITY = '/drill?activity=blindfold-solve';

test.use({ timezoneId: 'America/New_York' });
test.describe.configure({ timeout: 90_000 });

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

async function saveGradedSet(page: Page): Promise<void> {
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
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
}): Promise<void> {
  if (!page.url().includes('activity=blindfold-solve')) await page.goto(ACTIVITY);
  await page.locator('#log-attempt-btn').click();
  await page.locator(`#attempt-mode-${options.mode ?? 'independent'}`).click();
  await page.locator(`#attempt-outcome-${options.outcome}`).click();
  if (options.symptom) await page.locator(`#attempt-symptom-${options.symptom}`).click();
  await page.locator('#attempt-save-btn').click();
  await expect(page.locator('#attempt-journal-status')).toContainText(/saved/i);
}

test('guest practice, next-day review, sign-in import, recovery, success, correction and account switch', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));

  await saveGradedSet(page);
  await page.goto('/intro.html');
  await page.goto('/');
  await expect(page.locator('#daily-plan')).toBeVisible();

  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await page.goto('/drill');
  await expect(page.locator('#daily-plan-drill')).toContainText(/Review eight edge stickers|due today/i);
  await expect(page.locator('#sticker-review-panel')).toBeHidden();
  await page.locator('#sticker-review-chooser').click();
  await expect(page.locator('#sticker-review-panel')).toBeVisible();
  await page.locator('#start-edge-review-btn').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  await answerReviewSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);

  await page.goto('/');
  await signIn(page, learnerA);
  await expect(page.locator('#guest-progress-offer')).toBeVisible();
  await page.locator('#import-guest-progress').click();
  await expect.poll(() => backend.records.get('learner-a')?.notation.length ?? 0).toBeGreaterThan(0);
  await expect.poll(() => backend.records.get('learner-a')?.reviews.length ?? 0).toBeGreaterThan(0);
  expect(backend.records.get('learner-b')?.notation ?? []).toHaveLength(0);

  await page.goto(ACTIVITY);
  await logAttempt(page, { outcome: 'unsuccessful', symptom: 'lost-memo' });
  await expect(page.locator('#attempt-recovery')).toContainText(/shorter story/i);
  await page.goto('/');
  await page.reload();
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

  await signOut(page);
  await signIn(page, learnerB);
  await page.goto(ACTIVITY);
  await expect(page.locator('#attempt-history')).not.toContainText(/unsuccessful|lost the memo/i);
  expect(backend.records.get('learner-b')?.attempts ?? []).toHaveLength(0);
  expect(backend.records.get('learner-a')?.attempts.length ?? 0).toBeGreaterThan(0);
});

test('360px and desktop keep journey actions reachable', async ({ page }) => {
  await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await expect(page.locator('#daily-plan a')).toHaveAttribute('href', '/drill?activity=daily-plan');
  await expect(page.locator('#log-attempt-btn')).toHaveCount(0);
  await page.goto(ACTIVITY);
  await expect(page.locator('#log-attempt-btn')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('#home-daily-action')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(8);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/drill');
  await expect(page.locator('#daily-plan-start')).toBeVisible();
  await expect(page.locator('#choose-another-drill')).toBeVisible();
  await expect(page.locator('#start-btn')).toBeHidden();
  await page.locator('[data-drill-group="Letter recognition"] summary').click();
  await page.locator('[data-drill-choice="EDGE_NOTATION_DRILL"]').click();
  await expect(page.locator('#start-btn')).toBeVisible();
});

test('keyboard can start practice, answer a letter and open the journal', async ({ page }) => {
  await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto(SHORT_EDGE_SET);
  await page.locator('#start-btn').focus();
  await expect(page.locator('#start-btn')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#notation-input')).toBeFocused();
  await page.keyboard.type('a');
  await page.keyboard.press('Enter');
  await expect(page.locator('#notation-feedback')).toBeVisible();

  await page.goto('/');
  await saveGradedSet(page);
  await page.goto(ACTIVITY);
  await page.locator('#log-attempt-btn').focus();
  await expect(page.locator('#log-attempt-btn')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#attempt-log-form')).toBeVisible();
  await page.locator('#attempt-outcome-unsuccessful').focus();
  await page.keyboard.press('Enter');
  await page.locator('#attempt-save-btn').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#attempt-journal-status')).toContainText(/saved/i);
});

test('offline reload keeps guest practice, the plan and a logged miss', async ({ page, context }) => {
  await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await saveGradedSet(page);
  await page.goto('/');
  const planId = await page.locator('#daily-plan').getAttribute('data-plan-id');
  expect(planId).toBeTruthy();
  await page.goto(ACTIVITY);
  await logAttempt(page, { outcome: 'unsuccessful', symptom: 'lost-memo' });

  await page.goto('/');
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller) || document.readyState === 'complete');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#daily-plan')).toHaveAttribute('data-plan-id', planId!);
  await expect(page.locator('#home-daily-action')).toBeVisible();
  await page.goto(ACTIVITY);
  await expect(page.locator('#attempt-history')).toContainText(/unsuccessful/i);
  await expect(page.locator('#attempt-recovery')).toContainText(/shorter story/i);
  await context.setOffline(false);
});

test('duplicate save, import and attempt actions do not double-count', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA]);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expect.poll(async () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length)).toBe(1);

  await page.goto('/intro.html');
  await page.goto('/');
  await signIn(page, learnerA);
  await expect(page.locator('#guest-progress-offer')).toBeVisible();
  await page.locator('#import-guest-progress').click();
  await page.locator('#import-guest-progress').click({ force: true }).catch(() => undefined);
  await expect(page.locator('#guest-progress-offer')).toBeHidden();
  await expect.poll(() => backend.records.get('learner-a')?.notation.length ?? 0).toBe(1);
  await expect.poll(() => backend.records.get('learner-a')?.progress.started ?? false).toBe(true);
  expect(backend.records.get('learner-a')?.progress.last_visited_lesson).toBe(1);

  await page.goto(ACTIVITY);
  await page.locator('#log-attempt-btn').click();
  await page.locator('#attempt-mode-independent').click();
  await page.locator('#attempt-outcome-unsuccessful').click();
  await page.locator('#attempt-symptom-lost-memo').click();
  await page.locator('#attempt-save-btn').dblclick();
  await expect(page.locator('#attempt-history li')).toHaveCount(1);
  await expect.poll(() => backend.records.get('learner-a')?.attempts.length ?? 0).toBe(1);
});
