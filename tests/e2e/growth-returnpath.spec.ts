import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const ANALYTICS_HOST = /https?:\/\/([^/]*\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//i;
const learnerA: FakeUser = { uid: 'return-a', email: 'return-a@example.com', displayName: 'Return A', photoURL: null };
const learnerB: FakeUser = { uid: 'return-b', email: 'return-b@example.com', displayName: 'Return B', photoURL: null };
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

async function gradeShortEdgeSet(page: Page, missLast = true): Promise<string> {
  const letters = await edgeLetters(page);
  await page.goto('/drill?drill=EDGE_NOTATION_DRILL&count=5');
  await page.locator('#start-btn').click();
  let missed = '';
  for (let piece = 1; piece <= 5; piece++) {
    await expect(page.locator('#notation-counter')).toHaveText(`Piece ${piece} of 5`);
    const colors = await page.locator('#color-squares-container .color-square').evaluateAll(nodes =>
      nodes.map(node => getComputedStyle(node).backgroundColor)
    );
    const letter = letters[colors.map(color => EDGE_COLORS[color]).join('|')];
    const wrong = letter === 'a' ? 'b' : 'a';
    if (missLast && piece === 5) missed = letter.toUpperCase();
    await page.locator('#notation-input').fill(missLast && piece === 5 ? wrong : letter);
    await page.locator('#notation-submit').click();
    await expect(page.locator('#notation-feedback')).toBeVisible();
    await page.waitForTimeout(1100);
  }
  await expect(page.locator('#notation-results-screen')).not.toHaveClass(/hidden/);
  return missed;
}

async function notationCount(page: Page): Promise<number> {
  return page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('bld_notation_session_')).length);
}

test('empty guest home stays course-first and sends no analytics', async ({ page }) => {
  const analytics = await intercept(page);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect(page.locator('#home-try-daily')).toBeVisible();
  await expect(page.locator('#weekly-practice')).toBeHidden();
  await expect(page.locator('#home-milestone')).toHaveCount(0);
  expect(analytics).toEqual([]);
});

test('same-day guest return keeps today’s plan, local progress and one compact result', async ({ page }) => {
  const analytics = await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  const missed = await gradeShortEdgeSet(page, true);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expect(page.locator('#notation-result-summary')).toContainText(/\/ 5 correct/);
  await expect(page.locator('#notation-result-summary')).toContainText(/Next review/i);
  await expect(page.locator('#notation-result-summary')).not.toContainText(/tomorrow/i);
  await expect(page.locator('#notation-review-outcome')).toHaveCount(1);
  await expect(page.locator('#notation-review-outcome')).not.toContainText(/Next review|of 5 correct/i);
  await expect(page.locator('#results-coach')).not.toContainText(/First set saved|Next review/i);
  await expect(page.locator('#undo-result-btn')).toBeVisible();
  await expect(page.locator('#notation-note-details')).not.toHaveAttribute('open', '');
  await expect(page.locator('#notation-native-share')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today’s practice');
  await expect(page.locator('#home-drill-title')).toContainText(/min/);
  await expect(page.locator('#home-drill-title')).not.toContainText(/missed/i);
  await expect(page.locator('#home-daily-action')).toHaveText(/Start daily drill|Start sticker review/);
  await expect(page.locator('#weekly-practice')).toContainText('First learning day');
  await expect(page.locator('#weekly-practice')).toContainText('Saved on this device.');
  await expect(page.locator('#weekly-practice')).not.toContainText(/sign in|register/i);
  await expect(page.locator('#home-course')).not.toHaveAttribute('open', '');
  await page.locator('#home-course summary').click();
  await expect(page.locator('#course-map')).toBeVisible();
  expect(missed.length).toBe(1);
  expect(analytics).toEqual([]);
});

test('the next practice day offers a truthful miss review from one action', async ({ page }) => {
  const analytics = await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page, true);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('#home-drill-title')).toContainText(/1 missed edge sticker/i);
  await expect(page.locator('#home-drill-title')).toContainText(/2 min/);
  await expect(page.locator('#home-drill-title')).not.toContainText(/eight/i);
  await expect(page.locator('#home-daily-action')).toHaveText('Start sticker review');
  await expect(page.locator('#home-daily-action')).toHaveAttribute('href', '/drill?review=edge');
  await expect(page.locator('#home-card a.bg-primary:visible, #home-card button.bg-primary:visible')).toHaveCount(1);
  await expect(page.locator('#home-card #daily-plan a')).toHaveText('View daily plan');
  await expect(page.locator('#weekly-practice')).toBeVisible();
  await page.locator('#home-daily-action').click();
  await expect(page.locator('#notation-screen')).not.toHaveClass(/hidden/);
  await expect(page.locator('#notation-counter')).toContainText(/Piece 1 of/);
  expect(analytics).toEqual([]);
});

