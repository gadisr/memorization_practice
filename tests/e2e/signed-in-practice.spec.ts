import { test, expect, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, type FakeNotationSession, type FakeUser } from './fake-account';

const learner: FakeUser = {
  uid: 'learner-a',
  email: 'a@example.com',
  displayName: 'Learner A',
  photoURL: null
};

const edgeColors: Record<string, string> = {
  'rgb(255, 255, 255)': 'white',
  'rgb(255, 215, 0)': 'yellow',
  'rgb(229, 57, 53)': 'red',
  'rgb(255, 111, 0)': 'orange',
  'rgb(67, 160, 71)': 'green',
  'rgb(30, 136, 229)': 'blue'
};

function notation(id: string): FakeNotationSession {
  return {
    id,
    session_date: '2026-12-20T12:00:00.000Z',
    drill_type: 'EDGE_NOTATION_DRILL',
    attempts: [],
    total_pieces: 5,
    correct_count: 4,
    accuracy: 80,
    average_time: 1.2
  };
}

async function edgeLetters(page: Page): Promise<Record<string, string>> {
  const response = await page.request.get('/public/data/edge-notation.json');
  const pieces = await response.json() as { colors: [string, string]; notation: string }[];
  return Object.fromEntries(pieces.map(piece => [piece.colors.join('|'), piece.notation]));
}

