import { expect, test, type Locator, type Page } from '@playwright/test';
import { stubLocalPublicApi } from './public-api';
import { installFakeAccounts, signIn, type FakeUser } from './fake-account';

const SECRET = 'sample-secret-do-not-forward';
const learner: FakeUser = { uid: 'learner-share', email: 'share@example.com', displayName: 'Share Learner', photoURL: null };

test.use({ serviceWorkers: 'block' });

type ShareStub = {
  mode: 'success' | 'abort' | 'deny' | 'unavailable';
  clipboard: 'ok' | 'deny' | 'unavailable';
};

async function stubShareApis(page: Page, stub: ShareStub): Promise<void> {
  await page.addInitScript(value => {
    const calls: Array<{ url?: string; text?: string; title?: string }> = [];
    const copied: string[] = [];
    (window as unknown as { __shareCalls: typeof calls; __copied: typeof copied }).__shareCalls = calls;
    (window as unknown as { __copied: typeof copied }).__copied = copied;
    if (value.mode === 'unavailable') {
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
    } else {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: { url?: string; text?: string; title?: string }) => {
          calls.push(data);
          if (value.mode === 'abort') {
            const error = new Error('Share canceled');
            error.name = 'AbortError';
            throw error;
          }
          if (value.mode === 'deny') throw new Error('NotAllowedError');
        }
      });
    }
    if (value.clipboard === 'unavailable') {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    } else {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            if (value.clipboard === 'deny') throw new Error('NotAllowedError');
            copied.push(text);
          }
        }
      });
    }
  }, stub);
}

async function openFooterShare(page: Page) {
  const trigger = page.locator('#main-footer').getByRole('button', { name: 'Share site' });
  await expect(trigger).toBeVisible();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: /share/i });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function shareDestination(dialog: Locator): Promise<string> {
  return (await dialog.locator('[data-share-url]').inputValue()).trim();
}

function assertCleanDestination(href: string): URL {
  const url = new URL(href);
  expect(url.origin).toBe('https://blindfoldcubing.com');
  expect(url.searchParams.has('utm_source')).toBeFalsy();
  expect(url.searchParams.has('utm_medium')).toBeFalsy();
  expect(url.searchParams.has('utm_campaign')).toBeFalsy();
  expect(href).not.toContain(SECRET);
  expect(href).not.toContain('localhost');
  expect(href).not.toContain('127.0.0.1');
  return url;
}

function assertPublicShareUrl(href: string, campaign: 'site' | 'drill'): URL {
  const url = new URL(href);
  expect(url.origin).toBe('https://blindfoldcubing.com');
  expect(url.searchParams.get('utm_source')).toBe('blindfoldcubing');
  expect(url.searchParams.get('utm_medium')).toBe('share');
  expect(url.searchParams.get('utm_campaign')).toBe(campaign);
  expect(href).not.toContain(SECRET);
  expect(href).not.toContain('localhost');
  expect(href).not.toContain('127.0.0.1');
  return url;
}

async function finishFlashPairs(page: Page): Promise<void> {
  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await page.locator('#pair-count').fill('2');
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
  await page.locator('#next-btn').click();
  await page.locator('#next-btn').click();
  await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
  await page.locator('input[name="quality"][value="3"]').check();
  await page.locator('#empty-recall-btn').click();
  await expect(page.locator('#session-result-actions')).toBeVisible();
  await page.locator('#rating-note-details summary').click();
}

