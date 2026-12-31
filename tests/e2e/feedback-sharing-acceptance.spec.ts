import { expect, test, type Page } from '@playwright/test';
import { stubLocalPublicApi } from './public-api';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const SECRET = 'sample-secret-do-not-forward';
const SYNTHETIC_ID = 'syntheticForm1';
const learnerA: FakeUser = { uid: 'accept-a', email: 'accept-a@example.com', displayName: 'Accept A', photoURL: null };
const learnerB: FakeUser = { uid: 'accept-b', email: 'accept-b@example.com', displayName: 'Accept B', photoURL: null };

test.use({ serviceWorkers: 'block' });

async function dataLayer(page: Page): Promise<unknown[][]> {
  return page.evaluate(() => (window.dataLayer || []).map(item => Array.from(item as unknown[])));
}

function named(events: unknown[][], name: string): unknown[][] {
  return events.filter(item => item[0] === 'event' && item[1] === name);
}

function assertBounded(parameters: Record<string, unknown>): void {
  const allowed = new Set(['placement', 'kind', 'action', 'drill', 'campaign']);
  for (const key of Object.keys(parameters)) expect(allowed.has(key), key).toBeTruthy();
  const text = JSON.stringify(parameters);
  expect(text).not.toContain(SECRET);
  expect(text).not.toContain('learner@example.com');
  expect(text).not.toContain('?');
  expect(text).not.toMatch(/score|accuracy|session_id|notes/i);
}

async function interceptProviders(page: Page, formId?: string): Promise<string[]> {
  const requested: string[] = [];
  await page.route(/https:\/\/(tally\.so|www\.googletagmanager\.com|www\.google-analytics\.com)\//, async route => {
    requested.push(route.request().url());
    await route.fulfill({ status: 204, body: '' });
  });
  if (formId) {
    await page.route(url => url.pathname.endsWith('.html') || url.pathname === '/' || ['/drill', '/stats', '/tutorials', '/settings', '/playground'].includes(url.pathname.replace(/\/$/, '') || '/'), async route => {
      if (route.request().resourceType() !== 'document') {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.text()).replace(/window\.TALLY_FORM_ID\s*=\s*"[^"]*"/, `window.TALLY_FORM_ID = "${formId}"`);
      const headers = { ...response.headers() };
      delete headers['content-encoding'];
      delete headers['content-length'];
      await route.fulfill({ response, body, headers });
    });
  }
  return requested;
}

async function finishFlashPairs(page: Page, query = ''): Promise<void> {
  await page.goto('/drill?drill=FLASH_PAIRS&count=2' + query);
  await page.locator('#pair-count').fill('2');
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  await page.locator('#next-btn').click();
  await page.locator('#next-btn').click();
  await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);
  await page.locator('input[name="quality"][value="3"]').check();
  await page.locator('#empty-recall-btn').click();
  await expect(page.locator('#session-result-actions')).toBeVisible();
  await page.locator('#rating-note-details summary').click();
}

test('fresh and previously attributed visitors keep first-touch and record one landing', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await interceptProviders(page);
  await page.goto('/intro.html?utm_source=reddit&utm_medium=social&utm_campaign=launch-2027-01');
  const first = await page.evaluate(() => localStorage.getItem('bld_guest_attribution'));
  expect(first).toContain('reddit');

  await page.goto(`/?utm_source=blindfoldcubing&utm_medium=share&utm_campaign=site&debug=${SECRET}`);
  const preserved = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_guest_attribution') || '{}'));
  expect(preserved.utms.utm_source).toBe('reddit');
  expect(preserved.utms.utm_campaign).toBe('launch-2027-01');
  await expect.poll(async () => named(await dataLayer(page), 'shared_link_opened').length).toBe(1);
  assertBounded(named(await dataLayer(page), 'shared_link_opened')[0][2] as Record<string, unknown>);
  await page.reload();
  await expect(page.locator('#main-footer').getByRole('button', { name: 'Share site' })).toBeVisible();
  await expect.poll(async () => page.evaluate(() => sessionStorage.getItem('bld_share_referral_v1'))).toBeTruthy();
  expect(named(await dataLayer(page), 'shared_link_opened')).toHaveLength(0);

  await page.evaluate(() => localStorage.removeItem('bld_guest_attribution'));
  await page.goto(`/drill?drill=FLASH_PAIRS&count=2&utm_source=blindfoldcubing&utm_medium=share&utm_campaign=drill&debug=${SECRET}&email=learner@example.com`);
  const fresh = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_guest_attribution') || '{}'));
  expect(fresh.utms.utm_source).toBe('blindfoldcubing');
  expect(fresh.utms.utm_medium).toBe('share');
  expect(fresh.utms.utm_campaign).toBe('drill');
});

