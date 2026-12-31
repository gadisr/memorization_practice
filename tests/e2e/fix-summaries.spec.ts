import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;
const learnerA: FakeUser = { uid: 'summary-a', email: 'summary-a@example.com', displayName: 'Summary A', photoURL: null };
const learnerB: FakeUser = { uid: 'summary-b', email: 'summary-b@example.com', displayName: 'Summary B', photoURL: null };
const EDGE_COLORS: Record<string, string> = {
  'rgb(255, 255, 255)': 'white',
  'rgb(255, 215, 0)': 'yellow',
  'rgb(229, 57, 53)': 'red',
  'rgb(255, 111, 0)': 'orange',
  'rgb(67, 160, 71)': 'green',
  'rgb(30, 136, 229)': 'blue'
};

test.use({ timezoneId: 'America/New_York' });
test.describe.configure({ timeout: 90_000 });

async function intercept(page: Page): Promise<string[]> {
  const analytics: string[] = [];
  await page.route(ANALYTICS_HOST, async route => {
    analytics.push(route.request().url());
    await route.abort();
  });
  await page.route('**/measurement/events', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results: [] })
    });
  });
  return analytics;
}

async function edgeLetters(page: Page): Promise<Record<string, string>> {
  const response = await page.request.get('/public/data/edge-notation.json');
  const pieces = await response.json() as { colors: [string, string]; notation: string }[];
  return Object.fromEntries(pieces.map(piece => [piece.colors.join('|'), piece.notation]));
}

async function gradeShortEdgeSet(page: Page, missCount = 0): Promise<string[]> {
  const letters = await edgeLetters(page);
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
  await page.locator('#start-btn').click();
  const missed: string[] = [];
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    const colors = await page.locator('#color-squares-container .color-square').evaluateAll(nodes =>
      nodes.map(node => getComputedStyle(node).backgroundColor)
    );
    const letter = letters[colors.map(color => EDGE_COLORS[color]).join('|')];
    const shouldMiss = missCount > 0 && piece > 5 - missCount;
    if (shouldMiss) missed.push(letter.toUpperCase());
    await page.locator('#notation-input').fill(shouldMiss ? (letter === 'a' ? 'b' : 'a') : letter);
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
  return missed;
}

async function visibleText(page: Page, selector: string): Promise<string> {
  return page.locator(selector).evaluate(node => {
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return '';
    return (node as HTMLElement).innerText;
  });
}

async function countVisible(page: Page, root: string, pattern: RegExp): Promise<number> {
  const text = await visibleText(page, root);
  return text.match(pattern)?.length ?? 0;
}

async function expectOneResultSummary(page: Page, options: {
  correct: number;
  missed: string[];
  nextReview?: string | null;
}): Promise<void> {
  const results = page.locator('#notation-results-screen');
  await expect(page.locator('#notation-result-summary')).toBeVisible();
  await expect(page.locator('#notation-result-summary')).toContainText(`${options.correct} / 5 correct`);
  if (options.missed.length === 1) {
    await expect(page.locator('#notation-result-summary')).toContainText(`You missed ${options.missed[0]}`);
  } else if (options.missed.length > 1) {
    await expect(page.locator('#notation-result-summary')).toContainText(`You missed ${options.missed.join(', ')}`);
  } else {
    await expect(page.locator('#notation-result-summary')).not.toContainText(/You missed/i);
  }
  if (options.nextReview) {
    await expect(page.locator('#notation-result-summary')).toContainText(`Next review ${options.nextReview}`);
    expect(await countVisible(page, '#notation-results-screen', /Next review/gi)).toBe(1);
  } else {
    expect(await countVisible(page, '#notation-results-screen', /Next review/gi)).toBe(0);
  }
  expect(await countVisible(page, '#notation-results-screen', /tomorrow/gi)).toBe(0);
  await expect(results).not.toContainText(/First set saved/i);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync|Save failed/);
  await expect(page.locator('#result-continue-btn')).toBeVisible();
  const saveStatus = await page.locator('#result-save-status').innerText();
  if (!/Save failed/i.test(saveStatus)) {
    await expect(page.locator('#undo-result-btn')).toBeVisible();
  }
  await expect(page.locator('#notation-native-share')).toBeVisible();
  await expect(page.locator('#notation-note-details')).toBeVisible();
  await expect(page.locator('#result-review, details').filter({ hasText: 'Review answers' }).first()).toBeVisible();
  await expect(page.locator('#notation-short-milestone')).toBeVisible();
}

async function expectReturningHome(page: Page, guest: boolean): Promise<void> {
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today’s practice');
  await expect(page.locator('#home-drill-title')).toContainText(/min/);
  await expect(page.locator('#home-daily-action')).toBeVisible();
  await expect(page.locator('#home-card a.bg-primary:visible, #home-card button.bg-primary:visible')).toHaveCount(1);
  await expect(page.locator('#home-card #daily-plan a')).toHaveText('View daily plan');
  await expect(page.locator('#weekly-practice')).toBeVisible();
  await expect(page.locator('#home-milestone')).toHaveCount(0);
  if (guest) {
    await expect(page.locator('#weekly-practice')).toContainText('First learning day');
    expect(await countVisible(page, '#home-dashboard-screen', /First learning day/g)).toBe(1);
    await expect(page.locator('#weekly-practice')).toContainText('Saved on this device.');
    await expect(page.locator('#weekly-practice')).not.toContainText(/sign in|register/i);
  } else {
    await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'calendar');
    expect(await countVisible(page, '#home-dashboard-screen', /First learning day/g)).toBe(0);
  }
  await expect(page.locator('#home-course')).not.toHaveAttribute('open', '');
  await page.locator('#home-course summary').click();
  await expect(page.locator('#course-map')).toBeVisible();
}

