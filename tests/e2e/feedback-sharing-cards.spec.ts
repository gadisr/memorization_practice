import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { stubLocalPublicApi } from './public-api';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const SECRET = 'Private sentinel note';
const learnerA: FakeUser = { uid: 'card-a', email: 'card-a@example.com', displayName: 'Card A', photoURL: null };
const learnerB: FakeUser = { uid: 'card-b', email: 'card-b@example.com', displayName: 'Card B', photoURL: null };

test.use({ serviceWorkers: 'block' });

type FileShareStub = {
  files: 'ok' | 'reject-share' | 'no-files' | 'unavailable';
};

async function stubCardShareApis(page: Page, stub: FileShareStub): Promise<void> {
  await page.addInitScript(value => {
    const shares: Array<{ title?: string; text?: string; url?: string; files?: Array<{ name: string; type: string; size: number }> }> = [];
    const downloads: string[] = [];
    (window as unknown as { __cardShares: typeof shares; __cardDownloads: typeof downloads }).__cardShares = shares;
    (window as unknown as { __cardDownloads: typeof downloads }).__cardDownloads = downloads;
    if (value.files === 'unavailable') {
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
    } else {
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: (data: { files?: File[] }) => {
          if (value.files === 'no-files') return !data.files?.length;
          return Boolean(data.files?.length);
        }
      });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: { title?: string; text?: string; url?: string; files?: File[] }) => {
          shares.push({
            title: data.title,
            text: data.text,
            url: data.url,
            files: data.files?.map(file => ({ name: file.name, type: file.type, size: file.size }))
          });
          if (value.files === 'reject-share') throw new Error('NotAllowedError');
        }
      });
    }
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function click() {
      if (this.download) downloads.push(this.download);
      return originalClick.call(this);
    };
  }, stub);
}

function pngSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBeTruthy();
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