test('guest referral landing grades once and ignores remounts, other drills and secrets', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await stubLocalPublicApi(page, baseURL);
  await interceptProviders(page);
  await page.goto(`/drill?drill=FLASH_PAIRS&count=2&utm_source=blindfoldcubing&utm_medium=share&utm_campaign=drill&debug=${SECRET}`);
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect.poll(async () => named(await dataLayer(page), 'shared_link_opened').length).toBe(1);

  await page.goto(`/drill?drill=EDGE_NOTATION_DRILL&count=5&utm_source=blindfoldcubing&utm_medium=share&utm_campaign=drill`);
  await page.locator('#start-btn').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  expect(named(await dataLayer(page), 'referred_drill_started')).toHaveLength(0);

  await page.goto(`/drill?drill=FLASH_PAIRS&count=2&utm_source=blindfoldcubing&utm_medium=share&utm_campaign=drill&debug=${SECRET}`);
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  await expect.poll(async () => named(await dataLayer(page), 'referred_drill_started').length).toBe(1);
  assertBounded(named(await dataLayer(page), 'referred_drill_started')[0][2] as Record<string, unknown>);
  await page.locator('#next-btn').click();
  await page.locator('#next-btn').click();
  await page.locator('input[name="quality"][value="3"]').check();
  await page.locator('#empty-recall-btn').click();
  await expect(page.locator('#session-result-actions')).toBeVisible();
  await expect.poll(async () => named(await dataLayer(page), 'referred_drill_completed').length).toBe(1);
  await page.locator('#rating-note-details summary').click();
  await page.locator('[data-drill-feedback] textarea').fill('Private sentinel note');
  await page.locator('[data-drill-feedback] [data-feedback-save]').click();
  await expect(page.locator('[data-drill-feedback] [data-feedback-status]')).toContainText(/saved/i);

  await page.goto('/');
  await expect(page.locator('#weekly-practice')).toBeVisible();
  await expect(page.locator('#main-footer a[href="/privacy.html"]')).toBeVisible();
  await expect(page.locator('#main-footer').getByRole('button', { name: 'Share site' })).toBeVisible();
});

test('share and feedback events stay allowlisted and fire once per open', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const requested = await interceptProviders(page, SYNTHETIC_ID);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async () => undefined
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => undefined }
    });
  });
  await page.goto('/');
  expect(requested.filter(url => url.includes('tally.so'))).toEqual([]);
  await page.locator('#main-footer').getByRole('button', { name: 'Share site' }).click();
  await expect.poll(async () => named(await dataLayer(page), 'share_opened').length).toBe(1);
  const dialog = page.getByRole('dialog', { name: /share/i });
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await dialog.getByRole('button', { name: 'Copy link' }).click();
  await dialog.getByRole('button', { name: 'Copy text' }).click();
  await expect.poll(async () => named(await dataLayer(page), 'share_action').length).toBe(3);
  named(await dataLayer(page), 'share_action').forEach(item => assertBounded(item[2] as Record<string, unknown>));
  expect(named(await dataLayer(page), 'share_action').map(item => (item[2] as { action: string }).action)).toEqual(['share', 'copy_link', 'copy_text']);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.locator('#main-footer [data-product-feedback="footer"]').click();
  await expect.poll(async () => named(await dataLayer(page), 'product_feedback_opened').length).toBe(1);
  assertBounded(named(await dataLayer(page), 'product_feedback_opened')[0][2] as Record<string, unknown>);
  expect(requested.some(url => url.includes(SECRET))).toBeFalsy();
  await page.keyboard.press('Escape');

  await finishFlashPairs(page);
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const card = page.getByRole('dialog', { name: /^share$/i });
  await expect(card.locator('[data-result-card-preview]')).toHaveAttribute('src', /.+/);
  await card.getByRole('button', { name: 'Download PNG' }).click();
  await expect.poll(async () => named(await dataLayer(page), 'share_action').some(item => (item[2] as { action?: string }).action === 'download')).toBeTruthy();
});

