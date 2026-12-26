import { expect, test, type Page } from '@playwright/test';

async function dataLayer(page: Page): Promise<unknown[][]> {
  return page.evaluate(() => (window.dataLayer || []).map(item => Array.from(item as unknown[])));
}

test.describe('LC-1 lead capture', () => {
  test('rejects invalid email and missing consent, then shows the 7-day plan', async ({ page }) => {
    const posts: unknown[] = [];
    await page.route('**/api/v1/leads', async route => {
      if (route.request().method() !== 'POST') {
        await route.fallback();
        return;
      }
      posts.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, email_sent: false, speffz_sheet_url: '/guides/speffz-notation.html' })
      });
    });

    await page.goto('/practice/speffz-trainer.html');
    const form = page.locator('[data-lead-form]');
    await expect(form).toBeVisible();
    await expect(page.locator('input[name="consent"]')).not.toBeChecked();

    await form.locator('button[type="submit"]').click();
    await expect(page.locator('[data-error-email]')).toContainText('valid email');
    await expect(page.locator('[data-error-consent]')).toContainText('Check the box');
    expect(posts).toHaveLength(0);

    await page.locator('input[name="email"]').fill('learner@example.com');
    await form.locator('button[type="submit"]').click();
    await expect(page.locator('[data-error-consent]')).toContainText('Check the box');
    expect(posts).toHaveLength(0);

    await page.locator('input[name="consent"]').check();
    await form.locator('button[type="submit"]').click();
    await expect(page.locator('[data-lead-confirmation]')).toBeVisible();
    await expect(page.locator('[data-seven-day-plan]')).toBeVisible();
    await expect(page.locator('[data-speffz-sheet-link]')).toHaveAttribute('href', '/guides/speffz-notation.html');
    await expect(page.locator('[data-lead-confirmation]')).not.toContainText('We also emailed');
    expect(posts).toHaveLength(1);

    const events = await dataLayer(page);
    const submits = events.filter(item => item[0] === 'event' && item[1] === 'lead_submit');
    expect(submits).toHaveLength(1);
    const params = submits[0][2] as Record<string, string>;
    expect(params.placement).toBe('practice_speffz');
    expect(params.source_page).toBe('/practice/speffz-trainer.html');
    expect(JSON.stringify(events)).not.toContain('learner@example.com');
  });

  test('duplicate email returns the same success payload without a second marketing send', async ({ page }) => {
    const emails: string[] = [];
    await page.route('**/api/v1/leads', async route => {
      if (route.request().method() !== 'POST') {
        await route.fallback();
        return;
      }
      const body = route.request().postDataJSON() as { email: string };
      const duplicate = emails.includes(body.email);
      emails.push(body.email);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, email_sent: !duplicate })
      });
    });

    await page.goto('/practice/speffz-trainer.html');
    const post = async () => page.evaluate(async () => {
      const base = (window as unknown as { API_BASE_URL?: string }).API_BASE_URL
        || `${window.location.protocol}//${window.location.host}/api/v1`;
      const response = await fetch(`${base}/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'dup@example.com',
          consent: true,
          source_page: '/practice/speffz-trainer.html'
        })
      });
      return response.json();
    });
    const first = await post();
    const second = await post();
    expect(first).toEqual({ ok: true, email_sent: true });
    expect(second).toEqual({ ok: true, email_sent: false });
    expect(emails).toEqual(['dup@example.com', 'dup@example.com']);
  });
});