async function previewBytes(page: Page): Promise<Buffer> {
  const preview = page.locator('[data-result-card-preview]');
  await expect(preview).toHaveAttribute('src', /.+/);
  const src = await preview.getAttribute('src');
  expect(src).toBeTruthy();
  const bytes = await page.evaluate(async url => {
    const response = await fetch(url!);
    return Array.from(new Uint8Array(await response.arrayBuffer()));
  }, src);
  return Buffer.from(bytes);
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

async function finishNotation(page: Page, drill: string, count = 5): Promise<void> {
  await page.goto(`/drill?drill=${drill}&count=${count}`);
  await page.locator('#start-btn').click();
  for (let piece = 1; piece <= count; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of ${count}`);
    await page.locator('#notation-input').fill(drill.startsWith('CORNER') ? 'A' : 'a');
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
}

async function finishTracing(page: Page, drill: string): Promise<void> {
  await page.goto(`/drill?drill=${drill}`);
  await page.locator('#start-btn').click();
  await expect(page.locator('#tracing-sequence')).toBeVisible();
  await page.locator('#tracing-sequence').fill(drill.startsWith('CORNER') ? 'A B C' : 'a b c');
  await page.locator('#submit-tracing').click();
  await expect(page.locator('#tracing-results')).toBeVisible();
}

async function finishMemo(page: Page, drill: string): Promise<void> {
  await page.goto(`/drill?drill=${drill}&count=2`);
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

async function openResultCard(page: Page) {
  const trigger = page.getByRole('button', { name: 'Share', exact: true }).first();
  await expect(trigger).toBeVisible();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: /^share$/i });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Share my result' })).toBeVisible();
  await expect(dialog.locator('[data-result-card-preview]')).toHaveAttribute('src', /.+/);
  return dialog;
}

test('graded Flash Pairs offers a secondary result card without leaking private notes', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubCardShareApis(page, { files: 'ok' });
  await finishFlashPairs(page);
  await expect(page.locator('#practice-again-btn')).toBeVisible();
  await expect(page.locator('[data-drill-feedback] textarea')).toBeVisible();
  await page.locator('[data-drill-feedback] textarea').fill(SECRET);
  const dialog = await openResultCard(page);
  await expect(dialog).toContainText('Flash Pairs');
  await expect(dialog.locator('[data-result-card-text]')).toHaveValue(/pairs/i);
  expect(await dialog.innerText()).not.toContain(SECRET);
  await expect(page.locator('[data-drill-feedback] textarea')).toHaveValue(SECRET);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('both PNG layouts decode to the advertised sizes and keep a download fallback', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubCardShareApis(page, { files: 'unavailable' });
  await finishFlashPairs(page);
  const dialog = await openResultCard(page);
  const square = pngSize(await previewBytes(page));
  expect(square).toEqual({ width: 1080, height: 1080 });
  await dialog.getByRole('button', { name: /story/i }).click();
  await expect.poll(async () => pngSize(await previewBytes(page))).toEqual({ width: 1080, height: 1920 });
  await expect(dialog.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Download PNG' }).click()
  ]);
  expect(download.suggestedFilename()).toBe('blindfoldcubing-result.png');
  const path = await download.path();
  expect(path).toBeTruthy();
  expect(pngSize(readFileSync(path!))).toEqual({ width: 1080, height: 1920 });
});

test('file sharing uses the prepared PNG and keeps download after rejection', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubCardShareApis(page, { files: 'ok' });
  await finishFlashPairs(page);
  const dialog = await openResultCard(page);
  await expect(dialog.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  const shares = await page.evaluate(() => (window as unknown as {
    __cardShares: Array<{ files?: Array<{ name: string; type: string; size: number }> }>;
  }).__cardShares);
  expect(shares).toHaveLength(1);
  expect(shares[0].files?.[0]?.name).toBe('blindfoldcubing-result.png');
  expect(shares[0].files?.[0]?.type).toBe('image/png');
  expect(shares[0].files?.[0]?.size ?? 0).toBeGreaterThan(100);

  await page.keyboard.press('Escape');
  await stubCardShareApis(page, { files: 'reject-share' });
  await page.reload();
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody tr').first()).toBeVisible();
  await page.locator('#stats-sessions-tbody tr').first().click();
  const history = await openResultCard(page);
  await expect(history.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
  await history.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(history.getByRole('status')).toContainText(/download|copy|share/i);
  await expect(history.getByRole('button', { name: 'Download PNG' })).toBeVisible();
});

test('notation, review, tracing and memorization results each offer a matching card', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await stubLocalPublicApi(page, baseURL);
  await stubCardShareApis(page, { files: 'no-files' });
  await finishNotation(page, 'EDGE_NOTATION_DRILL');
  let dialog = await openResultCard(page);
  await expect(dialog).toContainText(/Edge Notation/);
  await expect(dialog.locator('[data-result-card-text]')).toHaveValue(/sticker|piece/i);
  await expect(dialog.locator('[data-result-card-text]')).toHaveValue(/untimed|short/i);
  await page.keyboard.press('Escape');
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);

  await page.goto('/drill');
  await page.locator('#sticker-review-chooser').click();
  await page.locator('#start-corner-review-btn').click();
  for (let step = 0; step < 20; step++) {
    if (await page.locator('#notation-results-screen').evaluate(node => !node.classList.contains('hidden'))) break;
    await page.locator('#notation-input').fill('A');
    await page.locator('#notation-submit').click();
    await page.waitForTimeout(1100);
  }
  dialog = await openResultCard(page);
  await expect(dialog.locator('[data-result-card-text]')).toHaveValue(/untimed|review/i);
  await page.keyboard.press('Escape');
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);

  await finishNotation(page, 'CORNER_NOTATION_DRILL');
  dialog = await openResultCard(page);
  await expect(dialog).toContainText(/Corner Notation/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);

  await finishTracing(page, 'EDGE_TRACING_DRILL');
  dialog = await openResultCard(page);
  await expect(dialog).toContainText(/Edge Tracing/);
  expect(await dialog.locator('[data-result-card-text]').inputValue()).not.toMatch(/R U|scramble: /i);
  await page.keyboard.press('Escape');

  await finishTracing(page, 'CORNER_TRACING_DRILL');
  dialog = await openResultCard(page);
  await expect(dialog).toContainText(/Corner Tracing/);
  await page.keyboard.press('Escape');

  await finishMemo(page, 'EDGE_MEMORIZATION');
  dialog = await openResultCard(page);
  await expect(dialog).toContainText(/Edge Memorization/);
  await page.keyboard.press('Escape');

  await finishMemo(page, 'CORNER_MEMORIZATION');
  dialog = await openResultCard(page);
  await expect(dialog).toContainText(/Corner Memorization/);
});

test('History details match the graded result and incomplete rows stay invitations', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubCardShareApis(page, { files: 'unavailable' });
  await finishFlashPairs(page);
  const resultText = await (await openResultCard(page)).locator('[data-result-card-text]').inputValue();
  await page.keyboard.press('Escape');
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody tr').first()).toBeVisible();
  await page.locator('#stats-sessions-tbody tr').first().click();
  const history = await openResultCard(page);
  expect(await history.locator('[data-result-card-text]').inputValue()).toBe(resultText);

  await page.keyboard.press('Escape');
  await page.locator('#close-session-detail-btn').click();
  await finishTracing(page, 'EDGE_TRACING_DRILL');
  await page.goto('/stats');
  await expect(page.locator('[data-tracing-result]').first()).toBeVisible();
  await page.locator('[data-tracing-result]').first().click();
  const tracingHistory = await openResultCard(page);
  await expect(tracingHistory.locator('[data-result-card-text]')).toHaveValue(/Correct|Needs another try|Edge Tracing/i);
});

test('route, retry and account changes clear stale previews', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubCardShareApis(page, { files: 'ok' });
  await installFakeAccounts(page, [learnerA, learnerB], {
    'card-a': {
      notation: [{
        id: 'a-card',
        session_date: '2026-12-20T12:00:00.000Z',
        drill_type: 'EDGE_NOTATION_DRILL',
        attempts: [],
        total_pieces: 5,
        correct_count: 4,
        accuracy: 80,
        average_time: 0,
        notes: SECRET
      }]
    },
    'card-b': {
      sessions: [{
        id: 'b-card',
        session_date: '2026-12-20T12:00:00.000Z',
        drill_type: 'LETTER_EXECUTION',
        pair_count: 4,
        pairs: [],
        timings: [1, 1, 1],
        average_time: 1,
        recall_accuracy: 75,
        client_session_id: 'b-card'
      }]
    }
  });
  await page.goto('/stats');
  await signIn(page, learnerA);
  await expect(page.locator('#stats-sessions-tbody')).toContainText('Edge Notation');
  await page.locator('#stats-sessions-tbody tr').first().click();
  await openResultCard(page);
  await page.evaluate(() => {
    document.querySelector<HTMLAnchorElement>('#main-navigation a[data-route="/tutorials"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await expect(page.getByRole('dialog', { name: /^share$/i })).toHaveCount(0);

  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody')).toContainText('Edge Notation');
  await page.locator('#stats-sessions-tbody tr').first().click();
  await openResultCard(page);
  await signOut(page);
  await expect(page.getByRole('dialog', { name: /^share$/i })).toHaveCount(0);
  await signIn(page, learnerB);
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody')).toContainText('Letter Execution');
  await page.locator('#stats-sessions-tbody tr').first().click();
  const switched = await openResultCard(page);
  await expect(switched).toContainText(/Letter Execution/);
  expect(await switched.innerText()).not.toContain(SECRET);
  expect(await switched.locator('[data-result-card-text]').inputValue()).not.toContain('Edge Notation');
});

test('discarded practice and smart-cube setup never offer a result card', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await page.locator('#pair-count').fill('2');
  await page.locator('#start-btn').click();
  await page.locator('#next-btn').click();
  await page.locator('#next-btn').click();
  await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#discard-btn').click();
  await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);

  await page.goto('/drill?drill=LETTER_EXECUTION&count=4');
  await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#smart-cube-count')).toHaveValue('4');
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
  await page.goto('/drill?drill=BLIND_SEQUENCE&count=4');
  await expect(page.locator('#smart-cube-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#smart-cube-count')).toHaveValue('4');
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
});

test('360px layout and keyboard open keep the preview and selectable copy', async ({ page, baseURL }) => {
  await stubLocalPublicApi(page, baseURL);
  await stubCardShareApis(page, { files: 'unavailable' });
  await page.setViewportSize({ width: 360, height: 740 });
  await finishFlashPairs(page);
  const trigger = page.getByRole('button', { name: 'Share', exact: true }).first();
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: /^share$/i });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(360);
  await expect(dialog.locator('[data-result-card-text]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});
