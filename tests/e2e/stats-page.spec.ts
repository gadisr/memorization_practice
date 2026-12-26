import { test, expect } from '@playwright/test';

const notationSession = {
  id: 'seeded-notation',
  date: new Date().toISOString(),
  drillType: 'EDGE_NOTATION_DRILL',
  attempts: [],
  totalPieces: 24,
  correctCount: 0,
  accuracy: 0,
  averageTime: 0.54
};

test.describe('Stats page', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((session) => {
      if (window.sessionStorage.getItem('pw-storage-ready')) return;
      window.localStorage.clear();
      window.sessionStorage.clear();
      window.localStorage.setItem(`bld_notation_session_${session.id}`, JSON.stringify(session));
      window.sessionStorage.setItem('pw-storage-ready', '1');
    }, notationSession);
  });

  test('notation-only history shows separate card groups and aligned activity columns', async ({ page }) => {
    await page.goto('/stats');
    await expect(page.locator('#stats-body')).not.toHaveClass(/hidden/);

    await expect(page.getByRole('heading', { name: 'Solve and pair drills' })).toBeVisible();
    await expect(page.locator('#solve-avg-time')).toHaveText('N/A');
    await expect(page.locator('#solve-accuracy')).toHaveText('N/A');
    await expect(page.locator('#solve-best-time')).toHaveText('N/A');
    await expect(page.locator('#solve-sessions')).toHaveText('0');

    await expect(page.getByRole('heading', { name: 'Notation drills' })).toBeVisible();
    await expect(page.locator('#notation-avg-time')).toHaveText('0.54s');
    await expect(page.locator('#notation-accuracy')).toHaveText('0.0%');
    await expect(page.locator('#notation-best-time')).toHaveText('0.54s');
    await expect(page.locator('#notation-sessions')).toHaveText('1');

    const headerCount = await page.locator('#stats-sessions-table thead th').count();
    const cellCount = await page.locator('#stats-sessions-tbody tr').first().locator('td').count();
    expect(headerCount).toBe(7);
    expect(cellCount).toBe(headerCount);

    const headers = await page.locator('#stats-sessions-table thead th').allTextContents();
    expect(headers).toEqual(['Date', 'Drill', 'Items', 'Avg time', 'Total time', 'Accuracy', 'Quality']);
    const cells = await page.locator('#stats-sessions-tbody tr').first().locator('td').allTextContents();
    expect(cells[1]).toBe('Edge Notation');
    expect(cells[2]).toBe('24');
    expect(cells[3]).toBe('0.54s');
    expect(cells[5]).toBe('0%');
  });
});
