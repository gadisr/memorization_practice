import { expect, test } from '@playwright/test';

const pages = [
  {
    path: '/practice/speffz-trainer.html',
    title: 'Speffz Trainer | Free Edge and Corner Drills for 3BLD',
    drills: ['EDGE_NOTATION_DRILL', 'CORNER_NOTATION_DRILL']
  },
  {
    path: '/practice/letter-pairs.html',
    title: 'Letter Pair Practice: Flash Pairs and 3BLD Memorization Drills',
    drills: ['FLASH_PAIRS', 'EDGE_MEMORIZATION', 'CORNER_MEMORIZATION']
  },
  {
    path: '/practice/edge-tracing.html',
    title: 'Edge Tracing Practice: Learn to Trace Edges for Blindfold Cubing',
    drills: ['EDGE_TRACING_DRILL']
  }
];

for (const landing of pages) {
  test(`${landing.path} is 200 with SEO tags and drill deep links`, async ({ page, request }) => {
    const response = await request.get(landing.path);
    expect(response.status()).toBe(200);
    await page.goto(landing.path);
    await expect(page).toHaveTitle(landing.title);
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute('href', `https://blindfoldcubing.com${landing.path}`);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      `https://blindfoldcubing.com/media/share/${landing.path.split('/').pop()!.replace('.html', '.png')}`
    );
    for (const drill of landing.drills) {
      await expect(page.locator(`a[href*="drill=${drill}"]:not([href*="count="])`)).toBeVisible();
    }
    await expect(page.locator('[data-lead-form]')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'How to use' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Common mistakes' })).toBeVisible();
  });
}

test('Speffz trainer drill deep link preselects the drill', async ({ page }) => {
  await page.goto('/practice/speffz-trainer.html');
  await page.locator('[data-cta-id="practice_edge_notation"]').click();
  await expect(page).toHaveURL(/drill=EDGE_NOTATION_DRILL/);
  await expect(page.locator('#drill-select')).toHaveValue('EDGE_NOTATION_DRILL');
});

for (const path of ['/lettering-system.html', '/guides/speffz-notation.html', '/practice/speffz-trainer.html']) {
  test(`five-sticker quiz from ${path} uses the lesson 2 drill`, async ({ page }) => {
    await page.goto(path);
    await page.locator('a[href*="EDGE_NOTATION_DRILL"][href*="count=5"]').click();
    await expect(page.locator('#drill-select')).toHaveValue('EDGE_NOTATION_DRILL');
    await expect(page.locator('#pair-count')).toHaveValue('5');
    await page.locator('#start-btn').click();
    await expect(page.locator('#notation-counter')).toHaveText('Piece 1 of 5');
  });
}

test('printable chart labels the diagram and hides the quiz in print', async ({ page }) => {
  await page.goto('/guides/speffz-notation.html');
  const figure = page.locator('figure[data-cube]').first();
  await expect(figure.locator('svg')).toHaveAttribute('aria-label', (await figure.locator('figcaption').innerText()).trim());
  await page.emulateMedia({ media: 'print' });
  await expect(figure).toBeVisible();
  await expect(page.locator('[data-cta-id="speffz_chart_quiz"]')).toBeHidden();
});
