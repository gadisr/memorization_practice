// Tally product feedback: disabled defaults, allowlisted URLs, CSP, privacy, private notes

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COURSE_LESSONS } from '../services/learning-path.js';
import { DRILL_CONFIGS } from '../config/drill-config.js';
import { DrillType } from '../types.js';
import {
  FEEDBACK_HIDDEN_FIELDS,
  TALLY_ORIGIN,
  buildTallyEmbedUrl,
  buildTallyPublicUrl,
  classifyFeedbackPage,
  isExcludedFeedbackUrl,
  lessonNumberFromHref,
  parseTallyFormId,
  sanitizeHiddenFields
} from '../services/product-feedback.js';

const SYNTHETIC_ID = 'syntheticForm1';
const SECRET_QUERY = '?debug=sample-secret-do-not-forward&email=learner@example.com&utm_source=ads';

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

function checkDisabledDefaults(): void {
  assert.equal(parseTallyFormId(''), null);
  assert.equal(parseTallyFormId('   '), null);
  assert.equal(parseTallyFormId(undefined), null);
  assert.equal(parseTallyFormId('not a form'), null);
  assert.equal(parseTallyFormId('https://tally.so/r/abc'), null);
  assert.equal(parseTallyFormId('abc/def'), null);
  assert.equal(parseTallyFormId('form_id'), null);
  assert.equal(parseTallyFormId(SYNTHETIC_ID), SYNTHETIC_ID);
  const serve = read('serve.py');
  assert.match(serve, /TALLY_FORM_ID/);
  assert.match(serve, /window\.TALLY_FORM_ID/);
  assert.match(serve, /[A-Za-z0-9]/);
  assert.doesNotMatch(serve, /tally\.so\/r\/[A-Za-z0-9]{4,}/);
  const dockerfile = read('frontend/Dockerfile');
  assert.match(dockerfile, /TALLY_FORM_ID/);
  assert.doesNotMatch(dockerfile, /TALLY_FORM_ID=[A-Za-z0-9]+/);
  const compose = read('docker-compose.yml');
  assert.match(compose, /TALLY_FORM_ID/);
}

function checkAllowlistedUrlsNeverForwardQueries(): void {
  const fields = sanitizeHiddenFields({
    placement: 'footer',
    page: 'home',
    drill: 'FLASH_PAIRS',
    lesson: 3,
    helpful: 'yes',
    token: 'sample-secret-do-not-forward',
    email: 'learner@example.com',
    href: 'https://blindfoldcubing.com/' + SECRET_QUERY
  });
  assert.deepEqual(Object.keys(fields).sort(), ['drill', 'helpful', 'lesson', 'page', 'placement']);
  assert.equal(fields.placement, 'footer');
  assert.equal(fields.page, 'home');
  assert.equal(fields.drill, DrillType.FLASH_PAIRS);
  assert.equal(fields.lesson, 3);
  assert.equal(fields.helpful, 'yes');

  const embed = buildTallyEmbedUrl(SYNTHETIC_ID, fields);
  const published = buildTallyPublicUrl(SYNTHETIC_ID, fields);
  assert.equal(new URL(embed).origin, TALLY_ORIGIN);
  assert.equal(new URL(embed).pathname, '/embed/' + SYNTHETIC_ID);
  assert.equal(new URL(published).pathname, '/r/' + SYNTHETIC_ID);
  for (const href of [embed, published]) {
    const url = new URL(href);
    assert.equal(url.searchParams.get('placement'), 'footer');
    assert.equal(url.searchParams.get('page'), 'home');
    assert.equal(url.searchParams.get('drill'), 'FLASH_PAIRS');
    assert.equal(url.searchParams.get('lesson'), '3');
    assert.equal(url.searchParams.get('helpful'), 'yes');
    assert.equal(url.searchParams.has('token'), false);
    assert.equal(url.searchParams.has('email'), false);
    assert.equal(url.searchParams.has('utm_source'), false);
    assert.equal(href.includes('sample-secret'), false);
    assert.equal(href.includes('learner@example.com'), false);
    assert.equal(href.includes('location.href'), false);
  }

  const rejected = sanitizeHiddenFields({
    placement: 'navbar',
    page: 'checkout',
    drill: 'NOT_A_DRILL',
    lesson: 99,
    helpful: 'maybe'
  });
  assert.deepEqual(rejected, {});
  assert.equal(buildTallyEmbedUrl(SYNTHETIC_ID, rejected), TALLY_ORIGIN + '/embed/' + SYNTHETIC_ID);
  assert.throws(() => buildTallyEmbedUrl('https://evil.example/form', fields));
  assert.equal(FEEDBACK_HIDDEN_FIELDS.join(','), 'placement,page,drill,lesson,helpful');
}

