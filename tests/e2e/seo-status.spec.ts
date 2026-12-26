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
});