test('malformed campaigns never count as a share landing', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await interceptProviders(page);
  await page.goto(`/?utm_source=ads&utm_medium=cpc&utm_campaign=launch-2027-01&debug=${SECRET}`);
  await expect(page.locator('#main-footer').getByRole('button', { name: 'Share site' })).toBeVisible();
  expect(named(await dataLayer(page), 'shared_link_opened')).toHaveLength(0);
  await page.goto(`/?utm_source=blindfoldcubing&utm_medium=email&utm_campaign=site&debug=${SECRET}`);
  await expect(page.locator('#main-footer').getByRole('button', { name: 'Share site' })).toBeVisible();
  expect(named(await dataLayer(page), 'shared_link_opened')).toHaveLength(0);
  await page.goto(`/?utm_source=blindfoldcubing&utm_campaign=site&debug=${SECRET}&email=learner@example.com`);
  await expect(page.locator('#main-footer').getByRole('button', { name: 'Share site' })).toBeVisible();
  expect(named(await dataLayer(page), 'shared_link_opened')).toHaveLength(0);
});

test('denied storage still lets a referred guest start training', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await interceptProviders(page);
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItem(key: string, value: string) {
      if (String(key).startsWith('bld_share_referral')) throw new Error('denied');
      return original.call(this, key, value);
    };
  });
  await page.goto(`/drill?drill=FLASH_PAIRS&count=2&utm_source=blindfoldcubing&utm_medium=share&utm_campaign=drill`);
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  await page.locator('#next-btn').click();
});

test('expired referrals and account switches do not keep credit', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await interceptProviders(page);
  await page.clock.install();
  await page.goto(`/?utm_source=blindfoldcubing&utm_medium=share&utm_campaign=site`);
  await expect.poll(async () => named(await dataLayer(page), 'shared_link_opened').length).toBe(1);
  await page.clock.fastForward(31 * 60 * 1000);
  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  expect(named(await dataLayer(page), 'referred_drill_started')).toHaveLength(0);

  await installFakeAccounts(page, [learnerA, learnerB]);
  await page.goto(`/?utm_source=blindfoldcubing&utm_medium=share&utm_campaign=site`);
  await signIn(page, learnerA);
  await expect(page.getByRole('button', { name: 'Sign Out' })).toBeVisible();
  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  expect(named(await dataLayer(page), 'referred_drill_started')).toHaveLength(0);
  await signOut(page);
  await expect(page.getByRole('button', { name: 'Login/Sign Up' })).toBeVisible();
  await signIn(page, learnerB);
  await expect(page.getByRole('button', { name: 'Sign Out' })).toBeVisible();
  await page.goto('/');
  expect(named(await dataLayer(page), 'referred_drill_completed')).toHaveLength(0);
});

test('keyboard, 360px, offline and missing config keep training and privacy boundaries', async ({ page, baseURL, context }) => {
  await stubLocalPublicApi(page, baseURL);
  const requested = await interceptProviders(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  const share = page.locator('#main-footer').getByRole('button', { name: 'Share site' });
  await share.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: /share/i });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(360);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(8);
  await page.keyboard.press('Escape');
  await expect(share).toBeFocused();

  await expect(page.locator('[data-product-feedback]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Give feedback' })).toHaveCount(0);
  expect(await page.content()).toContain('window.TALLY_FORM_ID = ""');

  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await expect(page.locator('#start-btn')).toBeVisible();
  await context.setOffline(true);
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  expect(requested.filter(url => url.includes('tally.so'))).toEqual([]);
});

test('signed-in 360px result share and rollback-independent training survive', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await interceptProviders(page);
  await installFakeAccounts(page, [learnerA]);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await signIn(page, learnerA);
  await finishFlashPairs(page);
  await expect(page.locator('#practice-again-btn')).toBeVisible();
  await expect(page.locator('[data-drill-feedback]')).toContainText(/Private note/);
  const trigger = page.getByRole('button', { name: 'Share', exact: true }).first();
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: /^share$/i });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download PNG' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.locator('#main-navigation a[data-route="/drill"]')).toBeVisible();
  await page.goto('/tutorials');
  await expect(page.locator('#tutorials-screen')).not.toHaveClass(/hidden/);
});
