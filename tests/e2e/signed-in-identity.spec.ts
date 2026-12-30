import { test, expect } from '@playwright/test';
import { createFakeAccountBackend, installFakeAccounts, signIn, signOut, type FakeNotationSession, type FakeUser } from './fake-account';

const learnerA: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A' };
const learnerB: FakeUser = { uid: 'learner-b', email: 'b@example.com', displayName: 'Learner B' };

function notation(id: string, drill: string): FakeNotationSession {
  return {
    id,
    session_date: '2026-12-20T12:00:00.000Z',
    drill_type: drill,
    attempts: [],
    total_pieces: 5,
    correct_count: 4,
    accuracy: 80,
    average_time: 1.2
  };
}

test.describe('Signed-in identity and course progress', () => {
  test('switching accounts on History replaces the previous learner without another click', async ({ page }) => {
    await installFakeAccounts(page, [learnerA, learnerB], {
      'learner-a': { notation: [notation('a-session', 'EDGE_NOTATION_DRILL')] },
      'learner-b': { notation: [notation('b-session', 'CORNER_NOTATION_DRILL')] }
    });

    await page.goto('/stats');
    await signIn(page, learnerA);
    await expect(page.locator('#stats-sessions-tbody')).toContainText('Edge Notation');

    await signOut(page);
    await expect(page.locator('#stats-sessions-tbody')).not.toContainText('Edge Notation');

    await signIn(page, learnerB);
    await expect(page.locator('#stats-sessions-tbody')).toContainText('Corner Notation');
    await expect(page.locator('#stats-sessions-tbody')).not.toContainText('Edge Notation');
  });

  test('a delayed history response from the previous learner is ignored', async ({ page }) => {
    const fake = await installFakeAccounts(page, [learnerA, learnerB], {
      'learner-a': { notation: [notation('a-session', 'EDGE_NOTATION_DRILL')] },
      'learner-b': { notation: [] }
    });
    fake.delayNotation('learner-a', 1500);

    await page.goto('/stats');
    await signIn(page, learnerA);
    await signIn(page, learnerB);
    await expect(page.locator('#stats-empty-state')).toBeVisible();
    await page.waitForTimeout(1800);
    await expect(page.locator('#stats-sessions-tbody')).not.toContainText('Edge Notation');
    await expect(page.locator('#stats-empty-state')).toBeVisible();
  });

  test('browser Back after an account switch does not restore the previous rows', async ({ page }) => {
    await installFakeAccounts(page, [learnerA, learnerB], {
      'learner-a': { notation: [notation('a-session', 'EDGE_NOTATION_DRILL')] },
      'learner-b': { notation: [] }
    });

    await page.goto('/');
    await signIn(page, learnerA);
    await page.goto('/stats');
    await expect(page.locator('#stats-sessions-tbody')).toContainText('Edge Notation');
    await page.goto('/');
    await signIn(page, learnerB);
    await page.goBack();
    await expect(page.locator('#stats-sessions-tbody')).not.toContainText('Edge Notation');
  });

  test('guest sign-in on empty History loads the account rows', async ({ page }) => {
    await installFakeAccounts(page, [learnerA], {
      'learner-a': { notation: [notation('a-session', 'EDGE_NOTATION_DRILL')] }
    });

    await page.goto('/stats');
    await expect(page.locator('#stats-empty-state')).toBeVisible();
    await signIn(page, learnerA);
    await expect(page.locator('#stats-sessions-tbody')).toContainText('Edge Notation');
  });

  test('lesson position follows the signed-in learner onto a second browser', async ({ browser }) => {
    const first = await browser.newContext();
    const second = await browser.newContext();
    const backend = createFakeAccountBackend([learnerA, learnerB]);
    await installFakeAccounts(first, [learnerA, learnerB], {}, backend);
    await installFakeAccounts(second, [learnerA, learnerB], {}, backend);

    const pageA = await first.newPage();
    await pageA.goto('/');
    await signIn(pageA, learnerA);
    const savedVisit = pageA.waitForResponse(response => {
      if (!response.url().includes('/users/me/course-progress') || response.request().method() !== 'PUT') return false;
      const body = response.request().postDataJSON() as { last_visited_lesson?: number | null };
      return body.last_visited_lesson === 3;
    });
    await pageA.goto('/guides/tracing-edges.html');
    await expect(pageA.locator('.lesson-top span')).toContainText('Lesson 3 of 10');
    await savedVisit;
    expect(backend.records.get('learner-a')?.progress.last_visited_lesson).toBe(3);

    const pageFresh = await second.newPage();
    await pageFresh.goto('/');
    await signIn(pageFresh, learnerA);
    await expect(pageFresh.locator('#home-start-cta-label')).toHaveText('Continue: 3. Tracing edges');
    await expect(pageFresh.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');

    const pageB = await first.newPage();
    await pageB.goto('/');
    await signOut(pageB);
    await signIn(pageB, learnerB);
    await expect(pageB.locator('#home-start-cta-label')).toHaveText('Start the course');
    await expect(pageB.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'new');

    await first.close();
    await second.close();
  });

  test('a signed-in learner with sessions and no lesson can find the matching lesson', async ({ page }) => {
    await installFakeAccounts(page, [learnerA], {
      'learner-a': { notation: [notation('a-session', 'EDGE_NOTATION_DRILL')] }
    });

    await page.goto('/');
    await signIn(page, learnerA);
    await expect(page.locator('#home-start-cta-label')).toHaveText('Find my lesson');
    await expect(page.locator('#home-explore-drills')).toHaveText('Explore drills');
    await expect(page.locator('#home-dashboard-screen')).toHaveAttribute('data-mode', 'returning');
    await page.locator('#home-course summary').click();
    await page.locator('#home-start-cta').click();
    await expect(page).toHaveURL(/\/tutorials/);
    await expect(page.locator('#tutorials-screen')).not.toHaveClass(/hidden/);
    await expect(page.locator('#tutorials-guides-grid a[href="/lettering-system.html"]')).toContainText('Next');
    expect(await page.evaluate(() => sessionStorage.getItem('bld_suggested_lesson'))).toBe('2');
  });

  test('guest course progress stays separate unless imported', async ({ page }) => {
    await installFakeAccounts(page, [learnerB]);
    await page.addInitScript(() => {
      localStorage.setItem('bld_course_progress_v3', JSON.stringify({
        started: true,
        completedLessons: [1],
        lastVisitedLesson: 2,
        lastVisitedAt: '2026-12-20T00:00:00.000Z'
      }));
    });

    await page.goto('/');
    await signIn(page, learnerB);
    await expect(page.locator('#guest-progress-offer')).toBeVisible();
    await page.locator('#keep-guest-progress').click();
    await expect(page.locator('#home-start-cta-label')).toHaveText('Start the course');
    const guestLesson = await page.evaluate(() => JSON.parse(localStorage.getItem('bld_course_progress_v3') || '{}').lastVisitedLesson);
    expect(guestLesson).toBe(2);
  });

  test('importing guest course progress moves it onto the signed-in account', async ({ page }) => {
    const fake = await installFakeAccounts(page, [learnerB]);
    await page.addInitScript(() => {
      localStorage.setItem('bld_course_progress_v3', JSON.stringify({
        started: true,
        completedLessons: [1],
        lastVisitedLesson: 2,
        lastVisitedAt: '2026-12-20T00:00:00.000Z'
      }));
    });

    await page.goto('/');
    await signIn(page, learnerB);
    await page.locator('#import-guest-progress').click();
    await expect(page.locator('#home-start-cta-label')).toHaveText('Continue: 2. Letters');
    expect(fake.backend.records.get('learner-b')?.progress.last_visited_lesson).toBe(2);
    expect(fake.backend.records.get('learner-b')?.progress.completed_lessons).toEqual([1]);
  });
});
