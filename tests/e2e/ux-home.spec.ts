import { expect, test, type Page } from '@playwright/test';
import { installFakeAccounts, signIn, signOut, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B', photoURL: null };

test.use({ timezoneId: 'America/New_York' });

async function gradeShortEdgeSet(page: Page): Promise<void> {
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

async function cardBox(page: Page) {
  return page.locator('#home-card').evaluate(node => {
    const rect = node.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
}

test('a cold visit keeps the compact course card without marketing', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-card')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Learn to solve a Rubik’s Cube blindfolded');
  await expect(page.locator('#home-card')).toContainText(/free course/i);
  await expect(page.locator('#home-card')).toContainText(/no account/i);
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await expect(page.locator('#home-try-daily')).toHaveAttribute('href', '/drill?activity=daily-drill');
  await expect(page.locator('#home-explore-drills')).toHaveText('Explore drills');
  await expect(page.locator('#home-course')).toBeVisible();
  await expect(page.locator('#course-map')).toBeHidden();
  await expect(page.locator('#course-map-list a')).toHaveCount(10);
  await expect(page.locator('#home-marketing')).toHaveCount(0);
  await expect(page.locator('#home-lead-capture')).toHaveCount(0);
  await expect(page.locator('#home-dashboard-screen #coaching-switch')).toHaveCount(0);
  await expect(page.locator('#coaching-switch')).toBeHidden();
  await expect(page.locator('#personal-challenge')).toHaveCount(0);
  await expect(page.locator('#weekly-practice')).toBeHidden();
  const unsplash = await page.locator('#home-dashboard-screen').evaluate(node =>
    getComputedStyle(node).backgroundImage + node.innerHTML
  );
  expect(unsplash).not.toMatch(/unsplash/);
  const start = await page.locator('#home-start-cta').boundingBox();
  expect(start?.height ?? 0).toBeGreaterThanOrEqual(44);
});

test('delayed hydration reserves a neutral card and never flashes the photograph', async ({ page }) => {
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  await page.route('**/dist/app.js', async route => {
    await gate;
    await route.continue();
  });
  try {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('#home-card')).toBeAttached();
    await expect(page.locator('#home-dashboard-screen')).not.toHaveAttribute('data-mode', 'returning');
    await expect(page.locator('#home-dashboard-screen')).not.toHaveAttribute('data-mode', 'new');
    const photo = await page.content();
    expect(photo).not.toContain('images.unsplash.com');
    await expect(page.locator('#home-introduction')).toBeHidden();
    await expect(page.locator('#home-practice')).toBeHidden();
  } finally {
    resume();
  }
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
});

test('opening Daily drill alone does not switch the homepage', async ({ page }) => {
  await page.goto('/');
  await page.locator('#home-try-daily').click();
  await expect(page).toHaveURL(/drill\?activity=daily-drill$/);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
});

test('a returning learner sees today’s practice, weekly progress and a collapsed course map', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today’s practice');
  await expect(page.locator('#home-drill-title')).toContainText(/min/);
  await expect(page.locator('#home-daily-action')).toBeVisible();
  await expect(page.locator('#home-daily-action')).toHaveAttribute('href', /drill\?(drill|review)=/);
  await expect(page.locator('#home-card #daily-plan a')).toHaveText('View daily plan');
  await expect(page.locator('#home-card a[href="/drill?activity=daily-plan"]')).toHaveCount(1);
  await expect(page.locator('#weekly-practice')).toBeVisible();
  await expect(page.locator('#weekly-practice')).toContainText('First learning day');
  await expect(page.locator('#home-course')).not.toHaveAttribute('open', '');
  await page.locator('#home-course summary').click();
  await expect(page.locator('#course-map #home-start-cta')).toBeVisible();
  await expect(page.locator('#home-explore-drills')).toBeVisible();
  const freshWidth =  (await cardBox(page)).width;
  expect(freshWidth).toBeGreaterThan(200);
});

test('fresh and returning visitors share the same compact card width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  const fresh = await cardBox(page);
  await page.goto('/intro.html');
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  const returning = await cardBox(page);
  expect(Math.abs(fresh.width - returning.width)).toBeLessThanOrEqual(2);
});

