import assert from 'node:assert/strict';
import {
  abandonGuestAttribution,
  captureGuestAttribution,
  firstTouchEventParams,
  landingCampaignFields,
  markClaimInProgress,
  memoryStore,
  parseAllowlistedUtms,
  sanitizePath,
  sanitizeReferrer,
  toAttributionPayload
} from '../services/attribution.js';
import { drillFamilyFor, setGa4UserIdEnabled, isGa4UserIdEnabled, isLocalAnalyticsHost } from '../services/analytics.js';
import { rewriteLegacyRouteUrl } from '../services/spa-routes.js';
import { DrillType } from '../types.js';

const utms = parseAllowlistedUtms(
  '?utm_source=reddit&utm_medium=social&utm_campaign=launch-2027-01&email=a@b.com&token=abc.def.ghi'
);
assert.deepEqual(utms, {
  utm_source: 'reddit',
  utm_medium: 'social',
  utm_campaign: 'launch-2027-01'
});
assert.equal(parseAllowlistedUtms('?utm_source=bad value').utm_source, undefined);
assert.equal(sanitizePath('/intro.html?utm_source=reddit#top'), '/intro.html');
assert.equal(sanitizeReferrer('https://blindfoldcubing.com/intro.html?x=1', 'blindfoldcubing.com'), '/intro.html');
assert.equal(sanitizeReferrer('https://evil.example/path?email=a@b.com', 'blindfoldcubing.com'), null);

const store = memoryStore();
const first = captureGuestAttribution({
  search: '?utm_source=reddit&utm_medium=social&utm_campaign=launch-2027-01',
  pathname: '/intro.html',
  referrer: 'https://www.reddit.com/r/cubers',
  host: 'blindfoldcubing.com',
  now: Date.parse('2026-12-26T12:00:00Z')
}, store);
assert.equal(first?.utms.utm_source, 'reddit');
const second = captureGuestAttribution({
  search: '?utm_source=youtube&utm_campaign=other',
  pathname: '/drill',
  referrer: '',
  host: 'blindfoldcubing.com',
  now: Date.parse('2026-12-26T13:00:00Z')
}, store);
assert.equal(second?.utms.utm_source, 'reddit');
assert.equal(firstTouchEventParams(store).first_utm_campaign, 'launch-2027-01');

const fields = landingCampaignFields('?utm_source=test&utm_medium=qa&utm_campaign=tracking-check&email=x');
assert.deepEqual(fields, {
  campaign_source: 'test',
  campaign_medium: 'qa',
  campaign_name: 'tracking-check'
});

const rewritten = rewriteLegacyRouteUrl(
  '/index.html',
  '?route=/drill&utm_source=test&utm_medium=qa&utm_campaign=tracking-check&drill=EDGE_NOTATION_DRILL&lesson=2&count=5'
);
assert.equal(
  rewritten?.href,
  '/drill?utm_source=test&utm_medium=qa&utm_campaign=tracking-check&drill=EDGE_NOTATION_DRILL&lesson=2&count=5'
);
assert.equal(isLocalAnalyticsHost('localhost'), true);
assert.equal(isLocalAnalyticsHost('127.0.0.1'), true);
assert.equal(isLocalAnalyticsHost('blindfoldcubing.com'), false);

const inProgress = markClaimInProgress('uid-1', store);
assert.equal(inProgress?.status, 'claim_in_progress');
assert.equal(inProgress?.boundUid, 'uid-1');
const blocked = markClaimInProgress('uid-2', store);
assert.equal(blocked, null);
assert.equal(store.getItem('bld_guest_attribution'), null);

const other = memoryStore();
captureGuestAttribution({
  search: '?utm_source=reddit&utm_campaign=launch-2027-01',
  pathname: '/intro.html',
  referrer: '',
  host: 'blindfoldcubing.com'
}, other);
abandonGuestAttribution(other);
assert.equal(other.getItem('bld_guest_attribution'), null);

assert.equal(drillFamilyFor(DrillType.EDGE_TRACING_DRILL), 'tracing');
assert.equal(drillFamilyFor(DrillType.EDGE_NOTATION_DRILL), 'notation');
assert.equal(isGa4UserIdEnabled(), true);
setGa4UserIdEnabled(false);
assert.equal(isGa4UserIdEnabled(), false);
setGa4UserIdEnabled(true);

const payload = toAttributionPayload({
  status: 'pending',
  utms: { utm_source: 'reddit', utm_campaign: 'launch-2027-01' },
  first_referrer: '/r/cubers',
  first_landing_path: '/intro.html',
  created_at: '2026-12-26T12:00:00.000Z',
  expires_at: '2027-01-25T12:00:00.000Z'
});
assert.equal(payload.first_utm_source, 'reddit');
assert.equal(payload.first_landing_path, '/intro.html');

console.log('Attribution tests passed');
