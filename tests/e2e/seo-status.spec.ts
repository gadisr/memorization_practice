import { expect, test } from '@playwright/test';

test.describe('HTTP status', () => {
  test('unknown paths are 404', async ({ request }) => {
    const missing = await request.get('/nonexistent-page-xyz');
    expect(missing.status()).toBe(404);
    const missingGuide = await request.get('/guides/does-not-exist.html');
    expect(missingGuide.status()).toBe(404);
  });

  test('SPA routes are 200', async ({ request }) => {
    for (const path of ['/', '/drill', '/stats', '/tutorials', '/playground', '/settings']) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
    }
    const withQuery = await request.get('/drill?drill=FLASH_PAIRS&lesson=5');
    expect(withQuery.status()).toBe(200);
  });

  test('onboarding.html redirects to intro.html', async ({ request }) => {
    const response = await request.get('/onboarding.html', { maxRedirects: 0 });
    expect(response.status()).toBe(301);
    expect(response.headers()['location']).toBe('/intro.html');
  });

  test('app shells are not indexed as homepage copies', async ({ request }) => {
    const drill = await request.get('/drill');
    const html = await drill.text();
    expect(html).toContain('noindex');
    expect(html).toContain('<title>Drills — Blindfold Cubing Training</title>');
    const tutorials = await request.get('/tutorials');
    const tutorialsHtml = await tutorials.text();
    expect(tutorialsHtml).toMatch(/Tutorials &amp; Guides|Tutorials & Guides/);
    expect(tutorialsHtml).not.toContain('cdn.tailwindcss.com');
  });

  test('HEAD matches GET for routed paths', async ({ request }) => {
    const paths = ['/', '/onboarding.html', '/tutorials', '/ga-init.js', '/favicon.ico', '/about.html'];
    for (const path of paths) {
      const get = await request.get(path, { maxRedirects: 0 });
      const head = await request.head(path, { maxRedirects: 0 });
      expect(head.status(), `HEAD ${path}`).toBe(get.status());
    }
  });

  test('about page is served', async ({ request }) => {
    const response = await request.get('/about.html');
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('hello@blindfoldcubing.com');
  });
});
