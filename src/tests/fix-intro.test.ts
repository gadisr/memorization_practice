// Simplified five-sticker intro: one instruction, one expandable hint, configured letters.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FIVE_STICKER_HREF,
  fiveStickerIntroActive,
  fiveStickerIntroCopy,
  markFiveStickerIntro,
  shouldKeepFiveStickerIntro
} from '../services/home-variant.js';

const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
const site = readFileSync(new URL('../../public/site.css', import.meta.url), 'utf8');
const notation = home.slice(home.indexOf('id="notation-screen"'), home.indexOf('id="notation-results-screen"'));
const hint = notation.slice(notation.indexOf('id="notation-speffz-hint"'), notation.indexOf('id="notation-input"'));
const initialStack = notation.slice(0, notation.indexOf('id="notation-speffz-hint"'));

function checkOneShortInstructionAndProgress(): void {
  assert.match(notation, /id="notation-prompt"/);
  assert.match(notation, /id="notation-counter"/);
  assert.match(notation, /id="notation-input"/);
  assert.match(notation, /id="cancel-notation-btn"/);
  assert.match(notation, /id="notation-submit"/);
  assert.match(app, /Type the Speffz letter for the highlighted/);
}

function checkRedundantInitialStackIsGone(): void {
  assert.doesNotMatch(initialStack, /Keep a steady cube orientation/);
  assert.doesNotMatch(initialStack, /The first answer is the highlighted sticker/);
  assert.doesNotMatch(notation, /Open the Speffz hint if you want the letter rule/);
  const detailsStart = notation.indexOf('<details');
  const detailsEnd = notation.indexOf('</details>');
  assert.ok(detailsStart >= 0 && detailsEnd > detailsStart);
  const outsideHint = notation.slice(0, detailsStart) + notation.slice(detailsEnd);
  assert.doesNotMatch(outsideHint, /Keep a steady cube orientation/);
  assert.doesNotMatch(outsideHint, /The first answer is the highlighted sticker/);
}

function checkSingleExpandableHintHoldsOrientationExampleAndRule(): void {
  assert.match(notation, /<details[^>]*id="notation-speffz-hint"/);
  assert.equal((notation.match(/<details/g) ?? []).length, 1);
  assert.match(hint, /cube orientation/i);
  assert.match(hint, /example/i);
  assert.match(hint, /letter/i);
  assert.match(hint, /highlighted/i);
}

function checkConfiguredSchemeExample(): void {
  const copy = fiveStickerIntroCopy({
    colors: ['white', 'blue'],
    letter: 'a',
    highlighted: 'white'
  });
  assert.match(copy.example, /\ba\b/);
  assert.match(copy.example, /white/i);
  assert.match(`${copy.orientation} ${copy.hint}`, /orientation|highlighted|letter/i);
  assert.doesNotMatch(copy.hint, /The first answer is the highlighted sticker/);

  const custom = fiveStickerIntroCopy({
    colors: ['white', 'blue'],
    letter: 'z',
    highlighted: 'white'
  });
  assert.match(custom.example, /is z\./);
  assert.doesNotMatch(custom.example, /is a\./);
}

function checkPreservedPracticeContracts(): void {
  assert.match(notation, /maxlength="1"/);
  assert.match(notation, /autocomplete="off"/);
  assert.match(app, /fiveStickerIntroCopy/);
  assert.match(app, /loadEdgePieces/);
  assert.match(app, /recordJourneyStart|beginJourneyAttempt/);
  assert.match(app, /shouldKeepFiveStickerIntro/);
  assert.match(app, /startBtn\.addEventListener\('click'/);
  assert.match(site, /five-sticker-intro/);
  assert.doesNotMatch(site, /html\.practice-active[^{]*\{[^}]*overflow:\s*hidden/);
}

function checkIntroDesktopGapIsCompact(): void {
  assert.match(
    site,
    /#notation-screen\.five-sticker-intro[^{]*\.practice-body[^{]*\{[^}]*flex:\s*0/,
    'five-sticker intro must keep the input next to the sticker instead of stretching the body'
  );
  assert.match(site, /html\.practice-active \.practice-body[^{]*\{[^}]*flex:\s*1/);
}

function installSession(): void {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, String(value)); },
      removeItem: (key: string) => { data.delete(key); }
    }
  });
}

function checkCatalogStartDropsLeakedIntroFlag(): void {
  installSession();
  markFiveStickerIntro(true);
  assert.equal(fiveStickerIntroActive(), true);
  assert.equal(shouldKeepFiveStickerIntro({
    startingRecommendedPractice: false,
    introActive: fiveStickerIntroActive(),
    landingStart: null
  }), false, 'catalog setup after the intro must restore other-drill chrome');
  assert.equal(shouldKeepFiveStickerIntro({
    startingRecommendedPractice: true,
    introActive: true,
    landingStart: null
  }), true);
  assert.equal(shouldKeepFiveStickerIntro({
    startingRecommendedPractice: false,
    introActive: false,
    landingStart: FIVE_STICKER_HREF
  }), true);
  assert.equal(shouldKeepFiveStickerIntro({
    startingRecommendedPractice: true,
    introActive: false,
    landingStart: null
  }), false);
  assert.match(app, /markFiveStickerIntro\(false\)/);
}

checkOneShortInstructionAndProgress();
checkRedundantInitialStackIsGone();
checkSingleExpandableHintHoldsOrientationExampleAndRule();
checkConfiguredSchemeExample();
checkPreservedPracticeContracts();
checkIntroDesktopGapIsCompact();
checkCatalogStartDropsLeakedIntroFlag();
console.log('Fix intro tests passed');
