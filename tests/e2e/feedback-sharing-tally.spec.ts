import { expect, test, type Page, type Request } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { stubLocalPublicApi } from './public-api';
import { installFakeAccounts, signIn, type FakeUser } from './fake-account';

const SYNTHETIC_ID = 'syntheticForm1';
const SECRET = 'sample-secret-do-not-forward';
const learner: FakeUser = { uid: 'learner-tally', email: 'tally@example.com', displayName: 'Tally Learner', photoURL: null };

test.use({ serviceWorkers: 'block' });

function productionCsp(): string {
  const nginx = readFileSync('nginx/nginx.conf', 'utf8');
  const match = nginx.match(/Content-Security-Policy "([^"]+)"/);
  if (!match) throw new Error('production CSP missing');
  return match[1];
}

async function interceptTally(page: Page, options: { formId?: string | null; csp?: boolean; blockFrame?: boolean } = {}): Promise<string[]> {
  const requested: string[] = [];
  await page.route(/https:\/\/tally\.so\//, async route => {
    requested.push(route.request().url());
    if (options.blockFrame) {
      await route.abort();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<!DOCTYPE html><title>Mock Tally</title><p>Mock Tally form</p>'
    });
  });
  await page.route(url => url.pathname.endsWith('.html') || url.pathname === '/' || ['/drill', '/stats', '/tutorials', '/settings', '/playground'].includes(url.pathname.replace(/\/$/, '') || '/'), async route => {
    if (route.request().resourceType() !== 'document') {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    let body = await response.text();
    if (options.formId) {
      body = body.replace(/window\.TALLY_FORM_ID\s*=\s*"[^"]*"/, `window.TALLY_FORM_ID = "${options.formId}"`);
    }
    const headers = { ...response.headers() };
    delete headers['content-encoding'];
    delete headers['content-length'];
    if (options.csp) headers['content-security-policy'] = productionCsp();
    await route.fulfill({ response, body, headers });
  });
  return requested;
}

function tallyRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (request: Request) => {
    if (request.url().includes('tally.so')) seen.push(request.url());
  });
  return seen;
}

async function finishFlashPairs(page: Page): Promise<void> {
  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await page.locator('#pair-count').fill('2');
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('[data-product-feedback="result"]')).toHaveCount(0);
  await page.locator('#next-btn').click();
  await page.locator('#next-btn').click();
  await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);
  await page.locator('input[name="quality"][value="3"]').check();
  await page.locator('#empty-recall-btn').click();
  await expect(page.locator('#session-result-actions')).toBeVisible();
  await page.locator('#rating-note-details summary').click();
}

test('disabled default hides Tally controls and makes no provider requests', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const seen = tallyRequests(page);
  const response = await page.goto('/?token=' + SECRET + '&email=learner@example.com');
  expect(response?.ok()).toBeTruthy();
  expect(await page.content()).toContain('window.TALLY_FORM_ID = ""');
  await expect(page.locator('[data-product-feedback]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Give feedback' })).toHaveCount(0);
  await page.goto('/intro.html');
  await expect(page.getByRole('group', { name: /Was this lesson helpful/i })).toHaveCount(0);
  await page.goto('/login.html');
  await expect(page.getByRole('button', { name: 'Give feedback' })).toHaveCount(0);
  expect(seen).toEqual([]);
});

test('footer dialog uses allowlisted fields and never forwards the current query', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const requested = await interceptTally(page, { formId: SYNTHETIC_ID });
  const seen = tallyRequests(page);
  await page.goto('/?utm_source=ads&debug=' + SECRET + '&email=learner@example.com');
  expect(seen).toEqual([]);
  await expect(page.locator('#main-footer [data-product-feedback="footer"]')).toBeVisible();
  await page.locator('#main-footer [data-product-feedback="footer"]').click();
  const dialog = page.getByRole('dialog', { name: /feedback/i });
  await expect(dialog).toBeVisible();
  const frame = dialog.locator('iframe');
  await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
  await expect(frame).toHaveAttribute('title', /.+/);
  const src = await frame.getAttribute('src');
  expect(src).toBeTruthy();
  const embed = new URL(src!);
  expect(embed.origin).toBe('https://tally.so');
  expect(embed.pathname).toBe('/embed/' + SYNTHETIC_ID);
  expect(embed.searchParams.get('placement')).toBe('footer');
  expect(embed.searchParams.get('page')).toBe('home');
  expect(embed.searchParams.has('token')).toBeFalsy();
  expect(embed.searchParams.has('email')).toBeFalsy();
  expect(src).not.toContain(SECRET);
  const open = dialog.getByRole('link', { name: /Open form in a new tab/i });
  await expect(open).toHaveAttribute('rel', /noreferrer/);
  await expect(open).toHaveAttribute('rel', /noopener/);
  const href = await open.getAttribute('href');
  expect(href).toContain('https://tally.so/r/' + SYNTHETIC_ID);
  expect(href).not.toContain(SECRET);
  expect(requested.some(url => url.includes(SECRET))).toBeFalsy();
  await expect(dialog.getByRole('button', { name: /close/i })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('iframe[src*="tally.so"]')).toHaveCount(0);
  await expect(page.locator('#main-footer [data-product-feedback="footer"]')).toBeFocused();
});

test('production CSP allows the mocked Tally frame on standalone and SPA documents', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await interceptTally(page, { formId: SYNTHETIC_ID, csp: true });
  await page.goto('/intro.html');
  await page.getByRole('button', { name: 'Yes' }).click();
  const frame = page.locator('[role="dialog"] iframe');
  await expect(frame).toBeVisible();
  await expect(frame).toHaveAttribute('src', /https:\/\/tally\.so\/embed\/syntheticForm1/);
  await expect(page.frameLocator('[role="dialog"] iframe').getByText('Mock Tally form')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/settings');
  await page.locator('#settings-screen').getByRole('button', { name: 'Give feedback' }).click();
  await expect(page.locator('[role="dialog"] iframe')).toBeVisible();
});