function checkPageAndLessonMapping(): void {
  assert.equal(classifyFeedbackPage('/'), 'home');
  assert.equal(classifyFeedbackPage('/drill'), 'drill');
  assert.equal(classifyFeedbackPage('/stats'), 'history');
  assert.equal(classifyFeedbackPage('/tutorials'), 'tutorials');
  assert.equal(classifyFeedbackPage('/settings'), 'settings');
  assert.equal(classifyFeedbackPage('/playground'), 'playground');
  assert.equal(classifyFeedbackPage('/intro.html'), 'lesson');
  assert.equal(classifyFeedbackPage('/guides/parity.html'), 'lesson');
  assert.equal(classifyFeedbackPage('/privacy.html'), 'other');
  for (const lesson of COURSE_LESSONS) {
    assert.equal(lessonNumberFromHref(lesson.href), lesson.number);
    assert.equal(classifyFeedbackPage(lesson.href), 'lesson');
  }
  assert.equal(lessonNumberFromHref('/guides/speffz-notation.html'), null);
  assert.equal(lessonNumberFromHref('/guides/gear.html'), null);
  for (const type of DRILL_CONFIGS.keys()) {
    const kept = sanitizeHiddenFields({ drill: type });
    assert.equal(kept.drill, type);
  }
}

function checkExcludedSurfaces(): void {
  assert.equal(isExcludedFeedbackUrl('/login.html', ''), true);
  assert.equal(isExcludedFeedbackUrl('/register.html', ''), true);
  assert.equal(isExcludedFeedbackUrl('/reset-password.html', ''), true);
  assert.equal(isExcludedFeedbackUrl('/unsubscribe.html', '?token=abc'), true);
  assert.equal(isExcludedFeedbackUrl('/missing-page', ''), true);
  assert.equal(isExcludedFeedbackUrl('/404.html', ''), true);
  assert.equal(isExcludedFeedbackUrl('/', '?token=sample-secret-do-not-forward'), true);
  assert.equal(isExcludedFeedbackUrl('/', '?oobCode=abc'), true);
  assert.equal(isExcludedFeedbackUrl('/', '?mode=resetPassword'), true);
  assert.equal(isExcludedFeedbackUrl('/', ''), false);
  assert.equal(isExcludedFeedbackUrl('/intro.html', ''), false);
  assert.equal(isExcludedFeedbackUrl('/settings', ''), false);
  assert.equal(isExcludedFeedbackUrl('/privacy.html', ''), false);
}

function extractCsp(config: string): string {
  const match = config.match(/Content-Security-Policy "([^"]+)"/);
  assert.ok(match, 'production CSP missing');
  return match[1];
}

function directive(csp: string, name: string): string | undefined {
  return csp.split(';').map(part => part.trim()).find(part => part.startsWith(name + ' ' ) || part === name);
}