test('midnight rollover and coaching off fall back without invented misses', async ({ page }) => {
  await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-11T03:50:00Z'));
  await gradeShortEdgeSet(page, true);
  await page.goto('/');
  await expect(page.locator('#home-drill-title')).not.toContainText(/missed/i);
  await page.clock.setFixedTime(new Date('2026-06-11T04:10:00Z'));
  await page.reload();
  await expect(page.locator('#home-drill-title')).toContainText(/1 missed edge sticker/i);
  await page.goto('/settings');
  await page.locator('#coaching-switch').click();
  await page.goto('/');
  await expect(page.locator('#daily-plan')).toHaveCount(0);
  await expect(page.locator('#home-daily-action')).toHaveAttribute('href', /EDGE_NOTATION_DRILL/);
  await expect(page.locator('#home-drill-title')).not.toContainText(/missed/i);
  await expect(page.locator('#weekly-practice')).toBeVisible();
});

test('undo of the only miss removes the next-day review', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page, true);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await expect(page.locator('#undo-result-btn')).toBeVisible();
  await page.locator('#undo-result-btn').click();
  await expect.poll(() => notationCount(page)).toBe(0);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
});

test('history collapses empty charts and unused skill rows after a letter set', async ({ page }) => {
  await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page, true);
  await page.goto('/stats');
  await expect(page.locator('#stats-body')).toBeVisible();
  await expect(page.locator('#flash-pairs-chart')).toBeHidden();
  await expect(page.locator('#notation-chart')).toBeVisible();
  await expect(page.locator('[data-skill-checks]')).toBeVisible();
  await expect(page.locator('[data-skill="letters"]')).toBeVisible();
  await expect(page.locator('[data-skill="parity"]')).toHaveCount(0);
});

test('signed-in progress stays isolated and reminder mail stays opt-in', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learnerA, learnerB]);
  await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/');
  await signIn(page, learnerA);
  await gradeShortEdgeSet(page, true);
  await expect.poll(() => backend.records.get('return-a')?.notation.length ?? 0).toBe(1);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await page.goto('/');
  await expect(page.locator('#home-drill-title')).toContainText(/missed edge sticker/i);
  await signOut(page);
  await signIn(page, learnerB);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-drill-title')).not.toContainText(/missed/i);
  expect(backend.records.get('return-b')?.notation ?? []).toHaveLength(0);
  await page.goto('/settings');
  await expect(page.locator('#mail-pref-reminder')).not.toBeChecked();
});

test('offline next-day review stays on this device and share keeps notes private', async ({ page, context }) => {
  await intercept(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as unknown as { __copied?: string }).__copied = text; } }
    });
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page, true);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.locator('#notation-note-details summary').click();
  const note = page.locator('#notation-drill-feedback textarea, #notation-drill-feedback input[type="text"]').first();
  if (await note.count()) {
    await note.fill('Private sentinel note');
    const save = page.locator('#notation-drill-feedback button').filter({ hasText: /Save/i }).first();
    if (await save.count()) await save.click();
  }
  await page.locator('#notation-native-share button').first().click();
  await expect(page.locator('#native-share-dialog')).toBeVisible();
  await expect(page.locator('#native-share-dialog')).toContainText(/Share my result|Invite someone to practice/);
  await expect(page.locator('#native-share-dialog')).not.toContainText('Private sentinel note');
  await page.locator('#native-share-close').click();
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await context.setOffline(true);
  await page.goto('/');
  await expect(page.locator('#home-drill-title')).toContainText(/1 missed edge sticker/i);
  await expect(page.locator('#weekly-practice')).toContainText('Saved on this device.');
  expect(await notationCount(page)).toBe(1);
  await context.setOffline(false);
});

test('a second learning day shows the weekly target without a second dominant action', async ({ page }) => {
  await intercept(page);
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page, true);
  await page.clock.setFixedTime(new Date('2026-06-11T16:00:00Z'));
  await gradeShortEdgeSet(page, false);
  await page.goto('/');
  await expect(page.locator('#weekly-practice')).toHaveAttribute('data-weekly-visibility', 'calendar');
  await expect(page.locator('#weekly-target')).toBeVisible();
  await expect(page.locator('#home-card a.bg-primary:visible')).toHaveCount(1);
  await expect(page.locator('#home-milestone')).toBeVisible();
});
