import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACTIVE_PRACTICE_SCREENS,
  isActivePracticeScreen,
  isReducedViewport,
  shouldHideResourceFooter,
  visualViewportHeight
} from '../ui/training-chrome.js';

const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../../public/styles.css', import.meta.url), 'utf8');
const site = readFileSync(new URL('../../public/site.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
const renderer = readFileSync(new URL('../../src/ui/renderer.ts', import.meta.url), 'utf8');
const chrome = readFileSync(new URL('../../src/ui/training-chrome.ts', import.meta.url), 'utf8');
const tracing = readFileSync(new URL('../../src/ui/tracing-renderer.ts', import.meta.url), 'utf8');
const memorization = readFileSync(new URL('../../src/ui/color-memorization-renderer.ts', import.meta.url), 'utf8');
const cube = readFileSync(new URL('../../src/ui/smart-cube-renderer.ts', import.meta.url), 'utf8');
const keyboard = readFileSync(new URL('../../src/ui/keyboard-handler.ts', import.meta.url), 'utf8');
const css = styles + site + home;

function checkActivePracticeContracts(): void {
  assert.deepEqual([...ACTIVE_PRACTICE_SCREENS].sort(), [
    'notation-screen',
    'session-screen',
    'smart-cube-screen',
    'tracing-screen'
  ]);
  assert.equal(isActivePracticeScreen('notation-screen'), true);
  assert.equal(isActivePracticeScreen('session-screen'), true);
  assert.equal(isActivePracticeScreen('tracing-screen'), true);
  assert.equal(isActivePracticeScreen('smart-cube-screen'), true);
  assert.equal(isActivePracticeScreen('notation-results-screen'), false);
  assert.equal(isActivePracticeScreen('rating-screen'), false);
  assert.equal(isActivePracticeScreen('setup-screen'), false);
  assert.equal(isActivePracticeScreen('home-dashboard-screen'), false);
  assert.equal(shouldHideResourceFooter('notation-screen'), true);
  assert.equal(shouldHideResourceFooter('notation-results-screen'), false);
  assert.equal(shouldHideResourceFooter('rating-screen'), false);
  assert.equal(shouldHideResourceFooter('setup-screen'), false);
}

function checkViewportAndZoomPolicy(): void {
  assert.match(home, /<meta name="viewport" content="width=device-width, initial-scale=1\.0">/);
  assert.doesNotMatch(home, /user-scalable\s*=\s*no/i);
  assert.doesNotMatch(home, /maximum-scale\s*=\s*1(\.0)?/i);
  assert.equal(visualViewportHeight({ layoutHeight: 760, visualHeight: 760 }), 760);
  assert.equal(visualViewportHeight({ layoutHeight: 760, visualHeight: 380 }), 380);
  assert.equal(visualViewportHeight({ layoutHeight: 380, visualHeight: 760 }), 380);
  assert.equal(isReducedViewport({ layoutHeight: 760, visualHeight: 380 }), true);
  assert.equal(isReducedViewport({ layoutHeight: 760, visualHeight: 740 }), false);
  assert.match(css, /100dvh/);
  assert.match(css, /safe-area-inset/);
  assert.match(css, /--visual-viewport-height/);
  assert.match(chrome, /visualViewport/);
  assert.match(chrome, /preventScroll/);
  assert.doesNotMatch(css, /html\.practice-active[^{]*\{[^}]*overflow:\s*hidden/);
  assert.doesNotMatch(css, /body\.practice-active[^{]*\{[^}]*overflow:\s*hidden/);
}

function checkChromeHideAndRestoreHooks(): void {
  assert.match(css, /practice-active/);
  assert.match(css, /#main-footer/);
  assert.match(chrome, /main-footer|practice-active/);
  assert.match(renderer, /syncTrainingChrome|applyTrainingChrome|training-chrome/);
  assert.match(app, /training-chrome|focusPracticeField|syncTrainingChrome/);
  assert.match(app, /focusPracticeField/);
  assert.match(tracing, /focusPracticeField/);
  assert.match(memorization, /Cancel/);
  assert.match(cube, /smart-cube-cancel/);
  assert.match(keyboard, /dialog\[open\]/);
  assert.match(keyboard, /isNativeKeyboardTarget/);
}

function checkCompactTrainingMarkup(): void {
  const notation = home.slice(home.indexOf('id="notation-screen"'), home.indexOf('id="notation-results-screen"'));
  assert.match(notation, /id="notation-counter"/);
  assert.match(notation, /id="cancel-notation-btn"/);
  assert.match(notation, /id="notation-prompt"/);
  assert.match(notation, /id="notation-sticker-hint"/);
  assert.match(notation, /id="notation-speffz-hint"/);
  assert.match(notation, /id="notation-input"/);
  assert.match(notation, /id="notation-submit"/);
  assert.match(notation, /training-toolbar|practice-toolbar/);
  const pairs = home.slice(home.indexOf('id="session-screen"'), home.indexOf('id="smart-cube-screen"'));
  assert.match(pairs, /id="cancel-session-btn"/);
  assert.match(pairs, /id="pair-counter"/);
  assert.match(pairs, /training-toolbar|practice-toolbar/);
  assert.match(home, /id="smart-cube-cancel"/);
}

checkActivePracticeContracts();
checkViewportAndZoomPolicy();
checkChromeHideAndRestoreHooks();
checkCompactTrainingMarkup();
console.log('UX mobile tests passed');
