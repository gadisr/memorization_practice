import { expect, type Page } from '@playwright/test';

// The static verifier has no API. Keep its guest pages independent of whatever
// happens to be listening on the developer's port 8000.
export async function stubLocalPublicApi(page: Page, baseURL: string | undefined) {
  if (!baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname)) return;
  if (process.env.USE_DOCKER === 'true' || process.env.PLAYWRIGHT_SKIP_WEBSERVER !== '1') return;
  if (process.env.API_BASE_URL !== 'http://localhost:8000/api/v1') return;

  const api = process.env.API_BASE_URL;
  await page.route(api + '/coaching', route => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: { enabled: true, mail_independent: true } });
  });
  await page.route(api + '/stats/population', route => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: {
      avg_accuracy: 0, avg_speed: 0, avg_quality: 0, percentiles: {},
      improvement_benchmarks: [], drill_popularity: {},
      comparison_status: 'unavailable', completed_session_count: 0
    } });
  });
  await page.route(api + '/measurement/events', route => {
    expect(route.request().method()).toBe('POST');
    const { version, events } = route.request().postDataJSON();
    expect(version).toBe(1);
    const results = events.map(({ event_id }: { event_id: string }) => ({ event_id, status: 'stored' }));
    return route.fulfill({ json: { results } });
  });
}