async function answerShortEdgeSet(page: Page, correct: boolean): Promise<void> {
  const letters = await edgeLetters(page);
  await page.locator('#start-btn').click();
  await expect(page.locator('#notation-input')).toBeFocused();
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    const colors = await page.locator('#color-squares-container .color-square').evaluateAll(nodes =>
      nodes.map(node => getComputedStyle(node).backgroundColor)
    );
    const key = colors.map(color => edgeColors[color]).join('|');
    const letter = letters[key];
    await page.locator('#notation-input').fill(correct ? letter : (letter === 'a' ? 'b' : 'a'));
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

test.describe('Recommendations, settings and history', () => {
  test('a 0/5 edge set recommends guided review and a 5/5 set recommends continuing', async ({ page }) => {
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5');
    await answerShortEdgeSet(page, false);
    await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
    await expect(page.locator('#notation-primary-action')).toHaveText('Review one missed edge');
    await expect(page.locator('#notation-continue-btn')).toBeVisible();
    await page.locator('#notation-primary-action').click();
    await expect(page.locator('#notation-review-prompt')).toContainText('belong to the same piece');
    await expect(page.locator('#notation-review-side')).toContainText('You are naming the');
    await page.locator('#notation-review-reveal').click();
    await expect(page.locator('#notation-transfer')).toBeVisible();
    await page.locator('#notation-transfer-input').fill('a');
    await page.locator('#notation-transfer-submit').click();
    await expect(page.locator('#notation-transfer-result')).toBeVisible();

    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5');
    await answerShortEdgeSet(page, true);
    await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
    await expect(page.locator('#notation-primary-action')).toHaveText('Continue to corner notation');
    await expect(page.locator('#notation-continue-btn')).toBeVisible();
  });

  test('retrying mistakes leaves the saved session count unchanged', async ({ page }) => {
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5');
    await answerShortEdgeSet(page, false);
    await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
    const saved = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length);
    expect(await saved()).toBe(1);
    await page.locator('#notation-retry-btn').click();
    await expect(page.locator('#notation-counter')).toHaveText(/^Piece 1 of /);
    const total = Number((await page.locator('#notation-counter').textContent())?.split(' of ')[1]);
    for (let piece = 1; piece <= total; piece++) {
      await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of ${total}`);
      await page.locator('#notation-input').fill('a');
      await page.locator('#notation-submit').click();
      await expect(page.locator('#notation-feedback')).toBeVisible();
    }
    await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
    expect(await saved()).toBe(1);
  });

  test('sign in to sync opens Sign In and reports the import count', async ({ page }) => {
    await installFakeAccounts(page, [learner]);
    await page.addInitScript(() => {
      localStorage.setItem('bld_notation_session_guest-1', JSON.stringify({
        id: 'guest-1',
        date: '2026-12-20T12:00:00.000Z',
        drillType: 'EDGE_NOTATION_DRILL',
        attempts: [],
        totalPieces: 5,
        correctCount: 4,
        accuracy: 80,
        averageTime: 1
      }));
    });
    await page.goto('/stats');
    await expect(page.locator('#stats-registration-prompt-container')).toBeHidden();
    await expect(page.locator('#login-button-nav')).toBeVisible();
    await page.locator('#login-button-nav').click();
    await expect(page.locator('#auth-modal-title')).toHaveText('Sign In');
    await expect(page.getByRole('link', { name: 'Create one' })).toBeVisible();
    await signIn(page, learner);
    await expect(page.locator('#notification-message')).toContainText('Transferred 1 session');
  });

  test('settings shows the signed-in identity and log out works', async ({ page }) => {
    await installFakeAccounts(page, [learner]);
    await page.goto('/');
    await signIn(page, learner);
    await page.goto('/settings');
    await expect(page.locator('#settings-user-name')).toHaveText('Learner A');
    await expect(page.locator('#settings-email')).toHaveText('a@example.com');
    await expect(page.locator('#settings-nav-preferences')).toHaveCount(0);
    await expect(page.locator('#settings-change-password-btn')).toHaveCount(0);
    await page.locator('#settings-logout-btn').click();
    await expect(page.locator('#login-button-nav')).toBeVisible();
  });

  test('signed-out Settings explains why sign-in is needed, and signing in opens Settings', async ({ page }) => {
    await installFakeAccounts(page, [learner]);
    await page.goto('/settings');
    await expect(page.locator('#settings-signed-out')).toBeVisible();
    await expect(page.locator('#settings-signed-out')).toContainText('Sign in to use Settings');
    await expect(page.locator('#auth-modal')).toHaveClass(/hidden/);
    await page.locator('#settings-sign-in-btn').click();
    await expect(page.locator('#auth-modal')).not.toHaveClass(/hidden/);
    await expect(page.locator('#auth-modal-title')).toHaveText('Sign In');
    await expect(page.locator('h3', { hasText: 'Sign In' })).toHaveCount(0);
    await page.locator('#close-auth-modal-btn').click();
    await expect(page).toHaveURL(/\/settings/);
    await expect(page.locator('#settings-signed-out')).toBeVisible();

    await signIn(page, learner);
    await expect(page.locator('#settings-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#settings-user-name')).toHaveText('Learner A');
  });

  test('history distinguishes empty, partial and unavailable reads', async ({ page }) => {
    const fake = await installFakeAccounts(page, [learner], {
      'learner-a': { notation: [notation('one')] }
    });
    await page.goto('/stats');
    await signIn(page, learner);
    await expect(page.locator('#stats-sessions-tbody')).toContainText('Edge Notation');

    fake.setNotationStatus('learner-a', 503);
    await page.goto('/stats');
    await expect(page.locator('#stats-notation-error')).toBeVisible();
    await expect(page.locator('#stats-empty-state')).toBeHidden();
    fake.setNotationStatus('learner-a', 200);
    await page.locator('#stats-notation-retry').click();
    await expect(page.locator('#stats-sessions-tbody')).toContainText('Edge Notation');
  });

  test('history counts every page and an empty account stays empty', async ({ page }) => {
    const many = Array.from({ length: 101 }, (_, index) => notation(`session-${index}`));
    await installFakeAccounts(page, [learner], { 'learner-a': { notation: many } });
    await page.goto('/stats');
    await signIn(page, learner);
    await page.locator('#time-range-all').click();
    await expect(page.locator('#notation-sessions')).toHaveText('101');

    const empty = await page.context().browser()?.newContext();
    if (!empty) throw new Error('browser unavailable');
    await installFakeAccounts(empty, [learner]);
    const emptyPage = await empty.newPage();
    await emptyPage.goto('/stats');
    await signIn(emptyPage, learner);
    await expect(emptyPage.locator('#stats-empty-state')).toBeVisible();
    await empty.close();
  });

  test('a known lesson opens even when history is slow', async ({ page }) => {
    const fake = await installFakeAccounts(page, [learner]);
    await page.goto('/');
    await signIn(page, learner);
    await expect(page.locator('#home-start-cta-label')).toHaveText('Start the course');
    fake.delayNotation('learner-a', 2500);
    await page.locator('#home-start-cta').click();
    await expect(page).toHaveURL(/intro\.html/, { timeout: 1500 });
  });

  test('recommendation and settings logout stay usable at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installFakeAccounts(page, [learner]);
    await page.goto('/');
    await signIn(page, learner);
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5');
    await answerShortEdgeSet(page, false);
    await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
    await expect(page.locator('#notation-primary-action')).toBeVisible();
    await page.goto('/settings');
    await expect(page.locator('#settings-logout-btn')).toBeVisible();
  });
});
