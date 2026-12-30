import { test, expect, type Page } from '@playwright/test';

async function checkTutorials(page: Page) {
  const screen = page.locator('#tutorials-screen');
  await expect(screen).toBeVisible();
  await expect(page.locator('#home-dashboard-screen')).toBeHidden();
  await expect(page.locator('#main-navigation a[href="/drill?activity=daily-drill"]')).toBeVisible();
  await expect(screen.locator('#tutorials-search')).toBeVisible();
  await expect(screen.locator('#tutorials-guides-grid h3')).toHaveCount(17);
  await expect(screen.locator('#tutorials-guides-grid')).toContainText('Tracing edges');
  await expect(page.getByText('Ready to Start Training?')).toHaveCount(0);
}

for (const path of ['/tutorials', '/tutorials/', '/tutorials.html', '/public/tutorials.html']) {
  test('same Tutorials screen and query on direct load and reload of ' + path, async ({ page }) => {
    await page.goto(path + '?utm_source=bookmark#tutorials-screen');
    await expect(page).toHaveURL(/\/tutorials\?utm_source=bookmark#tutorials-screen$/);
    await checkTutorials(page);
    await page.reload();
    await checkTutorials(page);
  });
}

for (const id of ['main-navigation', 'main-footer']) {
  test('Tutorials from ' + id + ' survives refresh', async ({ page }) => {
    await page.goto('/');
    await page.locator('#' + id + ' a[data-route="/tutorials"]').click();
    await checkTutorials(page);
    await page.reload();
    await checkTutorials(page);
    await page.locator('#tutorials-search').fill('parity');
    await expect(page.locator('#tutorials-guides-grid a[href="/guides/parity.html"]')).toBeVisible();
  });
}

test('course index has lesson links before JavaScript loads', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto('/tutorials');
    await expect(page.locator('#tutorials-guides-grid a[href="/guides/first-blind-solve.html"]')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('standalone pages share the app navigation and resource links', async ({ page }) => {
  const destinations = () => page.locator('#mobile-menu a, #main-footer a')
    .evaluateAll(links => links.map(link => [link.textContent?.trim(), link.getAttribute('href')]));
  await page.goto('/');
  const expected = await destinations();
  expect(expected.length).toBeGreaterThan(7);
  for (const path of ['/intro.html', '/guides/parity.html', '/features.html', '/practice/letter-pairs.html',
    '/privacy.html', '/login.html', '/missing-page']) {
    await page.goto(path);
    await expect(page.locator('#main-navigation')).toHaveCount(1);
    await expect(page.locator('#main-footer')).toHaveCount(1);
    expect(await destinations(), path).toEqual(expected);
  }
});

test('mobile menu works on a lesson and follows the daily drill link', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/intro.html');
  const toggle = page.locator('#mobile-menu-toggle');
  await toggle.click();
  await expect(page.locator('#mobile-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await expect(page.locator('#mobile-menu')).toBeHidden();
  await toggle.click();
  await page.locator('#mobile-menu a[href="/drill?activity=daily-drill"]').click();
  await expect(page).toHaveURL(/\/drill\?activity=daily-drill$/);
});
