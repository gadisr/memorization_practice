import { test, expect } from '@playwright/test';
import { stubLocalPublicApi } from './public-api';

test.describe('Course onboarding', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem('pw-storage-ready')) return;
      window.localStorage.clear();
      window.sessionStorage.clear();
      window.sessionStorage.setItem('pw-storage-ready', '1');
    });
  });

  test('new user reads lesson 1 and reaches the letter drill', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#home-start-cta-label')).toHaveText('Start the course');
    await expect(page.locator('#home-explore-drills')).toHaveText('Explore drills');
    await expect(page.getByRole('heading', { name: 'Where are you with blind solving?' })).toHaveCount(0);
    await page.locator('#home-start-cta').click();
    await expect(page).toHaveURL(/intro\.html/);
    await expect(page.locator('.lesson-top span')).toHaveText('How it works: Lesson 1 of 10');
    await expect(page.locator('figure[data-facelets] svg')).toBeVisible();
    await page.getByRole('link', { name: '2. Letters' }).click();
    await expect(page).toHaveURL(/lettering-system\.html/);
    await expect(page.locator('.lesson-top span')).toHaveText('Letters: Lesson 2 of 10');
    await expect(page.locator('[data-letter-reveal="edges"] svg').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'One edge, two letters' })).toBeVisible();
    await page.getByRole('link', { name: 'Five edge letters' }).click();

    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#lesson-practice-bar')).toBeVisible();
    await expect(page.locator('#lesson-practice-label')).toContainText('lesson 2: Letters');
    await expect(page.locator('#drill-select')).toHaveValue('EDGE_NOTATION_DRILL');
    await expect(page.locator('#pair-count')).toHaveValue('5');

    await page.locator('#lesson-practice-next').click();
    await expect(page).toHaveURL(/tracing-edges\.html/);
    await page.goto('/');
    await expect(page.locator('#home-start-cta-label')).toHaveText('Continue: 3. Tracing edges');
    const completed = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_course_progress_v3') ?? '{}').completedLessons);
    expect(completed).toContain(1);
    expect(completed).not.toContain(2);
  });

  test('a reader can jump ahead from lesson 1 and continue there', async ({ page }) => {
    await page.goto('/intro.html');
    await page.getByText('Already know some of this?').click();
    await page.getByRole('link', { name: 'I can trace a cube into letters: start at lesson 5, Memorization' }).click();
    await expect(page).toHaveURL(/improve-visualization-memory\.html/);
    await expect(page.locator('.lesson-top span')).toHaveText('Memorization: Lesson 5 of 10');
    await page.goto('/');
    await expect(page.locator('#home-start-cta-label')).toHaveText('Continue: 5. Memorization');
  });

  test('blind solvers can open drills from the homepage', async ({ page }) => {
    await page.goto('/');
    await page.locator('#home-explore-drills').click();
    await expect(page).toHaveURL(/\/drill/);
    await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
  });

  test('lesson next saves progress and diagrams render', async ({ page }) => {
    await page.goto('/intro.html');
    await expect(page.locator('figure[data-facelets] svg')).toBeVisible();
    await page.getByRole('link', { name: '2. Letters' }).click();
    await expect(page).toHaveURL(/lettering-system\.html/);
    await expect(page.locator('[data-letter-reveal="edges"] svg').first()).toBeVisible();
    const completed = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_course_progress_v3') ?? '{}').completedLessons);
    expect(completed).toEqual(expect.arrayContaining([1]));
  });

  test('empty history offers a daily drill without empty skill rows', async ({ page }) => {
    await page.goto('/stats');
    await expect(page.locator('#stats-empty-state')).toBeVisible();
    await expect(page.locator('#stats-empty-cta')).toHaveText('Try today’s drill');
    await expect(page.locator('#daily-plan-stats')).toBeHidden();
    await expect(page.locator('#attempt-journal-stats')).toBeHidden();
    await expect(page.locator('#stats-records')).toBeHidden();
    await expect(page.locator('#stats-body')).toHaveClass(/hidden/);
    await page.locator('#stats-empty-cta').click();
    await expect(page).toHaveURL(/drill\?activity=daily-drill$/);
    await expect(page.locator('#daily-drill-start')).toBeVisible();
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
    // Hold the module on entry to inspect the HTML before personalization.
    let resume!: () => void;
    const gate = new Promise<void>(resolve => { resume = resolve; });
    await page.route('**/dist/app.js', async route => {
      await gate;
      await route.continue();
    });
    try {
      await page.goto('/', { waitUntil: 'commit' });
      await expect(page.locator('#home-card')).toBeAttached();
      await expect(page.locator('#home-card')).toBeHidden();
      await expect(page.locator('#home-introduction')).toBeHidden();
    } finally {
      resume();
    }
    await expect(page.locator('#home-start-cta-label')).toHaveText('Start Your Drills Now');
    await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
    await expect(page.locator('#home-practice')).toBeVisible();
    await expect(page.locator('#home-introduction')).toBeHidden();
    await expect(page.locator('#home-card')).toBeVisible();
    await page.locator('#home-course summary').click();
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

  test('lesson 1 stays usable at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/intro.html');
    await expect(page.getByRole('link', { name: '2. Letters' })).toBeVisible();
    await expect(page.locator('figure[data-facelets] svg')).toBeVisible();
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

    await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
    await expect.poll(savedCount).toBe(1);
    await expect(page.locator('#notation-continue-btn')).toHaveText('Continue to corner notation');
    await expect(banner).toBeHidden();
    expect(await savedCount()).toBe(1);

    // Mistake retries only contain missed pieces, so they stay out of the statistics
    await page.locator('#notation-retry-btn').click();
    await expect(page.locator('#notation-timer')).toBeHidden();
    await expect(page.locator('#notation-counter')).toHaveText(/^Piece 1 of /);
    const counter = await page.locator('#notation-counter').textContent();
    await answerPieces(Number(counter?.split(' of ')[1]));
    await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
    await expect(banner).toBeHidden();
    expect(await savedCount()).toBe(1);

    await page.locator('#notation-view-stats-btn').click();
    await expect(page.locator('#notation-sessions')).toHaveText('1');
    await page.goto('/');
    await expect(page.locator('#home-start-cta-label')).toContainText('Continue: 2. Letters');
  });

  test('saving a lesson notation drill stays on the results screen', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/drill?drill=EDGE_NOTATION_DRILL&lesson=2');
    await page.locator('#start-btn').click();
    await expect(page.locator('#notation-input')).toBeFocused();
    for (let i = 0; i < 24; i++) {
      await expect(page.locator('#notation-counter')).toHaveText(`Piece ${i + 1} of 24`);
      await page.locator('#notation-input').fill('a');
      await page.locator('#notation-submit').click();
      await expect(page.locator('#notation-feedback')).toBeVisible();
    }
    await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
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
    await expect(page.locator('#notation-input')).toBeFocused();
    for (let i = 0; i < 24; i++) {
      await expect(page.locator('#notation-counter')).toHaveText(`Piece ${i + 1} of 24`);
      await page.locator('#notation-input').fill('a');
      await page.locator('#notation-submit').click();
      await expect(page.locator('#notation-feedback')).toBeVisible();
    }
    await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
    await page.locator('#result-continue-btn').click();
    await expect(page).toHaveURL(/\/stats/);
  });

  test('lesson pages load versioned scripts without failed requests', async ({ page, baseURL }) => {
    await stubLocalPublicApi(page, baseURL);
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
    const script = page.locator('script[type="module"][src*="/dist/ui/lesson.js"]');
    await expect(script).toHaveAttribute('src', /\/v\/[^/]+\/dist\/ui\/lesson\.js/);
    const imported = await page.evaluate(() =>
      performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.includes('/dist/'))
    );
    expect(imported.some(name => /\/v\/[^/]+\/dist\/services\/learning-path\.js/.test(name))).toBe(true);
    expect(failed).toEqual([]);
  });

  test('lesson drill links use the drill style', async ({ page }) => {
    const lessons = [
      '/intro.html',
      '/lettering-system.html',
      '/guides/tracing-edges.html',
      '/guides/tracing-corners.html',
      '/guides/improve-visualization-memory.html',
      '/guides/solving-edges.html',
      '/guides/solving-corners.html',
      '/guides/parity.html',
      '/guides/first-blind-solve.html',
      '/guides/practice-and-troubleshooting.html'
    ];

    for (const lesson of lessons) {
      await page.goto(lesson);
      const drillLinks = page.locator('a[href*="/drill?drill="]');
      const count = await drillLinks.count();
      for (let i = 0; i < count; i++) {
        const link = drillLinks.nth(i);
        await expect(link).toHaveClass(/drill-link(?:-inline)?/);
        await expect(link).not.toHaveClass(/(?:^|\s)button(?:\s|$)/);
      }
    }

    await page.goto('/lettering-system.html');
    await expect(page.getByRole('link', { name: 'Five edge letters' })).toBeVisible();
    await expect(page.locator('[data-toggle-letters]').first()).toHaveClass(/button/);
    await expect(page.locator('a.button[href*="/drill"]')).toHaveCount(0);
  });

  test('beginner filter keeps every course lesson visible', async ({ page }) => {
    await page.goto('/');
    await page.locator('a[data-route="/tutorials"]').first().click();
    await page.locator('#tutorials-filter-beginner').click();
    await expect(page.getByRole('heading', { name: '3. Tracing edges' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '8. Parity' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Progress tracking' })).toHaveCount(0);
  });
});
