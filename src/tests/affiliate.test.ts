import assert from 'node:assert/strict';
import {
  affiliateClickParams,
  buildAffiliateSubId,
  injectSubId,
  pageSlug
} from '../services/affiliate.js';
import { AFFILIATES } from '../config/affiliates.js';

assert.equal(pageSlug('/guides/first-blind-solve.html'), 'first-blind-solve');
assert.equal(pageSlug('/guides/gear.html'), 'gear');
assert.equal(pageSlug('/'), 'home');

assert.equal(
  buildAffiliateSubId({
    placement: 'lesson-end',
    pagePath: '/guides/first-blind-solve.html',
    campaign: 'launch-2027-01'
  }),
  'lesson-end_first-blind-solve_launch-2027-01'
);
assert.equal(
  buildAffiliateSubId({
    placement: 'gear-guide',
    pagePath: '/guides/gear.html'
  }),
  'gear-guide_gear_organic'
);

const long = buildAffiliateSubId({
  placement: 'lesson-end',
  pagePath: '/guides/first-blind-solve.html',
  campaign: 'launch-2027-01',
  maxLength: 20
});
assert.equal(long.length, 20);

const url = injectSubId('https://www.cubezz.com/item?id=1', 'afftrack', 'gear-guide_gear_organic');
assert.ok(url.includes('afftrack=gear-guide_gear_organic'));

const partner = AFFILIATES.cubezz;
assert.equal(partner.active, false);
const product = partner.products.blindfold;
const params = affiliateClickParams({
  partner,
  product,
  placement: 'lesson-end',
  pagePath: '/guides/first-blind-solve.html?email=secret@example.com',
  subId: 'lesson-end_first-blind-solve_launch-2027-01',
  firstUtmSource: 'reddit',
  firstUtmCampaign: 'launch-2027-01'
});
assert.equal(params.partner, 'cubezz');
assert.equal(params.partner_program, 'shareasale');
assert.equal(params.placement, 'lesson-end');
assert.equal(params.page_path, '/guides/first-blind-solve.html');
assert.equal(params.product_id, 'blindfold');
assert.equal(params.product_name, product.name);
assert.equal(params.affiliate_sub_id, 'lesson-end_first-blind-solve_launch-2027-01');
assert.equal(params.first_utm_source, 'reddit');
assert.equal(params.first_utm_campaign, 'launch-2027-01');
assert.ok(!JSON.stringify(params).includes('@'));

console.log('Affiliate tests passed');
