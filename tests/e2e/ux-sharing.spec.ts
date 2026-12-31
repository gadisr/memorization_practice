import { expect, test, type Locator, type Page } from '@playwright/test';
import { stubLocalPublicApi } from './public-api';
import { installFakeAccounts, signIn, type FakeUser } from './fake-account';

const SECRET = 'Private sentinel note';
const SYNTHETIC_ID = 'syntheticForm1';
const learnerA: FakeUser = { uid: 'share-a', email: 'share-a@example.com', displayName: 'Share A', photoURL: null };
const learnerB: FakeUser = { uid: 'share-b', email: 'share-b@example.com', displayName: 'Share B', photoURL: null };

test.use({ serviceWorkers: 'block' });

async function stubShareApis(page: Page, files: 'ok' | 'unavailable' = 'ok'): Promise<void> {
  await page.addInitScript(value => {
    const shares: Array<{ title?: string; text?: string; url?: string; files?: Array<{ name: string }> }> = [];
    const copied: string[] = [];
    (window as unknown as { __shareCalls: typeof shares; __copied: typeof copied }).__shareCalls = shares;
    (window as unknown as { __copied: typeof copied }).__copied = copied;
    if (value === 'unavailable') {
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
    } else {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: { title?: string; text?: string; url?: string; files?: File[] }) => {
          shares.push({
            title: data.title,
            text: data.text,
            url: data.url,
            files: data.files?.map(file => ({ name: file.name }))
          });
        }
      });
    }
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { copied.push(text); } }
    });
  }, files);
}

async function interceptTally(page: Page, formId?: string): Promise<string[]> {
  const requested: string[] = [];
  await page.route(/https:\/\/tally\.so\//, async route => {
    requested.push(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Mock Tally form</p>' });
  });
  if (formId) {
    await page.route(url => url.pathname.endsWith('.html') || url.pathname === '/' || ['/drill', '/stats', '/tutorials', '/settings'].includes(url.pathname.replace(/\/$/, '') || '/'), async route => {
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

async function finishFlashPairs(page: Page): Promise<void> {
  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await page.locator('#pair-count').fill('2');
  await page.locator('#start-btn').click();
  await expect(page.locator('#session-screen')).not.toHaveClass(/hidden/);
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
  await page.locator('#next-btn').click();
  await page.locator('#next-btn').click();
  await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);
  await page.locator('input[name="quality"][value="3"]').check();
  await page.locator('#empty-recall-btn').click();
  await expect(page.locator('#session-result-actions')).toBeVisible();
}

async function finishNotation(page: Page): Promise<void> {
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
  await page.locator('#start-btn').click();
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    await page.locator('#notation-input').fill('a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

async function openShare(page: Page): Promise<Locator> {
  const trigger = page.getByRole('button', { name: 'Share', exact: true }).first();
  await expect(trigger).toBeVisible();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: /^share$/i });
  await expect(dialog).toBeVisible();
  return dialog;
}

function ratingNoteSummary(page: Page): Locator {
  return page.locator('#rating-note-details summary');
}

function assertNoUtmPreview(text: string): void {
  expect(text).not.toMatch(/utm_source|utm_medium|utm_campaign/);
}

test('a graded result offers one Share trigger and one dialog that defaults to the result', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page);
  await finishFlashPairs(page);
  await expect(page.getByRole('button', { name: 'Share practice' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Share result' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(1);
  const dialog = await openShare(page);
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Share my result' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Invite someone to practice' })).toBeVisible();
  await expect(dialog.locator('[data-result-card-preview]')).toHaveAttribute('src', /.+/);
  await expect(dialog.getByRole('button', { name: 'Square' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Story' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download PNG' })).toBeVisible();
  await expect(dialog.locator('[data-result-card-text]')).toBeVisible();
  await expect(dialog.locator('[data-share-text]')).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Share', exact: true }).first()).toBeFocused();
});

test('invite mode shows a clean destination and copies the attributed link once', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page, 'unavailable');
  await finishFlashPairs(page);
  const dialog = await openShare(page);
  await dialog.getByRole('button', { name: 'Invite someone to practice' }).click();
  const preview = await dialog.locator('[data-share-text]').inputValue();
  const destination = await dialog.locator('[data-share-url]').inputValue();
  assertNoUtmPreview(preview + destination);
  expect(destination).toContain('https://blindfoldcubing.com/drill');
  expect(destination).toContain('drill=FLASH_PAIRS');
  await dialog.getByRole('button', { name: 'Copy link' }).click();
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied.at(-1)).toContain('utm_source=blindfoldcubing');
  expect(copied.at(-1)).toContain('utm_campaign=drill');
  await dialog.getByRole('button', { name: 'Copy text' }).click();
  const afterText = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  const payload = afterText.at(-1) ?? '';
  expect(payload.split(copied.at(-1)!).length - 1).toBe(1);
});