function checkProductionCspAndInheritance(): void {
  const nginx = read('nginx/nginx.conf');
  const csp = extractCsp(nginx);
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  const frameSrc = directive(csp, 'frame-src');
  assert.ok(frameSrc, 'frame-src is required so Tally is not blocked by default-src');
  assert.match(frameSrc, /'self'/);
  assert.match(frameSrc, /https:\/\/tally\.so/);
  assert.doesNotMatch(frameSrc, /https:(?!\/\/tally\.so)/);
  const scriptSrc = directive(csp, 'script-src') ?? '';
  const connectSrc = directive(csp, 'connect-src') ?? '';
  const formAction = directive(csp, 'form-action') ?? '';
  assert.doesNotMatch(scriptSrc, /tally\.so/);
  assert.doesNotMatch(connectSrc, /tally\.so/);
  assert.doesNotMatch(formAction, /tally\.so/);
  assert.match(scriptSrc, /'self'/);
  assert.match(formAction, /'self'/);

  const htmlLocation = nginx.slice(nginx.indexOf('location ~* \\.html$'), nginx.indexOf('location / {'));
  assert.doesNotMatch(htmlLocation, /add_header/, 'standalone HTML must inherit the server CSP');
  const spaLocation = nginx.slice(nginx.indexOf('location / {'), nginx.indexOf('location ~* ^/(sitemap'));
  assert.doesNotMatch(spaLocation, /add_header/, 'SPA documents must inherit the server CSP');
}

function checkSharedUiAndPrivacyCopy(): void {
  const index = read('public/index.html');
  const footer = index.slice(index.indexOf('id="main-footer"'), index.indexOf('<!-- /site-footer -->'));
  assert.match(footer, /Give feedback/);
  assert.doesNotMatch(footer, /href="\/feedback/);
  assert.match(index, /id="settings-signed-out"[\s\S]*Give feedback/);
  assert.match(index, /id="settings-signed-in"[\s\S]*Give feedback/);
  const privacy = read('public/privacy.html');
  assert.match(privacy, /Tally/);
  assert.match(privacy, /tally\.so/);
  assert.match(privacy, /optional email|reply/i);
  assert.match(privacy, /Give feedback|product feedback/i);
  assert.match(privacy, /private note/i);
  const release = read('docs/feedback-sharing-release.md');
  assert.match(release, /TALLY_FORM_ID/);
  assert.match(release, /Help improve BlindfoldCubing/);
  assert.match(release, /rollback/i);
  assert.match(release, /cache/i);
  assert.doesNotMatch(release, /tally\.so\/r\/[A-Za-z0-9]{6,}/);
  const worker = read('public/sw.js');
  assert.doesNotMatch(worker, /tally\.so/);
  const lesson = read('src/ui/lesson.ts');
  const productUi = read('src/ui/product-feedback.ts');
  assert.match(productUi, /setAttribute\('role', 'dialog'\)/);
  assert.doesNotMatch(productUi, /Was this lesson helpful/);
  assert.match(lesson, /product-feedback/);
  assert.match(lesson, /mountLessonFeedback/);
  const app = read('src/app.ts');
  assert.match(app, /product-feedback|Give feedback on this drill/);
  const tracing = read('src/ui/tracing-renderer.ts');
  const cube = read('src/ui/smart-cube-renderer.ts');
  assert.match(tracing, /Give feedback on this drill|product-feedback/);
  assert.match(cube, /Give feedback on this drill|product-feedback/);
}

function checkPrivateNotesStaySeparate(): void {
  const product = read('src/services/product-feedback.ts') + read('src/ui/product-feedback.ts');
  assert.doesNotMatch(product, /bld_drill_feedback/);
  assert.doesNotMatch(product, /drill-feedback-local/);
  assert.doesNotMatch(product, /saveFeedback|readFeedback|writeFeedbackDraft/);
  const notes = read('src/ui/drill-feedback.ts');
  assert.match(notes, /Private note/);
  assert.doesNotMatch(notes, /tally\.so|TALLY_FORM_ID|Give feedback on this drill/);
  const analytics = read('src/services/analytics.ts');
  assert.doesNotMatch(analytics, /tally/i);
}

const checks = [
  checkDisabledDefaults,
  checkAllowlistedUrlsNeverForwardQueries,
  checkPageAndLessonMapping,
  checkExcludedSurfaces,
  checkProductionCspAndInheritance,
  checkSharedUiAndPrivacyCopy,
  checkPrivateNotesStaySeparate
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
  console.error(`feedback-sharing-tally: ${failed} failed`);
  process.exit(1);
}
console.log('feedback-sharing-tally tests passed');
