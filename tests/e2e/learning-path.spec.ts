import { test, expect, type Page } from '@playwright/test';

async function completeMiniSolve(page: Page): Promise<void> {
  await expect(page.locator('#mini-solve-cube svg')).toBeVisible();
  await page.locator('#mini-solve-cube [data-letter="o"]').click();
  await expect(page.locator('#mini-solve-feedback')).toContainText('Right edge');
  await page.locator('#mini-solve-cube [data-letter="a"]').click();
  await expect(page.locator('#mini-solve-feedback')).toContainText('Not that place');
  await page.locator('#mini-solve-cube [data-letter="v"]').click();
  await page.locator('#mini-solve-cube [data-letter="h"]').click();
  await page.locator('#mini-solve-remembered').click();
  await expect(page.locator('#mini-solve-memo-row')).toBeHidden();
  await expect(page.locator('#mini-solve')).not.toContainText('v h');
  await page.locator('#mini-solve-answer').fill('aa');
  await page.getByRole('button', { name: 'Solve from memory' }).click();
  await expect(page.locator('#mini-solve-feedback')).toContainText('Not quite');
  await expect(page.locator('#mini-solve-feedback')).not.toContainText('viking');
  await page.locator('#mini-solve-answer').fill('v h');
  await page.getByRole('button', { name: 'Solve from memory' }).click();
  await expect(page.locator('#mini-solve-prompt')).toContainText('You remembered two targets');
  await page.locator('#mini-solve-apply-swap').click();
  await expect(page.locator('#mini-solve-feedback')).toContainText('corners');
  for (const letter of ['b', 'm', 'v', 'o']) {
    await expect(page.locator(`#mini-solve-cube [data-letter="${letter}"] rect`)).toHaveAttribute('stroke', '#d500f9');
  }
  await page.locator('#mini-solve-apply-swap').click();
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

  test('new user completes the mini solve and reaches lesson 3', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#home-start-cta-label')).toHaveText('Start learning');
    await expect(page.locator('#home-drills-link')).toHaveText('I already solve blind: go to drills');
    await expect(page.getByRole('heading', { name: 'Where are you with blind solving?' })).toHaveCount(0);
    await page.locator('#home-start-cta').click();
    await expect(page).toHaveURL(/intro\.html/);
    await expect(page.locator('.lesson-top span')).toHaveText('Introduction: Lesson 1 of 10');
    await expect(page.locator('figure[data-cube] svg')).toBeVisible();
    await page.getByRole('link', { name: '2. Try a tiny blind solve' }).click();
    await expect(page).toHaveURL(/try-blind-solve\.html/);
    await expect(page.locator('.lesson-top span')).toHaveText('Try it: Lesson 2 of 10');

    await completeMiniSolve(page);

    await page.locator('#skill-map-next').click();
    await expect(page).toHaveURL(/lettering-system\.html/);
    await expect(page.locator('.lesson-top span')).toHaveText('Fundamentals: Lesson 3 of 10');
    await expect(page.locator('figure[data-cube] svg').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'One edge, two letters' })).toBeVisible();
    await page.getByRole('link', { name: 'Five edge letters' }).click();

    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#lesson-practice-bar')).toBeVisible();
    await expect(page.locator('#lesson-practice-label')).toContainText('lesson 3: Fundamentals');
    await expect(page.locator('#drill-select')).toHaveValue('EDGE_NOTATION_DRILL');
    await expect(page.locator('#pair-count')).toHaveValue('5');

    await page.locator('#lesson-practice-next').click();
    await expect(page).toHaveURL(/tracing-edges\.html/);
    await page.goto('/');
    await expect(page.locator('#home-start-cta-label')).toHaveText('Continue: 4. Tracing edges');
    const completed = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_course_progress_v2') ?? '{}').completedLessons);
    expect(completed).not.toContain(3);
  });

  test('marked skills are skipped and can be undone', async ({ page }) => {
    await page.goto('/try-blind-solve.html');
    await page.locator('[data-mark-skill="read"]').click();
    await expect(page.locator('[data-mark-skill="read"]')).toHaveText('Undo');
    await expect(page.locator('#skill-map-next')).toHaveAttribute('href', '/guides/improve-visualization-memory.html');
    await page.goto('/tutorials');
    await expect(page.getByText('Skipped').first()).toBeVisible();
    await page.goto('/try-blind-solve.html');
    await page.locator('[data-mark-skill="read"]').click();
    await expect(page.locator('#skill-map-next')).toHaveAttribute('href', '/lettering-system.html');
    await page.locator('[data-mark-skill="read"]').click();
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
    await page.getByRole('link', { name: '2. Try a tiny blind solve' }).click();
    await expect(page).toHaveURL(/try-blind-solve\.html/);
    await page.getByRole('link', { name: '3. Fundamentals' }).click();
    await expect(page).toHaveURL(/lettering-system\.html/);
    await expect(page.locator('figure[data-cube] svg').first()).toBeVisible();
    const completed = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_course_progress_v2') ?? '{}').completedLessons);
    expect(completed).toEqual(expect.arrayContaining([1, 2]));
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
    await page.goto('/try-blind-solve.html');
    await completeMiniSolve(page);
    await expect(page.locator('#skill-map-next')).toBeVisible();
  });

  test('recall hints stay optional and a revealed pair is not called remembered', async ({ page }) => {
    await page.goto('/try-blind-solve.html');
    await page.locator('#mini-solve-cube [data-letter="v"]').click();
    await page.locator('#mini-solve-cube [data-letter="h"]').click();
    await page.locator('#mini-solve-remembered').click();
    await page.locator('#mini-solve-hint-picture').click();
    await expect(page.locator('#mini-solve-feedback')).toContainText('viking');
    await page.locator('#mini-solve-hint-letters').click();
    await page.locator('#mini-solve-answer').fill('vh');
    await page.getByRole('button', { name: 'Solve from memory' }).click();
    await expect(page.locator('#mini-solve-prompt')).toContainText('letters were revealed');
    await expect(page.locator('#mini-solve-prompt')).not.toContainText('You remembered');
  });

  test('a short lesson set can be saved and returns to the course', async ({ page }) => {
    test.setTimeout(90_000);
    const savedCount = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length);
    const answerPieces = async (count: number) => {
      for (let i = 0; i < count; i++) {
        await expect(page.locator('#notation-counter')).toHaveText(`Piece ${i + 1} of ${count}`);
        await page.locator('#notation-input').fill('a');
        await page.locator('#notation-submit').click();
      }
      await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
    };
    const banner = page.locator('#notation-registration-prompt-container');

    await page.goto('/lettering-system.html');
    await page.getByRole('link', { name: 'Five edge letters' }).click();
    await page.locator('#start-btn').click();
    await expect(page.locator('#notation-timer')).toBeHidden();
    await answerPieces(5);
    await expect(page.locator('#notation-short-milestone')).toBeVisible();
    await expect(banner).toBeHidden();
    expect(await savedCount()).toBe(0);

    await page.locator('#save-notation-btn').click();
    await expect(page.locator('#notation-continue-btn')).toHaveText('Continue to corner notation');
    await expect(banner).toBeVisible();
    expect(await savedCount()).toBe(1);

    // Mistake retries only contain missed pieces, so they stay out of the statistics
    await page.locator('#notation-retry-btn').click();
    await expect(page.locator('#notation-timer')).toBeHidden();
    await expect(page.locator('#notation-counter')).toHaveText(/^Piece 1 of /);
    const counter = await page.locator('#notation-counter').textContent();
    await answerPieces(Number(counter?.split(' of ')[1]));
    await expect(page.locator('#save-notation-btn')).toBeHidden();
    await expect(banner).toBeHidden();
    expect(await savedCount()).toBe(1);

    await page.locator('#notation-view-stats-btn').click();
    await expect(page.locator('#notation-sessions')).toHaveText('1');
    await page.goto('/');
    await expect(page.locator('#home-start-cta-label')).toContainText('Continue: 3. Fundamentals');
  });

  test('saving a lesson notation drill stays on the results screen', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=3');
    await page.locator('#start-btn').click();
    for (let i = 0; i < 24; i++) {
      await page.locator('#notation-input').fill('a');
      await page.locator('#notation-submit').click();
      await page.waitForTimeout(1100);
    }
    await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
    await page.locator('#save-notation-btn').click();
    await expect(page).not.toHaveURL(/\/stats/);
    await expect(page.locator('#notation-lesson-actions')).toBeVisible();
    await expect(page.locator('#notation-continue-btn')).toHaveText('Continue to corner notation');
    await expect(page.locator('#notation-retry-btn')).toBeVisible();
  });

  test('a standalone notation drill still opens statistics after save', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL');
    await expect(page.locator('#lesson-practice-bar')).toBeHidden();
    await page.locator('#start-btn').click();
    for (let i = 0; i < 24; i++) {
      await page.locator('#notation-input').fill('a');
      await page.locator('#notation-submit').click();
      await page.waitForTimeout(1100);
    }
    await page.locator('#save-notation-btn').click();
    await expect(page).toHaveURL(/\/stats/);
  });

  test('lesson pages load versioned scripts without failed requests', async ({ page }) => {
    const failed: string[] = [];
    const isLocal = (url: string) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
    page.on('requestfailed', request => {
      if (isLocal(request.url())) failed.push(request.url());
    });
    page.on('response', response => {
      if (isLocal(response.url()) && response.status() >= 400 && /\.(js|css)(\?|$)/.test(response.url())) {
        failed.push(response.url());
      }
    });

    await page.goto('/guides/solving-edges.html');
    await expect(page.locator('figure[data-cube] svg').first()).toBeVisible();
    const script = page.locator('script[type="module"]');
    await expect(script).toHaveAttribute('src', /\/v\/[^/]+\/dist\/ui\/lesson\.js/);
    const imported = await page.evaluate(() =>
      performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.includes('/dist/'))
    );
    expect(imported.some(name => /\/v\/[^/]+\/dist\/services\/learning-path\.js/.test(name))).toBe(true);
    expect(failed).toEqual([]);
  });

  test('beginner filter keeps every course lesson visible', async ({ page }) => {
    await page.goto('/tutorials');
    await page.locator('#tutorials-filter-beginner').click();
    await expect(page.getByRole('heading', { name: '4. Tracing edges' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '8. Parity and corners' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Progress tracking' })).toHaveCount(0);
  });
});
