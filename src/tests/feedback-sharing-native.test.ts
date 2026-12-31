// Native link sharing: canonical URLs, validated counts, UTM, privacy and fallbacks

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DRILL_CONFIGS } from '../config/drill-config.js';
import { drillHref } from '../services/drill-catalog.js';
import { validatedDrillCount } from '../services/drill-count.js';
import {
  PUBLIC_SITE_ORIGIN,
  SHARE_UTM_MEDIUM,
  SHARE_UTM_SOURCE,
  SITE_SHARE_TEXT,
  buildDrillShare,
  buildShareFromSearch,
  buildSiteShare,
  isExcludedShareUrl,
  parseShareCampaign
} from '../services/native-share.js';
import { DrillType } from '../types.js';

const SECRET = 'sample-secret-do-not-forward';
const POISONED = `?debug=${SECRET}&email=learner@example.com&token=abc.def.ghi&scramble=R%20U%20R'&session=sess-1&notes=private`;

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

function assertFixedShareUtms(href: string, campaign: 'site' | 'drill'): URL {
  const url = new URL(href);
  assert.equal(url.origin, PUBLIC_SITE_ORIGIN);
  assert.equal(url.protocol, 'https:');
  assert.equal(url.searchParams.get('utm_source'), SHARE_UTM_SOURCE);
  assert.equal(url.searchParams.get('utm_medium'), SHARE_UTM_MEDIUM);
  assert.equal(url.searchParams.get('utm_campaign'), campaign);
  assert.equal([...url.searchParams.keys()].filter(key => key.startsWith('utm_')).length, 3);
  assert.equal(href.includes('localhost'), false);
  assert.equal(href.includes('127.0.0.1'), false);
  assert.equal(href.includes(SECRET), false);
  assert.equal(href.includes('learner@example.com'), false);
  return url;
}

function checkCanonicalSiteShare(): void {
  assert.equal(PUBLIC_SITE_ORIGIN, 'https://blindfoldcubing.com');
  assert.equal(SHARE_UTM_SOURCE, 'blindfoldcubing');
  assert.equal(SHARE_UTM_MEDIUM, 'share');
  assert.equal(parseShareCampaign('site'), 'site');
  assert.equal(parseShareCampaign('drill'), 'drill');
  assert.equal(parseShareCampaign('cards'), null);
  const payload = buildSiteShare();
  const url = assertFixedShareUtms(payload.url, 'site');
  assert.equal(url.pathname, '/');
  assert.equal(url.searchParams.has('drill'), false);
  assert.equal(url.searchParams.has('count'), false);
  assert.equal(payload.title, 'BlindfoldCubing');
  assert.equal(payload.text.includes(SITE_SHARE_TEXT), true);
  assert.equal(payload.text.includes(payload.url), true);
  assert.equal(payload.kind, 'site');
  assert.equal(payload.campaign, 'site');
}

function checkEveryDrillAndSupportedCounts(): void {
  const counts = [1, 2, 4, 5, 6, 8, 10, 12, 23, 24, 50, 0, 99, 'x', null];
  for (const drill of DRILL_CONFIGS.keys()) {
    const payload = buildDrillShare({ drill, count: undefined });
    const url = assertFixedShareUtms(payload.url, 'drill');
    assert.equal(url.pathname, '/drill');
    assert.equal(url.searchParams.get('drill'), drill);
    assert.equal(url.pathname + '?' + url.searchParams.get('drill') && drillHref(drill).startsWith('/drill?drill='), true);
    assert.equal(payload.text.toLowerCase().includes('same kind'), true);
    assert.equal(payload.text.toLowerCase().includes('identical'), false);
    assert.equal(payload.kind, 'drill');
    assert.equal(payload.drill, drill);
    for (const count of counts) {
      const withCount = buildDrillShare({ drill, count });
      const counted = new URL(withCount.url);
      const expected = validatedDrillCount(drill, count);
      if (count === undefined || count === null || count === '') {
        assert.equal(counted.searchParams.has('count'), false);
      } else if (String(count) === 'x') {
        assert.equal(counted.searchParams.get('count'), String(expected));
      } else {
        assert.equal(counted.searchParams.get('count'), String(expected));
      }
      assertFixedShareUtms(withCount.url, 'drill');
    }
  }
}