test('lesson Yes and No preselect helpful and closing never counts as a vote', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const requested = await interceptTally(page, { formId: SYNTHETIC_ID });
  await page.goto('/guides/tracing-edges.html');
  await expect(page.locator('.lesson-nav a[rel="next"]')).toBeVisible();
  const group = page.getByRole('group', { name: /Was this lesson helpful/i });
  await expect(group).toBeVisible();
  await expect(group.getByText(/Send submits the answer/i)).toBeVisible();
  await group.getByRole('button', { name: 'Yes' }).click();
  const src = await page.locator('[role="dialog"] iframe').getAttribute('src');
  const url = new URL(src!);
  expect(url.searchParams.get('placement')).toBe('lesson');
  expect(url.searchParams.get('page')).toBe('lesson');
  expect(url.searchParams.get('lesson')).toBe('3');
  expect(url.searchParams.get('helpful')).toBe('yes');
  await page.keyboard.press('Escape');
  expect(requested.filter(item => item.includes('helpful=no'))).toEqual([]);
  await page.reload();
  await page.getByRole('button', { name: 'No' }).click();
  const again = new URL((await page.locator('[role="dialog"] iframe').getAttribute('src'))!);
  expect(again.searchParams.get('helpful')).toBe('no');
  expect(again.searchParams.get('lesson')).toBe('3');
});

test('settings, graded results and private notes stay separate', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await interceptTally(page, { formId: SYNTHETIC_ID });
  await page.goto('/settings');
  const settingsFeedback = page.locator('#settings-screen').getByRole('button', { name: 'Give feedback' });
  await expect(settingsFeedback).toBeVisible();
  await settingsFeedback.click();
  let src = await page.locator('[role="dialog"] iframe').getAttribute('src');
  expect(new URL(src!).searchParams.get('placement')).toBe('settings');
  expect(new URL(src!).searchParams.get('page')).toBe('settings');
  await page.keyboard.press('Escape');

  await finishFlashPairs(page);
  const product = page.locator('[data-product-feedback="result"]');
  await expect(product).toBeVisible();
  await expect(page.locator('[data-drill-feedback]')).toBeVisible();
  await expect(page.locator('[data-drill-feedback]')).toContainText(/Private note/);
  await page.locator('[data-drill-feedback] textarea').fill('Private sentinel note');
  await product.click();
  src = await page.locator('[role="dialog"] iframe').getAttribute('src');
  expect(src).not.toContain('Private sentinel note');
  expect(new URL(src!).searchParams.get('placement')).toBe('result');
  expect(new URL(src!).searchParams.get('drill')).toBe('FLASH_PAIRS');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-drill-feedback] textarea')).toHaveValue('Private sentinel note');
  const stored = await page.evaluate(() => localStorage.getItem('bld_drill_feedback_v1'));
  expect(stored ?? '').not.toContain('tally');
  await page.locator('[data-drill-feedback] [data-feedback-save]').click();
  await expect(page.locator('[data-drill-feedback] [data-feedback-status]')).toContainText(/saved/i);
});

test('SPA route change closes the dialog and excluded pages stay quiet', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const seen = tallyRequests(page);
  await interceptTally(page, { formId: SYNTHETIC_ID });
  await page.goto('/');
  await page.locator('#main-footer [data-product-feedback="footer"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(() => {
    document.querySelector<HTMLAnchorElement>('#main-navigation a[data-route="/tutorials"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('iframe[src*="tally.so"]')).toHaveCount(0);
  const opened = seen.filter(url => url.includes('tally.so'));
  expect(opened.some(url => url.includes(SECRET))).toBeFalsy();
  await page.goto('/login.html');
  await expect(page.locator('[data-product-feedback]')).toHaveCount(0);
  await page.goto('/unsubscribe.html?token=' + SECRET);
  await expect(page.locator('[data-product-feedback]')).toHaveCount(0);
  await page.goto('/reset-password.html');
  await expect(page.locator('[data-product-feedback]')).toHaveCount(0);
  expect(seen.filter(url => url.includes('tally.so'))).toEqual(opened);
  expect(seen.some(url => url.includes(SECRET))).toBeFalsy();
});

test('offline and blocked frames keep Retry, Close and a new-tab escape', async ({ page, baseURL, context }) => {
  await stubLocalPublicApi(page, baseURL);
  await interceptTally(page, { formId: SYNTHETIC_ID, blockFrame: true });
  await page.goto('/privacy.html');
  await context.setOffline(true);
  await page.locator('#main-footer [data-product-feedback="footer"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/offline/i)).toBeVisible();
  await expect(dialog.getByRole('button', { name: /retry/i })).toBeVisible();
  await expect(dialog.getByRole('link', { name: /Open form in a new tab/i })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /close/i })).toBeVisible();
  await context.setOffline(false);
  await dialog.getByRole('button', { name: /retry/i }).click();
  await expect(dialog.getByRole('link', { name: /Open form in a new tab/i })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /close/i })).toBeVisible();
  await dialog.getByRole('button', { name: /close/i }).click();
  await expect(dialog).toHaveCount(0);
});

test('signed-in settings and 360px keyboard use stay available', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await interceptTally(page, { formId: SYNTHETIC_ID });
  await installFakeAccounts(page, [learner]);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await signIn(page, learner);
  await page.goto('/settings');
  const trigger = page.locator('#settings-screen').getByRole('button', { name: 'Give feedback' });
  await expect(trigger).toBeVisible();
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(360);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});