test('untimed notation keeps informational time on screen, History and the card', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page, 'unavailable');
  await finishNotation(page);
  const summary = page.locator('#notation-result-summary');
  await expect(summary).toContainText(/\/ 5 correct/);
  await expect(summary).not.toContainText(/s per (sticker|piece)/i);
  await expect(summary).toContainText(/informational/i);
  const dialog = await openShare(page);
  await expect(dialog).toContainText(/Edge Notation/);
  await expect(dialog.locator('[data-result-card-text]')).toHaveValue(/untimed|short/i);
  await expect(dialog.locator('[data-result-card-text]')).toHaveValue(/informational/i);
  expect(await dialog.locator('[data-result-card-text]').inputValue()).not.toMatch(/s per (sticker|piece)/i);
  await page.keyboard.press('Escape');
  await page.goto('/stats');
  await page.locator('#stats-sessions-tbody tr').first().click();
  await expect(page.locator('#session-detail-body')).not.toContainText(/per piece/i);
  await expect(page.locator('#session-detail-body')).toContainText(/informational/i);
});

test('private notes stay collapsed until requested and remain separate from Tally', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const requested = await interceptTally(page, SYNTHETIC_ID);
  await finishFlashPairs(page);
  const noteSummary = ratingNoteSummary(page);
  await expect(noteSummary).toBeVisible();
  await expect(noteSummary).toHaveText('Add a private note');
  await expect(page.locator('[data-drill-feedback] textarea')).toHaveCount(0);
  await expect(page.locator('[data-feedback-save]')).toHaveCount(0);
  await noteSummary.click();
  await expect(page.locator('[data-drill-feedback] textarea')).toBeVisible();
  await expect(page.locator('[data-feedback-save]')).toBeHidden();
  await page.locator('[data-drill-feedback] textarea').fill(SECRET);
  await expect(page.locator('[data-feedback-save]')).toBeVisible();
  await page.locator('[data-feedback-save]').click();
  await expect(page.locator('[data-drill-feedback]')).toContainText(SECRET);
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible();
  await expect(page.locator('[data-drill-feedback] textarea')).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await page.locator('[data-drill-feedback] textarea').fill('Edited private note');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('[data-drill-feedback]')).toContainText(SECRET);
  await page.getByRole('button', { name: 'Give feedback on this drill' }).click();
  await expect(page.getByRole('dialog', { name: /give feedback/i })).toBeVisible();
  expect(requested.join('\n')).not.toContain(SECRET);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-drill-feedback]')).toContainText(SECRET);
});

test('missing Tally hides only product feedback and owner isolation keeps notes private', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  const requested = await interceptTally(page);
  await installFakeAccounts(page, [learnerA, learnerB]);
  await page.goto('/');
  await signIn(page, learnerA);
  await finishFlashPairs(page);
  await expect(page.getByRole('button', { name: 'Give feedback on this drill' })).toHaveCount(0);
  expect(requested).toEqual([]);
  await ratingNoteSummary(page).click();
  await expect(page.locator('[data-drill-feedback] textarea')).toBeVisible();
  await page.locator('[data-drill-feedback] textarea').fill('Learner A note');
  await page.locator('[data-feedback-save]').click();
  await signIn(page, learnerB);
  await page.goto('/stats');
  await expect(page.locator('body')).not.toContainText('Learner A note');
});

test('incomplete History offers an invitation and 360px keeps Close and the primary action reachable', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubShareApis(page, 'unavailable');
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/stats');
  await page.evaluate((secret) => {
    localStorage.setItem('bld_trainer_sessions', JSON.stringify([{
      id: 'legacy-share',
      date: '2026-06-10T16:00:00.000Z',
      drillType: 'FLASH_PAIRS',
      pairCount: 2,
      pairs: [],
      timings: [],
      averageTime: 1,
      recallAccuracy: null,
      notes: secret
    }]));
  }, SECRET);
  await page.reload();
  await page.locator('#stats-sessions-tbody tr').first().click();
  const dialog = await openShare(page);
  await expect(dialog.getByRole('button', { name: 'Invite someone to practice' })).toBeVisible();
  await expect(dialog.locator('#share-result-panel')).toBeHidden();
  await expect(dialog.locator('[data-result-card-preview]')).toBeHidden();
  const close = dialog.getByRole('button', { name: 'Close' });
  const primary = dialog.getByRole('button', { name: /copy link|share/i }).first();
  await expect(close).toBeVisible();
  await expect(primary).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(360);
  expect(box?.height ?? 0).toBeLessThanOrEqual(760);
  const closeBox = await close.boundingBox();
  expect(closeBox?.y ?? 0).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Share', exact: true }).first()).toBeFocused();
  await expect(page.locator('#main-footer').getByRole('button', { name: 'Share site' })).toBeVisible();
});
