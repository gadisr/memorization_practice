import { expect, test, type Page } from '@playwright/test';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;

const SNIPPETS = [
  {
    path: '/lettering-system.html',
    title: 'Speffz Lettering Scheme | Interactive 3×3 Cube Maps',
    description: 'Learn the Speffz lettering scheme with interactive edge and corner maps. Find each sticker from A to X, identify the buffers and try a free five-sticker quiz.'
  },
  {
    path: '/practice/speffz-trainer.html',
    title: 'Speffz Trainer | Free Edge and Corner Drills for 3BLD',
    description: 'Use the free Speffz trainer to practice edge and corner letters in your browser. Choose a drill or print the lettering sheet for reference.'
  },
  {
    path: '/guides/speffz-notation.html',
    title: 'Speffz Lettering Chart | Free Printable Cheat Sheet'
  }
] as const;

async function intercept(page: Page): Promise<string[]> {
  const analytics: string[] = [];
  await page.route(ANALYTICS_HOST, async route => {
    analytics.push(route.request().url());
    await route.abort();
  });
  await page.route('**/measurement/events', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results: [] })
    });
  });
  return analytics;
}

test('organic Speffz landings keep the specified titles and descriptions', async ({ page, request }) => {
  for (const snippet of SNIPPETS) {
    const response = await request.get(snippet.path);
    expect(response.status()).toBe(200);
    await page.goto(snippet.path);
    await expect(page).toHaveTitle(snippet.title);
    if ('description' in snippet && snippet.description) {
      await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', snippet.description);
    }
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `https://blindfoldcubing.com${snippet.path}`
    );
    await expect(page.locator('body')).not.toContainText(/downloadable PDF/i);
  }
});

test('lettering lesson and reference open the five-sticker experience from one action', async ({ page }) => {
  test.setTimeout(60_000);
  const analytics = await intercept(page);
  await page.goto('/lettering-system.html');
  await expect(page.locator('[data-letter-reveal="edges"] svg').first()).toBeVisible();
  await expect(page.locator('[data-landing-start]')).toHaveCount(1);
  await page.locator('[data-landing-start]').click();
  await expect(page).toHaveURL(/drill=EDGE_NOTATION_DRILL/);
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await expect(page.locator('#notation-prompt')).toContainText(/highlighted/i);
  await expect(page.locator('#notation-speffz-hint')).toBeVisible();
  await page.goto('/guides/speffz-notation.html');
  await expect(page.getByRole('button', { name: 'Print this page' })).toBeVisible();
  await page.locator('[data-landing-start]').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  expect(analytics).toEqual([]);
});

test('trainer offers an immediate quiz and keeps alternate drill choices', async ({ page }) => {
  await intercept(page);
  await page.goto('/practice/speffz-trainer.html');
  await expect(page.locator('[data-landing-start]')).toHaveCount(1);
  await expect(page.locator('a[data-cta-id="practice_edge_notation"]')).toBeVisible();
  await expect(page.locator('a[data-cta-id="practice_corner_notation"]')).toBeVisible();
  await page.locator('[data-landing-start]').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await page.goto('/practice/speffz-trainer.html');
  await page.locator('a[data-cta-id="practice_edge_notation"]').click();
  await expect(page.locator('#drill-select')).toHaveValue('EDGE_NOTATION_DRILL');
  await expect(page.locator('#start-btn')).toBeVisible();
});

test('mapped landings open the supported short practice presets', async ({ page }) => {
  test.setTimeout(60_000);
  await intercept(page);
  await page.goto('/guides/improve-visualization-memory.html');
  await page.locator('[data-landing-start]').click();
  await expect(page.locator('#pair-counter')).toHaveText('Pair 1 of 3');

  await page.goto('/practice/letter-pairs.html');
  await page.locator('[data-landing-start]').click();
  await expect(page.locator('#pair-counter')).toHaveText('Pair 1 of 5');

  await page.goto('/guides/tracing-edges.html');
  await page.locator('[data-landing-start]').click();
  await expect(page.locator('#tracing-sequence')).toBeVisible();

  await page.goto('/practice/edge-tracing.html');
  await page.locator('[data-landing-start]').click();
  await expect(page.locator('#tracing-sequence')).toBeVisible();

  await page.goto('/guides/parity.html');
  await page.locator('[data-landing-start]').click();
  await expect(page).toHaveURL(/\/guides\/parity\.html#parity-decision/);
  await expect(page.locator('#parity-decision')).toBeVisible();
  await expect(page.locator('#skill-evidence')).toBeVisible();
  await expect(page.locator('#parity-odd-choice')).toBeVisible();
  await expect(page.locator('#smart-cube-screen')).toHaveCount(0);
});

test('paste, reload and Back do not start a new attempt', async ({ page }) => {
  await intercept(page);
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
  await page.goto('/lettering-system.html');
  await page.locator('[data-landing-start]').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  await page.reload();
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
  await page.goBack();
  await expect(page).toHaveURL(/lettering-system\.html/);
  await page.goForward();
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
});

test('campaign attribution, custom counts, no-JS and print stay intact', async ({ page, browser }) => {
  await intercept(page);
  await page.goto('/lettering-system.html?utm_source=google&utm_medium=organic&utm_campaign=speffz-maps');
  await page.locator('[data-landing-start]').click();
  await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  const attribution = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_guest_attribution') || '{}'));
  expect(attribution.utms?.utm_source).toBe('google');
  expect(attribution.utms?.utm_campaign).toBe('speffz-maps');
  expect(attribution.first_landing_path).toMatch(/lettering-system/);

  await page.goto('/drill?drill=FLASH_PAIRS');
  await expect(page.locator('#pair-count')).toHaveValue('8');
  await page.goto('/drill?drill=FLASH_PAIRS&count=8');
  await expect(page.locator('#pair-count')).toHaveValue('8');
  await expect(page.locator('#start-btn')).toBeVisible();

  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/practice/speffz-trainer.html');
  const box = await page.locator('[data-landing-start]').boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  await page.emulateMedia({ media: 'print' });
  await page.goto('/guides/speffz-notation.html');
  await expect(page.locator('figure[data-cube] svg').first()).toBeVisible();
  await expect(page.locator('[data-landing-start]')).toBeHidden();

  const noscript = await browser.newContext({ javaScriptEnabled: false });
  const plain = await noscript.newPage();
  await plain.goto('/lettering-system.html');
  await expect(plain.locator('[data-landing-start]')).toHaveAttribute('href', '/drill?drill=EDGE_NOTATION_DRILL&count=5');
  await plain.locator('[data-landing-start]').click();
  await expect(plain).toHaveURL(/drill=EDGE_NOTATION_DRILL/);
  await noscript.close();
});

test('fresh home stays course-first after landing work', async ({ page }) => {
  await intercept(page);
  await page.goto('/');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
});
