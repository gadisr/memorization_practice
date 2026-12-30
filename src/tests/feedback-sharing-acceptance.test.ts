// Acceptance: bounded share analytics, first-touch preservation and referral credit

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DRILL_CONFIGS } from '../config/drill-config.js';
import {
  captureGuestAttribution,
  memoryStore as attributionMemoryStore,
  readGuestAttribution
} from '../services/attribution.js';
import {
  initializeAnalytics,
  setAnalyticsEnabled
} from '../services/analytics.js';
import {
  SHARE_EVENT_ACTIONS,
  SHARE_EVENT_KINDS,
  SHARE_EVENT_PLACEMENTS,
  SHARE_REFERRAL_KEY,
  SHARE_REFERRAL_TTL_MS,
  clearShareReferral,
  memoryReferralStore,
  noteReferredDrillCompleted,
  noteReferredDrillStarted,
  observeShareReferral,
  parseShareReferral,
  sanitizeShareEventParams,
  trackProductFeedbackOpened,
  trackShareAction,
  trackShareOpened
} from '../services/share-referral.js';
import {
  SHARE_UTM_MEDIUM,
  SHARE_UTM_SOURCE,
  buildDrillShare,
  buildSiteShare
} from '../services/native-share.js';
import { DrillType } from '../types.js';

interface MalformedFixture {
  secret: string;
  validSite: string;
  validDrill: string;
  cases: Array<{ name: string; search: string }>;
}

const fixture = JSON.parse(
  readFileSync('src/tests/fixtures/share-referral-malformed.json', 'utf8')
) as MalformedFixture;

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
}