test('guest result and first learning day stay unique at both viewports', async ({ page }) => {
  const analytics = await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.setViewportSize({ width: 360, height: 760 });
  const missed = await gradeShortEdgeSet(page, 1);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expectOneResultSummary(page, { correct: 4, missed, nextReview: '2026-06-11' });
  await page.goto('/');
  await expectReturningHome(page, true);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stats');
  await expect(page.locator('#stats-sessions-tbody tr')).toHaveCount(1);
  await page.goto('/');
  await expectReturningHome(page, true);
  expect(analytics).toEqual([]);
});

test('zero misses, many misses and a known next review stay in one summary', async ({ page }) => {
  await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await gradeShortEdgeSet(page, 0);
  await expectOneResultSummary(page, { correct: 5, missed: [], nextReview: '2026-06-11' });

  await gradeShortEdgeSet(page, 3);
  const missed = await page.locator('#notation-result-summary').innerText();
  expect(missed).toMatch(/You missed [A-Z], [A-Z], [A-Z]/);
  expect(await countVisible(page, '#notation-results-screen', /Next review/gi)).toBe(1);
  expect(await countVisible(page, '#notation-results-screen', /tomorrow/gi)).toBe(0);
});

test('signed-in pending sync keeps one summary and owner isolation', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB], {
    'summary-a': { notationWriteStatus: 503 }
  });
  await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/');
  await signIn(page, learnerA);
  const missed = await gradeShortEdgeSet(page, 1);
  await expect(page.locator('#result-save-status')).toContainText(/Save failed|Pending sync/);
  await expectOneResultSummary(page, { correct: 4, missed, nextReview: '2026-06-11' });
  backend.records.get('summary-a')!.notationWriteStatus = 200;
  if (await page.locator('#retry-save-notation-btn').isVisible()) {
    await page.locator('#retry-save-notation-btn').click();
  }
  await expect.poll(() => backend.records.get('summary-a')?.notation.length ?? 0).toBe(1);
  await page.goto('/');
  await expectReturningHome(page, false);
  await signOut(page);
  await signIn(page, learnerB);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#weekly-practice')).toBeVisible();
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(page.locator('#weekly-practice')).toContainText(/0 learning days this week/);
  await expect(page.locator('#weekly-practice [data-week-day="2026-06-10"]')).toHaveAttribute('data-learned', 'false');
  await expect(page.locator('#weekly-practice')).not.toContainText(/First learning day/);
  expect(await countVisible(page, '#home-dashboard-screen', /First learning day/g)).toBe(0);
  expect(backend.records.get('summary-b')?.notation ?? []).toHaveLength(0);
});

test('undo removes the only result and its first learning day', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page, 1);
  await page.locator('#undo-result-btn').click();
  await expect(page).toHaveURL(/\/stats/);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#weekly-practice')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Learn to solve a Rubik’s Cube blindfolded');
});

test('grade-only recall keeps one compact summary without a review date', async ({ page }) => {
  await intercept(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/drill?drill=FLASH_PAIRS&count=2');
  await page.locator('#start-btn').click();
  await page.locator('#next-btn').click();
  await page.locator('#next-btn').click();
  await expect(page.locator('#rating-screen')).not.toHaveClass(/hidden/);
  await page.locator('#empty-recall-btn').click();
  await page.locator('input[name="quality"][value="3"]').check();
  await page.locator('#empty-recall-btn').click();
  await expect(page.locator('#rating-result-summary')).toBeVisible();
  await expect(page.locator('#rating-result-summary')).toContainText(/\/ 2 correct/);
  expect(await countVisible(page, '#rating-screen', /Next review|First set saved|tomorrow/gi)).toBe(0);
  await expect(page.locator('#rating-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expect(page.locator('#rating-continue-btn')).toBeVisible();
  await expect(page.locator('#undo-save-btn')).toBeVisible();
});

test('second practice day keeps one weekly card and a real miss review', async ({ page }) => {
  await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.setViewportSize({ width: 360, height: 760 });
  await gradeShortEdgeSet(page, 1);
  await page.goto('/');
  await expect(page.locator('#weekly-practice')).toContainText('First learning day');
  expect(await countVisible(page, '#home-dashboard-screen', /First learning day/g)).toBe(1);

  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('#home-drill-title')).toContainText(/1 missed edge sticker/i);
  await expect(page.locator('#home-daily-action')).toHaveText('Start sticker review');
  await expect(page.locator('#home-card a.bg-primary:visible, #home-card button.bg-primary:visible')).toHaveCount(1);
  await expect(page.locator('#weekly-practice')).toBeVisible();
  await expect(page.locator('#weekly-practice')).toContainText('First learning day');
  expect(await countVisible(page, '#home-dashboard-screen', /First learning day/g)).toBe(1);
  await page.locator('#home-daily-action').click();
  await expect(page.locator('#notation-counter')).toContainText(/Piece 1 of/);
  await gradeShortEdgeSet(page, 0);
  await page.goto('/');
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(page.locator('#weekly-practice')).not.toContainText(/First learning day/);
  await expect(page.locator('#home-card a.bg-primary:visible, #home-card button.bg-primary:visible')).toHaveCount(1);
});

test('measurement opt-out still saves one local result summary', async ({ page }) => {
  const analytics = await intercept(page);
  await page.addInitScript(() => {
    localStorage.setItem('bld_measurement_opt_out', '1');
  });
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  const missed = await gradeShortEdgeSet(page, 1);
  await expectOneResultSummary(page, { correct: 4, missed, nextReview: '2026-06-11' });
  await page.goto('/');
  await expectReturningHome(page, true);
  expect(analytics).toEqual([]);
});