test('footer dialog previews canonical site copy on standalone and SPA routes', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page, { mode: 'success', clipboard: 'ok' });
  await page.goto('/intro.html?debug=' + SECRET + '&email=learner@example.com');
  const standalone = await openFooterShare(page);
  await expect(standalone.locator('[data-share-text]')).toHaveValue(/blindfold/i);
  const destination = standalone.locator('[data-share-url]');
  await expect(destination).toBeVisible();
  assertCleanDestination(await destination.inputValue());
  await standalone.getByRole('button', { name: 'Copy link' }).click();
  const copiedSite = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  assertPublicShareUrl(copiedSite.at(-1) ?? '', 'site');
  await expect(standalone.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await expect(standalone.getByRole('button', { name: 'Copy text' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(standalone).toHaveCount(0);

  await page.goto('/?utm_source=ads&debug=' + SECRET);
  const spa = await openFooterShare(page);
  assertCleanDestination(await shareDestination(spa));
  await spa.getByRole('button', { name: 'Copy link' }).click();
  const copiedSpa = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  assertPublicShareUrl(copiedSpa.at(-1) ?? '', 'site');
  expect(await spa.innerText()).not.toContain(SECRET);
});

test('native share uses prepared public data and treats AbortError as cancellation', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page, { mode: 'success', clipboard: 'ok' });
  await page.goto('/');
  const dialog = await openFooterShare(page);
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  const calls = await page.evaluate(() => (window as unknown as { __shareCalls: Array<{ url?: string; text?: string }> }).__shareCalls);
  expect(calls).toHaveLength(1);
  assertPublicShareUrl(calls[0].url ?? '', 'site');
  expect(calls[0].text ?? '').not.toContain('https://blindfoldcubing.com/');
  expect(`${calls[0].text ?? ''} ${calls[0].url ?? ''}`.split('https://blindfoldcubing.com/').length - 1).toBe(1);

  await page.keyboard.press('Escape');
  await stubShareApis(page, { mode: 'abort', clipboard: 'ok' });
  await page.reload();
  const cancelled = await openFooterShare(page);
  await cancelled.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(cancelled.getByRole('status')).toContainText(/cancel/i);
  await expect(cancelled.getByRole('button', { name: 'Copy link' })).toBeEnabled();
});

test('denied share, copy failure and missing APIs keep accessible fallbacks', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page, { mode: 'deny', clipboard: 'deny' });
  await page.goto('/');
  const denied = await openFooterShare(page);
  await denied.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(denied.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await denied.getByRole('button', { name: 'Copy link' }).click();
  await expect(denied.getByRole('status')).toContainText(/select|copy/i);
  const selectable = denied.locator('[data-share-url], [data-share-text]').first();
  await expect(selectable).toBeVisible();

  await page.keyboard.press('Escape');
  await stubShareApis(page, { mode: 'unavailable', clipboard: 'unavailable' });
  await page.reload();
  const fallback = await openFooterShare(page);
  await expect(fallback.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
  await expect(fallback.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await fallback.getByRole('button', { name: 'Copy text' }).click();
  await expect(fallback.getByRole('status')).toContainText(/select|unavailable|copy/i);
  await expect(fallback.locator('[data-share-text]')).toBeVisible();
});

test('copy link and copy text write only the prepared public payload', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page, { mode: 'unavailable', clipboard: 'ok' });
  await page.goto('/privacy.html');
  const dialog = await openFooterShare(page);
  const href = await shareDestination(dialog);
  assertCleanDestination(href);
  await dialog.getByRole('button', { name: 'Copy link' }).click();
  await expect(dialog.getByRole('status')).toContainText(/copied/i);
  let copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  const attributed = copied.at(-1) ?? '';
  assertPublicShareUrl(attributed, 'site');
  expect(attributed.startsWith(href)).toBeTruthy();
  await dialog.getByRole('button', { name: 'Copy text' }).click();
  copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied.at(-1)).toContain(attributed);
  expect((copied.at(-1) ?? '').split(attributed).length - 1).toBe(1);
  expect(copied.join('\n')).not.toContain(SECRET);
});