const storage = new MemoryStorage();
const session = new MemoryStorage();
const events: { name: string; parameters: Record<string, unknown> }[] = [];

Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true });
Object.assign(globalThis, {
  window: {
    localStorage: storage,
    sessionStorage: session,
    location: { protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:3000', search: '', pathname: '/' },
    dataLayer: [],
    gtag: (kind: string, name: string, parameters: Record<string, unknown> = {}) => {
      if (kind === 'event') events.push({ name, parameters });
    }
  }
});

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

function reset(): void {
  storage.data.clear();
  session.data.clear();
  events.length = 0;
  setAnalyticsEnabled(true);
}

function named(name: string): Array<{ name: string; parameters: Record<string, unknown> }> {
  return events.filter(event => event.name === name);
}

function assertBounded(parameters: Record<string, unknown>): void {
  const allowed = new Set(['placement', 'kind', 'action', 'drill', 'campaign']);
  for (const key of Object.keys(parameters)) {
    assert.equal(allowed.has(key), true, key);
  }
  const text = JSON.stringify(parameters);
  assert.equal(text.includes(fixture.secret), false);
  assert.equal(text.includes('learner@example.com'), false);
  assert.equal(text.includes('?'), false);
  assert.equal(/score|accuracy|session_id|notes|query/i.test(text), false);
}

function checkFixedShareLinksAndFirstTouch(): void {
  assert.equal(SHARE_UTM_SOURCE, 'blindfoldcubing');
  assert.equal(SHARE_UTM_MEDIUM, 'share');
  assert.equal(SHARE_REFERRAL_TTL_MS, 30 * 60 * 1000);
  const site = new URL(buildSiteShare().url);
  assert.equal(site.searchParams.get('utm_source'), 'blindfoldcubing');
  assert.equal(site.searchParams.get('utm_medium'), 'share');
  assert.equal(site.searchParams.get('utm_campaign'), 'site');
  const drill = new URL(buildDrillShare({ drill: DrillType.FLASH_PAIRS, count: 2 }).url);
  assert.equal(drill.searchParams.get('utm_campaign'), 'drill');
  assert.equal(drill.searchParams.get('drill'), DrillType.FLASH_PAIRS);

  const store = attributionMemoryStore();
  const fresh = captureGuestAttribution({
    search: fixture.validDrill,
    pathname: '/drill',
    referrer: '',
    host: 'blindfoldcubing.com',
    now: Date.parse('2026-12-29T10:00:00Z')
  }, store);
  assert.equal(fresh?.utms.utm_source, 'blindfoldcubing');
  assert.equal(fresh?.utms.utm_medium, 'share');
  assert.equal(fresh?.utms.utm_campaign, 'drill');

  const paid = attributionMemoryStore();
  captureGuestAttribution({
    search: '?utm_source=reddit&utm_medium=social&utm_campaign=launch-2027-01',
    pathname: '/intro.html',
    referrer: 'https://www.reddit.com/r/cubers',
    host: 'blindfoldcubing.com',
    now: Date.parse('2026-12-29T09:00:00Z')
  }, paid);
  captureGuestAttribution({
    search: fixture.validSite,
    pathname: '/',
    referrer: '',
    host: 'blindfoldcubing.com',
    now: Date.parse('2026-12-29T10:00:00Z')
  }, paid);
  assert.equal(readGuestAttribution(paid)?.utms.utm_source, 'reddit');
  assert.equal(readGuestAttribution(paid)?.utms.utm_campaign, 'launch-2027-01');
}

function checkMalformedAndSecretQueries(): void {
  assert.equal(parseShareReferral(fixture.validSite)?.campaign, 'site');
  assert.equal(parseShareReferral(fixture.validDrill)?.drill, DrillType.FLASH_PAIRS);
  for (const item of fixture.cases) {
    assert.equal(parseShareReferral(item.search), null, item.name);
  }
  const poisoned = parseShareReferral(
    `${fixture.validDrill}&debug=${fixture.secret}&email=learner@example.com&token=abc.def.ghi`
  );
  assert.equal(poisoned?.campaign, 'drill');
  assert.equal(poisoned?.drill, DrillType.FLASH_PAIRS);
  assert.equal(JSON.stringify(poisoned).includes(fixture.secret), false);
  assert.equal(parseShareReferral(`${fixture.validDrill.replace('FLASH_PAIRS', 'NOT_A_DRILL')}`)?.drill ?? null, null);
}

function checkLandingOnceExpiryAndDrillCorrelation(): void {
  reset();
  initializeAnalytics('test');
  const store = memoryReferralStore();
  const first = observeShareReferral({
    search: `${fixture.validDrill}&debug=${fixture.secret}`,
    pathname: '/drill',
    now: 1_000
  }, store);
  assert.equal(first?.campaign, 'drill');
  assert.equal(first?.drill, DrillType.FLASH_PAIRS);
  assert.equal(named('shared_link_opened').length, 1);
  assertBounded(named('shared_link_opened')[0].parameters);
  assert.equal(named('shared_link_opened')[0].parameters.campaign, 'drill');
  assert.equal(named('shared_link_opened')[0].parameters.drill, DrillType.FLASH_PAIRS);

  observeShareReferral({
    search: `${fixture.validDrill}&debug=${fixture.secret}`,
    pathname: '/drill',
    now: 2_000
  }, store);
  assert.equal(named('shared_link_opened').length, 1);

  noteReferredDrillStarted(DrillType.EDGE_NOTATION_DRILL, store, 3_000);
  assert.equal(named('referred_drill_started').length, 0);
  noteReferredDrillStarted(DrillType.FLASH_PAIRS, store, 3_000);
  noteReferredDrillStarted(DrillType.FLASH_PAIRS, store, 3_500);
  assert.equal(named('referred_drill_started').length, 1);
  assert.equal(named('referred_drill_started')[0].parameters.drill, DrillType.FLASH_PAIRS);

  noteReferredDrillCompleted(DrillType.EDGE_NOTATION_DRILL, store, 4_000);
  assert.equal(named('referred_drill_completed').length, 0);
  noteReferredDrillCompleted(DrillType.FLASH_PAIRS, store, 4_000);
  noteReferredDrillCompleted(DrillType.FLASH_PAIRS, store, 4_500);
  assert.equal(named('referred_drill_completed').length, 1);

  const siteStore = memoryReferralStore();
  observeShareReferral({ search: fixture.validSite, pathname: '/', now: 10_000 }, siteStore);
  noteReferredDrillStarted(DrillType.EDGE_TRACING_DRILL, siteStore, 11_000);
  noteReferredDrillCompleted(DrillType.EDGE_TRACING_DRILL, siteStore, 12_000);
  assert.equal(named('referred_drill_started').at(-1)?.parameters.drill, DrillType.EDGE_TRACING_DRILL);
  assert.equal(named('referred_drill_completed').at(-1)?.parameters.drill, DrillType.EDGE_TRACING_DRILL);

  const expired = memoryReferralStore();
  observeShareReferral({ search: fixture.validDrill, pathname: '/drill', now: 20_000 }, expired);
  noteReferredDrillStarted(DrillType.FLASH_PAIRS, expired, 20_000 + SHARE_REFERRAL_TTL_MS + 1);
  noteReferredDrillCompleted(DrillType.FLASH_PAIRS, expired, 20_000 + SHARE_REFERRAL_TTL_MS + 1);
  assert.equal(named('referred_drill_started').filter(event => event.parameters.drill === DrillType.FLASH_PAIRS).length, 1);
  assert.equal(named('referred_drill_completed').filter(event => event.parameters.drill === DrillType.FLASH_PAIRS).length, 1);
}

function checkIdentityClearDeniedStorageAndAnalyticsControls(): void {
  reset();
  initializeAnalytics('test');
  const store = memoryReferralStore();
  observeShareReferral({ search: fixture.validSite, pathname: '/', now: 1_000 }, store);
  clearShareReferral(store, fixture.validSite);
  assert.equal(store.getItem(SHARE_REFERRAL_KEY), null);
  observeShareReferral({ search: fixture.validSite, pathname: '/', now: 1_500 }, store);
  assert.equal(named('shared_link_opened').length, 1);
  noteReferredDrillStarted(DrillType.FLASH_PAIRS, store, 2_000);
  assert.equal(named('referred_drill_started').length, 0);

  const denied = {
    getItem(): string | null { throw new Error('denied'); },
    setItem(): void { throw new Error('denied'); },
    removeItem(): void { throw new Error('denied'); }
  };
  assert.doesNotThrow(() => observeShareReferral({ search: fixture.validSite, pathname: '/', now: 1_000 }, denied));
  assert.doesNotThrow(() => noteReferredDrillStarted(DrillType.FLASH_PAIRS, denied, 2_000));
  assert.doesNotThrow(() => noteReferredDrillCompleted(DrillType.FLASH_PAIRS, denied, 3_000));
  assert.doesNotThrow(() => clearShareReferral(denied));

  events.length = 0;
  setAnalyticsEnabled(false);
  const quiet = memoryReferralStore();
  observeShareReferral({ search: fixture.validSite, pathname: '/', now: 5_000 }, quiet);
  trackProductFeedbackOpened('footer');
  trackShareOpened({ placement: 'footer', kind: 'site' });
  trackShareAction({ placement: 'footer', kind: 'site', action: 'copy_link' });
  noteReferredDrillStarted(DrillType.FLASH_PAIRS, quiet, 6_000);
  assert.equal(events.length, 0);
}

function checkAllowlistedEventsAndActions(): void {
  reset();
  initializeAnalytics('test');
  assert.deepEqual([...SHARE_EVENT_PLACEMENTS], ['footer', 'settings', 'result', 'lesson', 'history']);
  assert.deepEqual([...SHARE_EVENT_KINDS], ['site', 'drill', 'result']);
  assert.deepEqual([...SHARE_EVENT_ACTIONS], ['share', 'copy_link', 'copy_text', 'download']);

  trackProductFeedbackOpened('lesson');
  trackShareOpened({ placement: 'result', kind: 'drill', drill: DrillType.FLASH_PAIRS });
  trackShareOpened({ placement: 'history', kind: 'result', drill: DrillType.EDGE_NOTATION_DRILL });
  trackShareAction({ placement: 'footer', kind: 'site', action: 'share' });
  trackShareAction({ placement: 'result', kind: 'drill', action: 'copy_link', drill: DrillType.FLASH_PAIRS });
  trackShareAction({ placement: 'result', kind: 'result', action: 'copy_text', drill: DrillType.FLASH_PAIRS });
  trackShareAction({ placement: 'history', kind: 'result', action: 'download', drill: DrillType.FLASH_PAIRS });

  const opened = named('product_feedback_opened')[0];
  assert.equal(opened.parameters.placement, 'lesson');
  assertBounded(opened.parameters);
  named('share_opened').forEach(event => assertBounded(event.parameters));
  named('share_action').forEach(event => assertBounded(event.parameters));
  assert.deepEqual(named('share_action').map(event => event.parameters.action), ['share', 'copy_link', 'copy_text', 'download']);

  const cleaned = sanitizeShareEventParams({
    placement: 'footer',
    kind: 'site',
    action: 'share',
    drill: DrillType.FLASH_PAIRS,
    campaign: 'site',
    score: 99,
    email: 'learner@example.com',
    query: `?debug=${fixture.secret}`,
    notes: 'Private sentinel note'
  });
  assert.deepEqual(Object.keys(cleaned).sort(), ['action', 'campaign', 'drill', 'kind', 'placement']);
  assert.equal(JSON.stringify(cleaned).includes(fixture.secret), false);

  const rejected = sanitizeShareEventParams({
    placement: 'navbar',
    kind: 'post',
    action: 'tweet',
    drill: 'NOT_A_DRILL',
    campaign: 'ads'
  });
  assert.deepEqual(rejected, {});
  for (const drill of DRILL_CONFIGS.keys()) {
    assert.equal(sanitizeShareEventParams({ drill }).drill, drill);
  }
}

function checkSourceWiringAndReleaseRunbook(): void {
  const app = read('src/app.ts');
  const analytics = read('src/services/analytics.ts');
  const staticAnalytics = read('src/analytics-static.ts');
  const lesson = read('src/ui/lesson.ts');
  const product = read('src/ui/product-feedback.ts');
  const native = read('src/ui/native-share.ts') + read('src/ui/share-dialog.ts');
  const cards = read('src/ui/result-card.ts') + read('src/ui/share-dialog.ts');
  assert.match(app, /observeShareReferral|share-referral/);
  assert.match(app, /clearShareReferral/);
  assert.match(app, /noteReferredDrillStarted/);
  assert.match(app, /noteReferredDrillCompleted/);
  assert.match(staticAnalytics, /observeShareReferral|share-referral/);
  assert.match(lesson, /observeShareReferral|share-referral/);
  assert.match(product, /trackProductFeedbackOpened|product_feedback_opened/);
  assert.match(native, /trackShareOpened|share_opened/);
  assert.match(native, /trackShareAction|share_action/);
  assert.match(cards, /trackShareOpened|share_opened/);
  assert.match(cards, /download/);
  assert.match(read('src/ui/tracing-renderer.ts'), /noteReferredDrillCompleted/);
  assert.match(read('src/ui/smart-cube-renderer.ts'), /noteReferredDrillStarted/);
  assert.match(read('src/ui/smart-cube-renderer.ts'), /noteReferredDrillCompleted/);
  assert.doesNotMatch(analytics, /tally/i);
  assert.doesNotMatch(read('src/ui/drill-feedback.ts'), /share-referral|product_feedback_opened|share_opened/);

  const privacy = read('public/privacy.html');
  assert.match(privacy, /utm_source=blindfoldcubing/);
  assert.match(privacy, /shared link|referral|share campaign/i);
  assert.match(privacy, /30 minutes|thirty minutes/i);
  const release = read('docs/feedback-sharing-release.md');
  assert.match(release, /TALLY_FORM_ID/);
  assert.match(release, /iOS Safari/);
  assert.match(release, /Android Chrome/);
  assert.match(release, /rollback/i);
  assert.match(release, /fallback/i);
  assert.match(release, /manual/i);
  assert.match(release, /utm_medium=share/);
  assert.doesNotMatch(release, /tally\.so\/r\/[A-Za-z0-9]{6,}/);
  const worker = read('public/sw.js');
  assert.match(worker, /bld-offline-shell-v2-/);
  assert.doesNotMatch(worker, /tally\.so/);
  const scripts = JSON.parse(read('package.json')).scripts as Record<string, string>;
  assert.match(scripts['test:feedback-sharing-acceptance'], /feedback-sharing-acceptance\.test\.js/);
  assert.equal(scripts.test.split(/\s*&&\s*/).includes('npm run test:feedback-sharing-acceptance'), true);
}

const checks = [
  checkFixedShareLinksAndFirstTouch,
  checkMalformedAndSecretQueries,
  checkLandingOnceExpiryAndDrillCorrelation,
  checkIdentityClearDeniedStorageAndAnalyticsControls,
  checkAllowlistedEventsAndActions,
  checkSourceWiringAndReleaseRunbook
];

let failed = 0;
for (const check of checks) {
  try {
    check();
  } catch (error) {
    failed += 1;
    console.error(check.name, error);
  }
}
if (failed) {
  console.error(`feedback-sharing-acceptance: ${failed} failed`);
  process.exit(1);
}
console.log('feedback-sharing-acceptance tests passed');
