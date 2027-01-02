// Organic landings: snippet metadata, practice mapping, safe presets, and SEO reconcile rules

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType } from '../types.js';
import { validatedDrillCount } from '../services/drill-count.js';
import { recommendedPracticeStart } from '../services/drill-catalog.js';
import { FIVE_STICKER_HREF } from '../services/home-variant.js';
import {
  LANDING_PRACTICE_START_KEY,
  LANDING_SNIPPETS,
  SEO_SNIPPET_COMMIT,
  consumeLandingPracticeStart,
  landingPracticeForPath,
  markLandingPracticeStart
} from '../services/landing-practice.js';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const storage = new MemoryStorage();

function html(path: string): string {
  return readFileSync(path, 'utf8');
}

function meta(page: string, name: string): string {
  const attr = name.startsWith('og:') ? 'property' : 'name';
  const pattern = new RegExp(`<meta[^>]*${attr}="${name}"[^>]*content="([^"]*)"|<meta[^>]*content="([^"]*)"[^>]*${attr}="${name}"`);
  const match = page.match(pattern);
  return match?.[1] ?? match?.[2] ?? '';
}

function checkSnippetMetadata(): void {
  assert.equal(SEO_SNIPPET_COMMIT, '73551a964c62f96b470f2e068450176c60c896fe');
  for (const snippet of LANDING_SNIPPETS) {
    const page = html('public' + snippet.path);
    assert.match(page, new RegExp(`<title>${snippet.title.replace(/[|]/g, '\\|')}</title>`));
    assert.equal(meta(page, 'description'), snippet.description);
    assert.equal(meta(page, 'og:title'), snippet.title);
    assert.equal(meta(page, 'og:description'), snippet.description);
    assert.equal(meta(page, 'twitter:title'), snippet.title);
    assert.equal(meta(page, 'twitter:description'), snippet.description);
    assert.match(page, new RegExp(`rel="canonical" href="https://blindfoldcubing.com${snippet.path.replace('.', '\\.')}"`));
    assert.doesNotMatch(page, /downloadable PDF|\.pdf/i);
    if (page.includes('"headline"')) {
      assert.match(page, new RegExp(`"headline":\\s*"${snippet.title.replace(/[|]/g, '\\|')}"`));
    }
    if (page.includes('"description"') && snippet.path === '/lettering-system.html') {
      assert.match(page, /"description":\s*"[^"]*Speffz lettering scheme/);
    }
  }
  assert.ok(LANDING_SNIPPETS[0].description.length <= 160);
}

function checkLandingDifferentiationAndMaps(): void {
  const lesson = html('public/lettering-system.html');
  const reference = html('public/guides/speffz-notation.html');
  const trainer = html('public/practice/speffz-trainer.html');
  assert.match(lesson, /Lesson 2 of 10/);
  assert.match(reference, /Reference/);
  assert.match(trainer, /Practice/);
  assert.match(lesson, /data-cube/);
  assert.ok(lesson.indexOf('The edge map') < lesson.indexOf('data-letter-reveal="edges"'));
  assert.equal((lesson.match(/data-letter-reveal=/g) ?? []).length, 2);
  assert.equal((lesson.match(/data-cube3d/g) ?? []).length, 2);
  assert.ok(!lesson.includes('90%'));
  assert.ok(reference.indexOf('data-cube') < reference.indexOf('<h2>Algorithms</h2>'));
  assert.ok(reference.indexOf('Print this page') < reference.indexOf('<h2>Letters</h2>'));
  assert.match(reference, /Print-ready|print-ready/);
  assert.match(trainer, /speffz-notation\.html/);
  assert.match(lesson, /rel="prev"/);
  assert.match(lesson, /rel="next"/);
  assert.match(lesson, /Five edge letters/);
  assert.match(trainer, /CORNER_NOTATION_DRILL/);
}

