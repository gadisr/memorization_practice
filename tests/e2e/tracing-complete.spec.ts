import { expect, test, type Page } from '@playwright/test';

async function namedEvents(page: Page, name: string): Promise<unknown[][]> {
  const events = await page.evaluate(() => (window.dataLayer || []).map(item => Array.from(item as unknown[])));
  return events.filter(item => item[0] === 'event' && item[1] === name);
}

async function startTracing(page: Page, drill: string): Promise<void> {
  await page.goto(`/drill?drill=${drill}`);
  await page.locator('#start-btn').click();
  await expect(page.locator('#tracing-sequence')).toBeVisible();
}

test('empty tracing submit and cancel do not complete', async ({ page }) => {
  await startTracing(page, 'EDGE_TRACING_DRILL');
  await page.locator('#submit-tracing').click();
  expect(await namedEvents(page, 'training_session_complete')).toHaveLength(0);
  await page.locator('#back-to-menu').click();
  await expect(page.locator('#setup-screen')).not.toHaveClass(/hidden/);
  expect(await namedEvents(page, 'training_session_complete')).toHaveLength(0);
});

test('graded edge tracing complete, then a second scramble complete', async ({ page }) => {
  await startTracing(page, 'EDGE_TRACING_DRILL');
  await page.locator('#tracing-sequence').fill('a b c');
  await page.locator('#submit-tracing').click();
  await expect.poll(async () => (await namedEvents(page, 'training_session_complete')).length).toBe(1);
  await page.locator('#new-scramble-results').click();
  await expect(page.locator('#tracing-sequence')).toHaveValue('');
  await page.locator('#tracing-sequence').fill('d e f');
  await page.locator('#submit-tracing').click();
  await expect.poll(async () => (await namedEvents(page, 'training_session_complete')).length).toBe(2);
});

test('graded corner tracing sends complete', async ({ page }) => {
  await startTracing(page, 'CORNER_TRACING_DRILL');
  await page.locator('#tracing-sequence').fill('A B C');
  await page.locator('#submit-tracing').click();
  await expect.poll(async () => (await namedEvents(page, 'training_session_complete')).length).toBe(1);
});