test('graded results share a guest-safe drill invitation and never auto-start', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page, { mode: 'success', clipboard: 'ok' });
  await finishFlashPairs(page);
  await expect(page.locator('[data-drill-feedback]')).toContainText(/Private note/);
  await page.locator('[data-drill-feedback] textarea').fill('Private sentinel note');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /share/i });
  await dialog.getByRole('button', { name: 'Invite someone to practice' }).click();
  const preview = await shareDestination(dialog);
  const clean = assertCleanDestination(preview);
  expect(clean.pathname).toBe('/drill');
  expect(clean.searchParams.get('drill')).toBe('FLASH_PAIRS');
  expect(clean.searchParams.get('count')).toBe('2');
  await dialog.getByRole('button', { name: 'Copy link' }).click();
  const href = (await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).at(-1) ?? '';
  const url = assertPublicShareUrl(href, 'drill');
  expect(url.pathname).toBe('/drill');
  expect(url.searchParams.get('drill')).toBe('FLASH_PAIRS');
  expect(url.searchParams.get('count')).toBe('2');
  expect(await dialog.innerText()).not.toContain('Private sentinel note');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-drill-feedback] textarea')).toHaveValue('Private sentinel note');

  await page.goto(url.pathname + url.search);
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect(page.locator('#session-screen')).toHaveClass(/hidden/);
  await expect(page.locator('#pair-count')).toHaveValue('2');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('guest landings for every installed drill stay on setup without Bluetooth', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await stubLocalPublicApi(page, baseURL);
  const drills = [
    ['FLASH_PAIRS', '2'],
    ['EDGE_NOTATION_DRILL', '5'],
    ['CORNER_NOTATION_DRILL', '12'],
    ['EDGE_TRACING_DRILL', '1'],
    ['CORNER_TRACING_DRILL', '1'],
    ['EDGE_MEMORIZATION', '4'],
    ['CORNER_MEMORIZATION', '4']
  ] as const;
  for (const [drill, count] of drills) {
    await page.goto(`/drill?drill=${drill}&count=${count}&utm_source=blindfoldcubing&utm_medium=share&utm_campaign=drill`);
    await expect(page.locator('#start-btn')).toBeVisible();
    await expect(page.locator('#drill-configuration')).toBeVisible();
    await expect(page.locator('#session-screen')).toHaveClass(/hidden/);
    await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
    await expect(page.locator('#tracing-screen')).toHaveClass(/hidden/);
    await expect(page.locator('#smart-cube-screen')).toHaveClass(/hidden/);
    expect(page.url()).not.toContain('requestDevice');
  }
  for (const [drill, count] of [['LETTER_EXECUTION', '6'], ['BLIND_SEQUENCE', '4'], ['ALGORITHM_DRILL', '6']] as const) {
    await page.goto(`/drill?drill=${drill}&count=${count}&utm_source=blindfoldcubing&utm_medium=share&utm_campaign=drill`);
    await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#start-btn')).toBeHidden();
    await expect(page.locator('#session-screen')).toHaveClass(/hidden/);
    await expect(page.locator('#notation-screen')).toHaveClass(/hidden/);
    await expect(page.locator('#tracing-screen')).toHaveClass(/hidden/);
    expect(page.url()).not.toContain('requestDevice');
  }
});

test('unsafe review and token URLs never leak into the share dialog', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page, { mode: 'success', clipboard: 'ok' });
  await page.goto('/drill?review=edge&debug=' + SECRET);
  const footer = await openFooterShare(page);
  assertCleanDestination(await shareDestination(footer));
  await footer.getByRole('button', { name: 'Copy link' }).click();
  const copiedFooter = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  assertPublicShareUrl(copiedFooter.at(-1) ?? '', 'site');
  await page.keyboard.press('Escape');
  await page.goto('/?token=' + SECRET);
  await expect(page.locator('#main-footer').getByRole('button', { name: 'Share site' })).toHaveCount(0);
});

test('SPA route change closes the dialog and signed-in 360px use stays available', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page, { mode: 'success', clipboard: 'ok' });
  await installFakeAccounts(page, [learner]);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await signIn(page, learner);
  await openFooterShare(page);
  await page.evaluate(() => {
    document.querySelector<HTMLAnchorElement>('#main-navigation a[data-route="/tutorials"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await expect(page.getByRole('dialog', { name: /share/i })).toHaveCount(0);
  const trigger = page.locator('#main-footer').getByRole('button', { name: 'Share site' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: /share/i });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(360);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});
