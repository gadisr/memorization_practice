import { expect, test } from '@playwright/test';
import { installFakeAccounts, signIn, type FakeUser } from './fake-account';

const learner: FakeUser = { uid: 'learner-a', email: 'a@example.com', displayName: 'Learner A', photoURL: null };

test.use({ timezoneId: 'America/New_York' });

test('a guest can practice without creating an account or receiving email', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#home-start-cta-label')).toBeVisible();
  await expect(page.locator('#mail-preference-offer')).toHaveCount(0);
  await page.goto('/drill');
  await expect(page.locator('#drill-catalog')).toBeVisible();
  await page.locator('[data-drill-group="Letter recognition"] summary').click();
  await page.locator('[data-drill-choice="EDGE_NOTATION_DRILL"]').click();
  await expect(page.locator('#start-btn')).toBeVisible();
  await page.goto('/settings');
  await expect(page.locator('#settings-signed-out')).toBeVisible();
  await expect(page.locator('#settings-mail-preferences')).toBeHidden();
});

test('registration offers unchecked mail preferences', async ({ page }) => {
  await page.goto('/');
  await page.locator('#login-button-nav').click();
  await page.locator('#login-to-register-link').click();
  await expect(page.locator('#register-mail-welcome')).toBeVisible();
  await expect(page.locator('#register-mail-welcome')).not.toBeChecked();
  await expect(page.locator('#register-mail-reminder')).not.toBeChecked();
  await expect(page.locator('#register-mail-recap')).not.toBeChecked();
  await expect(page.locator('#register-form')).toContainText(/optional/i);
  await expect(page.locator('#register-form')).not.toContainText(/occasional practice tips/);
});

test('first sign-in keeps optional email off the homepage and unchecked in Settings', async ({ page }) => {
  await installFakeAccounts(page, [learner]);
  await page.goto('/');
  await signIn(page, learner);
  await expect(page.locator('#home-dashboard-screen')).toBeVisible();
  await expect(page.locator('#home-dashboard-screen').getByText('Optional practice email', { exact: true })).toHaveCount(0);
  await page.goto('/settings');
  await expect(page.locator('#settings-mail-preferences')).toBeVisible();
  await expect(page.locator('#mail-pref-welcome')).not.toBeChecked();
  await expect(page.locator('#mail-pref-reminder')).not.toBeChecked();
  await expect(page.locator('#mail-pref-recap')).not.toBeChecked();
});

test('account settings show scoped preferences and can unsubscribe', async ({ page }) => {
  const { backend } = await installFakeAccounts(page, [learner]);
  await page.goto('/settings');
  await signIn(page, learner);
  const prefs = page.locator('#settings-mail-preferences');
  await expect(prefs).toBeVisible();
  await expect(page.locator('#mail-pref-welcome')).not.toBeChecked();
  await expect(page.locator('#mail-pref-reminder')).not.toBeChecked();
  await expect(page.locator('#mail-pref-recap')).not.toBeChecked();
  await page.locator('#mail-pref-welcome').check();
  await page.locator('#mail-pref-save').click();
  await expect.poll(() => backend.records.get('learner-a')?.mail?.welcome).toBe(true);
  await page.locator('#mail-pref-unsubscribe').click();
  await expect.poll(() => backend.records.get('learner-a')?.mail?.unsubscribed).toBe(true);
  await expect(page.locator('#settings-mail-status')).toContainText(/unsubscribed/i);
});

test('the existing unsubscribe page still asks for a token', async ({ page }) => {
  await page.goto('/unsubscribe.html');
  await expect(page.locator('#unsub-status')).toContainText(/Missing unsubscribe token|unsubscribed|not valid|server/i);
});