test('refresh keeps the returning card and recovered recommendation', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await gradeShortEdgeSet(page);
  await expect(page.locator('#result-save-status')).toContainText(/Saved on this device|Saved|Pending sync/);
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('#home-drill-title')).toContainText(/min/);
  const title = await page.locator('#home-drill-title').textContent();
  await page.reload();
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await expect(page.locator('#home-drill-title')).toHaveText(title ?? '');
  await expect(page.locator('#home-daily-action')).toBeVisible();
});

test('guest progress stays local until sign-in, then a signed-out return restores the guest card', async ({ page }) => {
  await installFakeAccounts(page, [learnerA, learnerB]);
  await page.goto('/intro.html');
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await signIn(page, learnerB);
  await expect(page.locator('#guest-progress-offer')).toBeVisible();
  await page.locator('#keep-guest-progress').click();
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');
  await expect(page.locator('#home-start-cta')).toHaveText('Start the course');
  await signOut(page);
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
});

test('a signed-in course sync paints the returning card after a delayed account load', async ({ page }) => {
  await installFakeAccounts(page, [learnerA], {
    'learner-a': {
      progress: {
        course_version: 3,
        started: true,
        completed_lessons: [1],
        last_visited_lesson: 2,
        last_visited_at: '2026-12-20T00:00:00.000Z'
      }
    }
  });
  await page.goto('/');
  await signIn(page, learnerA);
  await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
  await page.locator('#home-course summary').click();
  await expect(page.locator('#home-start-cta-label')).toContainText('Continue: 2. Letters');
});

test('the homepage stays usable when statistics fail or storage is blocked', async ({ page }) => {
  await page.route('**/api/v1/stats/population', route => route.fulfill({ status: 503, json: { detail: 'unavailable' } }));
  await page.addInitScript(() => {
    const blocked = () => { throw new Error('blocked'); };
    Storage.prototype.getItem = blocked;
    Storage.prototype.setItem = blocked;
    Storage.prototype.removeItem = blocked;
  });
  await page.goto('/');
  await expect(page.locator('#home-card')).toBeVisible();
  await expect(page.locator('#home-start-cta')).toBeVisible();
  await expect(page.locator('#course-map-list a').first()).toHaveAttribute('href', '/intro.html');
});

test('a no-JS visit still exposes the course links', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Learn to solve a Rubik’s Cube blindfolded' })).toBeVisible();
  await page.locator('#home-course summary').press('Enter');
  await expect(page.locator('#course-map-list a[href="/intro.html"]')).toBeVisible();
  await expect(page.locator('a[href="/intro.html"]').first()).toBeVisible();
  await context.close();
});

test('Tutorials keeps the opt-in lead form and Settings keeps the coaching preference', async ({ page }) => {
  await page.goto('/tutorials');
  const form = page.locator('[data-lead-form]');
  await expect(form).toBeVisible();
  await expect(page.locator('input[name="consent"]')).not.toBeChecked();
  await expect(form).toHaveAttribute('data-placement', 'tutorials');
  await page.goto('/settings');
  await expect(page.locator('#coaching-switch')).toBeVisible();
  await page.locator('#coaching-switch').click();
  await page.goto('/');
  await expect(page.locator('#home-dashboard-screen #coaching-switch')).toHaveCount(0);
  await expect(page.locator('#coaching-switch')).toBeHidden();
  await page.goto('/settings');
  await expect(page.locator('#coaching-switch')).toContainText(/turn on today’s plan/i);
});

test('challenge management lives on History with a discoverable home or settings link', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-10T16:00:00Z'));
  await page.goto('/?challenge=offer');
  await expect(page.locator('#personal-challenge')).toHaveCount(0);
  const link = page.locator('#home-challenge-link');
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/stats/);
  await expect(page.locator('#personal-challenge-stats')).toBeVisible();
  await expect(page.locator('#personal-challenge-stats')).toHaveAttribute('data-status', 'offered');
});
