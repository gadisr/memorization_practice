import { test, expect } from '@playwright/test';

const notationSession = {
  id: 'seeded-notation',
  date: new Date().toISOString(),
  drillType: 'EDGE_NOTATION_DRILL',
  attempts: [],
  totalPieces: 24,
  correctCount: 12,
  accuracy: 50,
  averageTime: 0.8
};

test.describe('Onboarding polish', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem('pw-storage-ready')) return;
      window.localStorage.clear();
      window.sessionStorage.clear();
      window.sessionStorage.setItem('pw-storage-ready', '1');
    });
  });

  test('direct /drill shows a first-drill hint only for new visitors', async ({ page }) => {
    await page.goto('/drill');
    await expect(page.locator('#first-drill-hint')).toBeVisible();
    await expect(page.locator('#first-drill-hint')).toContainText('lesson 1: Solving the cube piece by piece');
    await expect(page.locator('#first-drill-hint a').nth(1)).toHaveAttribute(
      'href',
      '/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5'
    );

    await page.goto('/drill?drill=EDGE_NOTATION_DRILL');
    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#first-drill-hint')).toBeHidden();
  });

  test('returning visitors with saved sessions do not see the first-drill hint', async ({ page }) => {
    await page.addInitScript((session) => {
      window.localStorage.setItem(`bld_notation_session_${session.id}`, JSON.stringify(session));
    }, notationSession);
    await page.goto('/drill');
    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#first-drill-hint')).toBeHidden();
  });

  test('stats page shows the sync banner and keeps it dismissed', async ({ page }) => {
    await page.addInitScript((session) => {
      window.localStorage.setItem(`bld_notation_session_${session.id}`, JSON.stringify(session));
    }, notationSession);

    await page.addInitScript(() => {
      const day = (offset: number) => {
        const date = new Date();
        date.setDate(date.getDate() - offset);
        return date.toISOString();
      };
      window.localStorage.setItem('bld_notation_session_second', JSON.stringify({
        id: 'seeded-notation-2',
        date: day(1),
        drillType: 'EDGE_NOTATION_DRILL',
        attempts: [],
        totalPieces: 24,
        correctCount: 12,
        accuracy: 50,
        averageTime: 0.8
      }));
    });
    await page.goto('/stats');
    const banner = page.locator('#stats-registration-prompt-container');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/Sign in to back up your progress|two days|three practice sets/i);
    await banner.locator('.registration-close-btn').click();
    await expect(banner).toBeHidden();

    await page.goto('/stats');
    await expect(page.locator('#stats-registration-prompt-container')).toBeHidden();
    await page.goto('/');
    await expect(page.locator('#registration-prompt-container')).toBeHidden();
  });

  test('app footer labels the intro page Solving the cube piece by piece', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#main-footer a[href="/intro.html"]')).toHaveText('Solving the cube piece by piece');
  });

  test('lesson 1 keeps the beginner anchor and lesson 7 links to the move reminder', async ({ page }) => {
    await page.goto('/intro.html#learn-to-solve');
    await expect(page.locator('#learn-to-solve')).toBeInViewport();
    await page.goto('/guides/solving-corners.html');
    await page.getByRole('link', { name: 'move reminder in lesson 6' }).click();
    await expect(page).toHaveURL(/solving-edges\.html#move-notation/);
    await expect(page.locator('#move-notation')).toBeInViewport();
  });

  test('favicon.ico is served', async ({ request }) => {
    const response = await request.get('/favicon.ico');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('icon');
  });
});