function checkUnsafeConfigurationsFallBack(): void {
  const review = buildShareFromSearch('/drill', '?review=edge&' + POISONED.slice(1));
  const reviewUrl = assertFixedShareUtms(review.url, 'drill');
  assert.equal(reviewUrl.searchParams.get('drill'), DrillType.EDGE_NOTATION_DRILL);
  assert.equal(reviewUrl.searchParams.has('review'), false);
  assert.equal(reviewUrl.searchParams.has('scramble'), false);

  const cornerReview = buildShareFromSearch('/drill', '?review=corner');
  assert.equal(new URL(cornerReview.url).searchParams.get('drill'), DrillType.CORNER_NOTATION_DRILL);

  const activity = buildShareFromSearch('/drill', '?activity=blindfold-solve&drill=FLASH_PAIRS&' + POISONED.slice(1));
  const activityUrl = assertFixedShareUtms(activity.url, 'drill');
  assert.equal(activityUrl.pathname, '/drill');
  assert.equal(activityUrl.searchParams.has('activity'), false);
  assert.equal(activityUrl.searchParams.has('scramble'), false);

  const unknown = buildShareFromSearch('/drill', '?drill=NOT_A_DRILL&count=4&' + POISONED.slice(1));
  const unknownUrl = assertFixedShareUtms(unknown.url, 'drill');
  assert.equal(unknownUrl.pathname, '/drill');
  assert.equal(unknownUrl.searchParams.has('drill'), false);

  const known = buildShareFromSearch('/drill', '?drill=FLASH_PAIRS&count=4&' + POISONED.slice(1));
  const knownUrl = assertFixedShareUtms(known.url, 'drill');
  assert.equal(knownUrl.searchParams.get('drill'), DrillType.FLASH_PAIRS);
  assert.equal(knownUrl.searchParams.get('count'), '4');
  assert.equal(knownUrl.searchParams.has('debug'), false);
  assert.equal(knownUrl.searchParams.has('token'), false);
  assert.equal(knownUrl.searchParams.has('session'), false);
  assert.equal(knownUrl.searchParams.has('notes'), false);
  assert.equal(known.text.includes('private'), false);
  assert.equal(known.text.includes(SECRET), false);

  const fromResult = buildDrillShare({
    drill: DrillType.EDGE_TRACING_DRILL,
    count: 1,
    scramble: "R U R' U'",
    notes: 'Private sentinel note',
    sessionId: 'sess-secret'
  });
  assert.equal(fromResult.url.includes('scramble'), false);
  assert.equal(fromResult.text.includes('Private sentinel note'), false);
  assert.equal(fromResult.text.includes("R U R' U'"), false);
  assert.equal(fromResult.url.includes('sess-secret'), false);
}

function checkExcludedSurfaces(): void {
  assert.equal(isExcludedShareUrl('/login.html', ''), true);
  assert.equal(isExcludedShareUrl('/register.html', ''), true);
  assert.equal(isExcludedShareUrl('/reset-password.html', ''), true);
  assert.equal(isExcludedShareUrl('/unsubscribe.html', '?token=abc'), true);
  assert.equal(isExcludedShareUrl('/404.html', ''), true);
  assert.equal(isExcludedShareUrl('/', '?token=' + SECRET), true);
  assert.equal(isExcludedShareUrl('/', ''), false);
  assert.equal(isExcludedShareUrl('/intro.html', ''), false);
  assert.equal(isExcludedShareUrl('/drill', '?drill=FLASH_PAIRS'), false);
}

function checkSharedUiAndSeparation(): void {
  const index = read('public/index.html');
  const footer = index.slice(index.indexOf('id="main-footer"'), index.indexOf('<!-- /site-footer -->'));
  assert.match(footer, /Share site/);
  assert.match(footer, /Give feedback/);
  assert.match(read('serve.py'), /native-share\.js/);
  const css = read('public/site.css');
  assert.match(css, /#native-share-dialog \[hidden\]/);
  assert.match(css, /#native-share-dialog:not\(\[open\]\)/);
  const ui = read('src/ui/native-share.ts') + read('src/ui/share-dialog.ts');
  assert.match(ui, /navigator\.share/);
  assert.match(ui, /canShare/);
  assert.match(ui, /classList\.toggle\('hidden'/);
  assert.match(ui, /clipboard/);
  assert.match(ui, /AbortError/);
  assert.match(ui, /Copy link/);
  assert.match(ui, /Copy text/);
  assert.match(ui, /selectable|user-select|readonly/i);
  const service = read('src/services/native-share.ts') + ui;
  assert.doesNotMatch(service, /location\.href/);
  assert.doesNotMatch(service, /bld_drill_feedback/);
  assert.doesNotMatch(service, /drill-feedback-local/);
  const notes = read('src/ui/drill-feedback.ts');
  assert.doesNotMatch(notes, /Share site|Share practice|native-share/);
  const product = read('src/ui/product-feedback.ts');
  assert.doesNotMatch(product, /Share site|native-share/);
  const worker = read('public/sw.js');
  assert.doesNotMatch(worker, /tally\.so/);
  const privacy = read('public/privacy.html');
  assert.match(privacy, /Share site|share link|native share/i);
}

const checks = [
  checkCanonicalSiteShare,
  checkEveryDrillAndSupportedCounts,
  checkUnsafeConfigurationsFallBack,
  checkExcludedSurfaces,
  checkSharedUiAndSeparation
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
  console.error(`feedback-sharing-native: ${failed} failed`);
  process.exit(1);
}
console.log('feedback-sharing-native tests passed');