function checkContextualActionsAndPresets(): void {
  const pages = [
    ['public/lettering-system.html', FIVE_STICKER_HREF],
    ['public/guides/speffz-notation.html', FIVE_STICKER_HREF],
    ['public/practice/speffz-trainer.html', FIVE_STICKER_HREF],
    ['public/guides/improve-visualization-memory.html', '/drill?drill=FLASH_PAIRS&count=3'],
    ['public/practice/letter-pairs.html', '/drill?drill=FLASH_PAIRS&count=5'],
    ['public/guides/tracing-edges.html', '/drill?drill=EDGE_TRACING_DRILL&count=1'],
    ['public/practice/edge-tracing.html', '/drill?drill=EDGE_TRACING_DRILL&count=1']
  ] as const;
  for (const [path, href] of pages) {
    const page = html(path);
    const starts = [...page.matchAll(/data-landing-start="([^"]+)"/g)].map(match => match[1].replace(/&amp;/g, '&'));
    assert.equal(starts.length, 1, path + ' needs one contextual start');
    assert.equal(starts[0], href);
    assert.equal((page.match(/data-landing-start=/g) ?? []).length, 1);
  }
  const parity = html('public/guides/parity.html');
  assert.equal((parity.match(/data-landing-start=/g) ?? []).length, 1);
  assert.match(parity, /data-landing-start="\/guides\/parity\.html#parity-decision"/);
  assert.match(parity, /id="parity-decision"/);
  assert.doesNotMatch(parity, /ALGORITHM_DRILL|bluetooth/i);
  assert.doesNotMatch(parity, /smart-cube-screen/);
  const mapped = html('tests/e2e/growth-landings.spec.ts');
  assert.match(mapped, /locator\('#parity-decision'\)/);
  assert.match(mapped, /locator\('#skill-evidence'\)/);
  assert.match(mapped, /locator\('#parity-odd-choice'\)/);
  assert.doesNotMatch(mapped, /#parity-decision, #skill-evidence/);

  assert.equal(validatedDrillCount(DrillType.EDGE_NOTATION_DRILL, 5), 5);
  assert.equal(validatedDrillCount(DrillType.FLASH_PAIRS, 3), 3);
  assert.equal(validatedDrillCount(DrillType.FLASH_PAIRS, 5), 5);
  assert.equal(validatedDrillCount(DrillType.EDGE_TRACING_DRILL, 1), 1);
  assert.equal(validatedDrillCount(DrillType.FLASH_PAIRS, 8), 8);
  assert.equal(recommendedPracticeStart(FIVE_STICKER_HREF).kind, 'drill');
  const pairs = recommendedPracticeStart('/drill?drill=FLASH_PAIRS&count=3');
  assert.equal(pairs.kind, 'drill');
  if (pairs.kind === 'drill') assert.equal(pairs.count, 3);
  assert.equal(recommendedPracticeStart('/drill?drill=ALGORITHM_DRILL').kind, 'setup');

  const practiceDeepLinks = [
    ['public/practice/speffz-trainer.html', ['practice_edge_notation', 'practice_corner_notation']],
    ['public/practice/letter-pairs.html', ['practice_flash_pairs', 'practice_edge_memo', 'practice_corner_memo']],
    ['public/practice/edge-tracing.html', ['practice_edge_tracing']]
  ] as const;
  for (const [path, ctaIds] of practiceDeepLinks) {
    const page = html(path);
    assert.equal((page.match(/data-landing-start=/g) ?? []).length, 1, path + ' keeps one contextual start');
    for (const ctaId of ctaIds) {
      assert.match(page, new RegExp(`data-cta-id="${ctaId}"[^>]*href="/drill\\?drill=`));
    }
  }
  const practiceLandings = html('tests/e2e/practice-landings.spec.ts');
  assert.match(practiceLandings, /a\[data-cta-id\]\[href\*="drill=\$\{drill\}"\]/);
  assert.doesNotMatch(practiceLandings, /locator\(`a\[href\*="drill=\$\{drill\}"\]`\)/);
}

function checkMappingAndStartGuard(): void {
  storage.data.clear();
  assert.equal(landingPracticeForPath('/lettering-system.html')?.href, FIVE_STICKER_HREF);
  assert.equal(landingPracticeForPath('/guides/speffz-notation.html')?.fiveSticker, true);
  assert.equal(landingPracticeForPath('/practice/speffz-trainer.html')?.immediate, true);
  assert.equal(landingPracticeForPath('/guides/parity.html')?.href, '/guides/parity.html#parity-decision');
  assert.equal(landingPracticeForPath('/guides/improve-visualization-memory.html')?.href, '/drill?drill=FLASH_PAIRS&count=3');
  assert.equal(landingPracticeForPath('/practice/letter-pairs.html')?.href, '/drill?drill=FLASH_PAIRS&count=5');
  assert.equal(landingPracticeForPath('/guides/tracing-edges.html')?.href, '/drill?drill=EDGE_TRACING_DRILL&count=1');
  assert.equal(landingPracticeForPath('/practice/edge-tracing.html')?.href, '/drill?drill=EDGE_TRACING_DRILL&count=1');
  assert.equal(landingPracticeForPath('/privacy.html'), null);

  assert.equal(consumeLandingPracticeStart(storage, '/drill', '?drill=EDGE_NOTATION_DRILL&count=5'), null);
  markLandingPracticeStart(FIVE_STICKER_HREF, storage);
  assert.equal(storage.getItem(LANDING_PRACTICE_START_KEY), FIVE_STICKER_HREF);
  assert.equal(consumeLandingPracticeStart(storage, '/drill', '?drill=EDGE_NOTATION_DRILL&count=5'), FIVE_STICKER_HREF);
  assert.equal(consumeLandingPracticeStart(storage, '/drill', '?drill=EDGE_NOTATION_DRILL&count=5'), null);
  markLandingPracticeStart(FIVE_STICKER_HREF, storage);
  assert.equal(consumeLandingPracticeStart(storage, '/lettering-system.html', ''), null);
}

function checkMeasurementMatrix(): void {
  const docs = html('docs/retention-measurement.md');
  assert.match(docs, /query-to-URL/i);
  assert.match(docs, /\/lettering-system\.html/);
  assert.match(docs, /\/practice\/speffz-trainer\.html/);
  assert.match(docs, /\/guides\/speffz-notation\.html/);
  assert.match(docs, /73551a964c62f96b470f2e068450176c60c896fe/);
  assert.match(docs, /exactly once/i);
  assert.match(docs, /annotat/i);
  assert.match(docs, /Do not fetch Search Console|do not fetch Search Console/i);
}

checkSnippetMetadata();
checkLandingDifferentiationAndMaps();
checkContextualActionsAndPresets();
checkMappingAndStartGuard();
checkMeasurementMatrix();
console.log('Growth landings tests passed');
