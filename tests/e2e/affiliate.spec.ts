import { expect, test, type Page } from '@playwright/test';

async function dataLayer(page: Page): Promise<unknown[][]> {
  return page.evaluate(() => (window.dataLayer || []).map(item => Array.from(item as unknown[])));
}

test('affiliate click injects sub-id and sends affiliate_click', async ({ page }) => {
  await page.addInitScript(() => {
    const record = {
      status: 'pending',
      utms: { utm_source: 'reddit', utm_campaign: 'launch-2027-01' },
      first_referrer: null,
      first_landing_path: '/guides/gear.html',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86400000).toISOString()
    };
    localStorage.setItem('bld_guest_attribution', JSON.stringify(record));
  });

  await page.goto('/guides/gear.html');
  await page.waitForFunction(() => typeof window.__bldSetPartnerActive === 'function');
  await page.evaluate(() => {
    window.__bldSetPartnerActive?.('cubezz', true);
    window.__bldRenderAffiliateSlots?.();
  });

  const link = page.locator('a[data-affiliate-partner="cubezz"]').first();
  await expect(link).toBeVisible();
  await expect(page.locator('[data-affiliate-disclosure]').first()).toBeVisible();
  await expect(link).toHaveAttribute('rel', /sponsored/);
  await expect(link).toHaveAttribute('target', '_blank');

  await link.evaluate(el => el.addEventListener('click', event => event.preventDefault()));
  await link.click();

  const href = await link.getAttribute('href');
  expect(href).toContain('afftrack=');
  expect(href).toMatch(/gear-guide_gear_launch-2027-01/);

  const events = await dataLayer(page);
  const clicks = events.filter(item => item[0] === 'event' && item[1] === 'affiliate_click');
  expect(clicks).toHaveLength(1);
  const params = clicks[0][2] as Record<string, string>;
  expect(params.partner).toBe('cubezz');
  expect(params.partner_program).toBe('shareasale');
  expect(params.placement).toBe('gear-guide');
  expect(params.page_path).toBe('/guides/gear.html');
  expect(params.affiliate_sub_id).toBe('gear-guide_gear_launch-2027-01');
  expect(params.first_utm_source).toBe('reddit');
  expect(params.first_utm_campaign).toBe('launch-2027-01');
  expect(params.product_id).toBeTruthy();
  expect(params.product_name).toBeTruthy();
});

test('non-affiliate outbound links do not send affiliate_click', async ({ page }) => {
  await page.goto('/guides/gear.html');
  const outbound = page.locator('#non-affiliate-outbound');
  await outbound.evaluate(el => el.addEventListener('click', event => event.preventDefault()));
  await outbound.click();
  const events = await dataLayer(page);
  const clicks = events.filter(item => item[0] === 'event' && item[1] === 'affiliate_click');
  expect(clicks).toHaveLength(0);
});

test('inactive partners do not render affiliate URLs', async ({ page }) => {
  await page.goto('/guides/gear.html');
  await expect(page.locator('a[data-affiliate-partner]')).toHaveCount(0);
  await expect(page.locator('[data-affiliate-disclosure]').first()).toBeHidden();
});
