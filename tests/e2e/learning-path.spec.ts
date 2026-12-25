import { test, expect, type Page } from '@playwright/test';

async function completeMiniSolve(page: Page): Promise<void> {
  await expect(page.locator('#mini-solve-cube svg')).toBeVisible();
  await page.locator('#mini-solve-cube [data-letter="a"]').click();
  await expect(page.locator('#mini-solve-feedback')).toContainText('Not that place');
  await page.locator('#mini-solve-cube [data-letter="v"]').click();
  await page.locator('#mini-solve-cube [data-letter="h"]').click();
  await page.locator('#mini-solve-remembered').click();
  await page.locator('#mini-solve-answer').fill('aa');
  await page.getByRole('button', { name: 'Solve from memory' }).click();
  await expect(page.locator('#mini-solve-feedback')).toContainText('Not quite');
  await page.locator('#mini-solve-answer').fill('v h');
  await page.getByRole('button', { name: 'Solve from memory' }).click();
  await expect(page.locator('#mini-solve-prompt')).toContainText('You looked once');
}

test.describe('Fundamentals-first onboarding', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem('pw-storage-ready')) return;
      window.localStorage.clear();
      window.sessionStorage.clear();
      window.sessionStorage.setItem('pw-storage-ready', '1');
    });
  });

  test('new user completes the mini solve and reaches lesson 2', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#home-start-cta-label')).toHaveText('Start learning');
    await expect(page.locator('#home-drills-link')).toHaveText('I already solve blind: go to drills');
    await expect(page.getByRole('heading', { name: 'Where are you with blind solving?' })).toHaveCount(0);
    await page.locator('#home-start-cta').click();
    await expect(page).toHaveURL(/intro\.html/);
    await expect(page.locator('.lesson-top span')).toHaveText('The idea: Lesson 1 of 8');
    await expect(page.locator('figure[data-cube] svg')).toBeVisible();

    await completeMiniSolve(page);

    await page.locator('#skill-map-next').click();
    await expect(page).toHaveURL(/lettering-system\.html/);
    await expect(page.locator('.lesson-top span')).toHaveText('Read: Lesson 2 of 8');
    await expect(page.locator('figure[data-cube] svg').first()).toBeVisible();
    await page.getByRole('link', { name: 'Edge Notation drill' }).click();

    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#lesson-practice-bar')).toBeVisible();
    await expect(page.locator('#lesson-practice-label')).toContainText('lesson 2: Letters');
    await expect(page.locator('#drill-select')).toHaveValue('EDGE_NOTATION_DRILL');

    await page.locator('#lesson-practice-next').click();
    await expect(page).toHaveURL(/tracing-edges\.html/);
  });

  test('marked skills are skipped', async ({ page }) => {
    await page.goto('/intro.html');
    await page.locator('[data-mark-skill="read"]').click();
    await expect(page.locator('[data-mark-skill="read"]')).toBeDisabled();
    await expect(page.locator('#skill-map-next')).toHaveAttribute('href', '/guides/improve-visualization-memory.html');
    await page.locator('#skill-map-next').click();
    await expect(page).toHaveURL(/improve-visualization-memory\.html/);
  });

  test('blind solvers can open drills from the homepage', async ({ page }) => {
    await page.goto('/');
    await page.locator('#home-drills-link').click();
    await expect(page).toHaveURL(/\/drill/);
    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
  });

  test('lesson next saves progress and diagrams render', async ({ page }) => {
    await page.goto('/intro.html');
    await expect(page.locator('figure[data-cube] svg')).toBeVisible();
    await page.getByRole('link', { name: '2. Letters' }).click();
    await expect(page).toHaveURL(/lettering-system\.html/);
    await expect(page.locator('figure[data-cube] svg').first()).toBeVisible();
    const completed = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_course_progress') ?? '{}').completedLessons);
    expect(completed).toContain(1);
  });

  test('empty history offers the course instead of zero stats', async ({ page }) => {
    await page.goto('/stats');
    await expect(page.locator('#stats-empty-state')).toBeVisible();
    await expect(page.locator('#stats-empty-cta')).toHaveText('Start learning');
    await expect(page.locator('#stats-body')).toHaveClass(/hidden/);
  });

  test('returning users with saved sessions keep the drill CTA', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('bld_trainer_sessions', JSON.stringify([{
        id: 'existing',
        date: '2026-12-01T00:00:00.000Z',
        drillType: 'FLASH_PAIRS',
        pairCount: 6,
        pairs: [],
        timings: [],
        averageTime: 1,
        recallAccuracy: 100
      }]));
    });
    await page.goto('/');
    await expect(page.locator('#home-start-cta-label')).toHaveText('Start Your Drills Now');
    await page.locator('#home-start-cta').click();
    await expect(page).toHaveURL(/\/drill/);
    await expect(page.locator('#session-screen')).toHaveClass(/hidden/);
  });

  test('flash pairs result stays until the user chooses', async ({ page }) => {
    await page.goto('/drill?drill=FLASH_PAIRS');
    await expect(page.locator('#drill-select')).toHaveValue('FLASH_PAIRS');
    await page.locator('#pair-count').fill('2');
    await page.locator('#start-btn').click();
    await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
    await page.locator('#next-btn').click();
    await page.locator('#next-btn').click();
    await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);

    await page.locator('input[name="quality"][value="3"]').check();
    await page.locator('#empty-recall-btn').click();
    await expect(page.locator('#recall-feedback')).toBeVisible();
    await expect(page.locator('#session-result-actions')).toBeVisible();
    await page.waitForTimeout(3500);
    await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);
    await expect(page).not.toHaveURL(/\/stats/);
  });

  test('mini solve stays usable at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/intro.html');
    await completeMiniSolve(page);
    await expect(page.locator('#skill-map-next')).toBeVisible();
  });
});
