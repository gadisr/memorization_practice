// Checks the static pages: worked examples solve the cube, setup tables match the engine, and links exist

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DRILL_CONFIGS } from '../config/drill-config.js';
import { applyMovesToFacelets, faceletsToCubeState, SOLVED_FACELETS } from '../services/cube-facelets.js';
import { applyLetter, CORNER_LETTERS, EDGE_LETTERS } from '../services/execution-tracker.js';
import { MoveApplier, PARITY_ALGORITHM } from '../services/move-applier.js';
import { inspectPieces } from '../services/tracing-grader.js';
import { cornerSetupMoves, edgeSetupMoves } from '../ui/playground.js';
import { TUTORIAL_GUIDES } from '../ui/tutorials-renderer.js';

const SITE = 'https://blindfoldcubing.com';
const APP_ROUTES = ['/', '/tutorials', '/drill', '/stats', '/playground', '/settings', '/login', '/register'];

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

const pages = ['public', 'public/guides', 'public/practice'].flatMap(dir =>
  existsSync(dir) ? readdirSync(dir).filter(name => name.endsWith('.html')).map(name => join(dir, name)) : []
);
const words = (value = ''): string[] => value.split(' ').filter(Boolean);
const applyLetters = (facelets: string, letters: string[]): string => letters.reduce(applyLetter, facelets);

function checkExample(page: string, section: string): boolean {
  const scramble = section.match(/data-example-scramble="([^"]*)"/)?.[1];
  const letters = section.match(/data-example-letters="([^"]*)"/)?.[1];
  if (scramble === undefined && letters === undefined) return false;

  const edges = words(section.match(/<code class="memo-edges">([^<]*)</)?.[1]);
  const corners = words(section.match(/<code class="memo-corners">([^<]*)</)?.[1]);
  assert(edges.length + corners.length > 0, `${page}: example without a memo`);

  const start = scramble !== undefined
    ? applyMovesToFacelets(SOLVED_FACELETS, words(scramble))
    : applyLetters(SOLVED_FACELETS, words(letters));
  let state = applyLetters(start, edges);
  if (edges.length % 2 === 1 && corners.length > 0) state = applyMovesToFacelets(state, words(PARITY_ALGORITHM));
  state = applyLetters(state, corners);

  if (edges.length > 0 && corners.length > 0) {
    assert(state === SOLVED_FACELETS, `${page}: full solve does not solve the cube`);
  } else {
    const pieceType = edges.length > 0 ? 'edge' : 'corner';
    assert(inspectPieces(faceletsToCubeState(state), pieceType).isSolved, `${page}: ${pieceType} memo does not solve`);
  }
  return true;
}

function checkSetupRows(page: string, html: string): string[] {
  const applier = new MoveApplier();
  const rows = [...html.matchAll(/<tr data-letter="(\w)">.*?<td class="setup">(.*?)<\/td><td class="undo">(.*?)<\/td>/g)];
  return rows.map(([, letter, setupCell, undoCell]) => {
    const map = letter === letter.toLowerCase() ? applier.setupMoves : applier.cornerSetupMoves;
    const setup = map.get(letter) ?? '';
    const undo = setup ? applier.getInverseMove(setup) : '';
    const shown = (cell: string) => (cell === 'none' ? '' : cell.replace(/<\/?code>/g, ''));
    assert(shown(setupCell) === setup && shown(undoCell) === undo, `${page}: wrong setup for ${letter}`);
    return letter;
  });
}

function checkLink(from: string, link: string): void {
  if (link.startsWith(SITE)) link = link.slice(SITE.length) || '/';
  if (/^(https?:|mailto:|data:)/.test(link)) return;
  if (link.startsWith('/api/')) return;
  assert(link !== '#', `${from}: link goes nowhere`);
  if (link.startsWith('#') || link.includes('${')) return;

  const [path, query = ''] = link.split('#')[0].split('?');
  const drill = new URLSearchParams(query).get('drill');
  if (drill) assert(DRILL_CONFIGS.has(drill as never), `${from}: unknown drill ${drill}`);
  if (APP_ROUTES.includes(path)) return;

  const relative = path.startsWith('/') ? path.slice(1) : join(dirname(from).replace(/^public\/?/, ''), path);
  // serve.py looks in the project root first (for dist/), then in public/
  assert(existsSync(relative) || existsSync(join('public', relative)), `${from}: missing ${link}`);
}

// Both intro paths use the same scramble for the printed moves, cube and sticker pairs.
const intro = readFileSync('public/intro.html', 'utf8');
assert(!intro.includes('See the swaps happen') && !intro.includes('data-intro-swaps') && !intro.includes('Play either scramble'),
  'Lesson 1 must omit the redundant swap viewer');
const paths = intro.split('<section>').filter(section => section.includes('data-cube3d'));
assert(paths.length === 2, 'Lesson 1 needs both edge examples');
const palette: Record<string, string> = { U: '#FFFFFF', F: '#43A047', R: '#E53935', D: '#FFD700', L: '#FF6F00' };
function checkIntroPath(section: string, targets: string, indices: number[]): void {
  const scramble = section.match(/<code>([^<]+)<\/code>/)?.[1];
  const view = section.match(/data-cube3d data-cube="([^"]+)"/)?.[1];
  assert(view && view === scramble, 'Lesson 1 cube must match the scramble');
  const start = applyMovesToFacelets(SOLVED_FACELETS, words(scramble));
  assertLeft(start, indices.length / 2, 0, 'Lesson 1 scramble');
  if (indices.length === 10) {
    assert(start[5] === 'U' && start[10] === 'R', 'The five-edge example must leave top-right solved');
  }
  const stickers = [...section.matchAll(/class="color-square [^"]+" style="background-color: (#[0-9A-F]+)"/g)];
  assert(stickers.map(match => match[1]).join() === indices.map(i => palette[start[i]]).join(),
    'Lesson 1 color pairs must follow the scrambled edges');
  assert(applyLetters(start, [...targets]) === SOLVED_FACELETS, 'Lesson 1 swaps must solve the whole cube');
}
checkIntroPath(paths[0], 'cj', [5, 10, 7, 19, 23, 12]);
checkIntroPath(paths[1], 'cjvkdc', [7, 19, 23, 12, 32, 16, 25, 28, 3, 37]);

// Replay the printed scramble and both setup/swap/undo sequences.
const turns = [...intro.matchAll(/<code data-walk-moves>([^<]+)<\/code>/g)].map(match => match[1]);
assert(turns.length === 7 && turns[0] === paths[0].match(/<code>([^<]+)</)?.[1], 'Repeat the first scramble');
assert(turns[2] === turns[5], 'Use the same edge swap both times');
let walk = SOLVED_FACELETS;
const expectedEdges = ['UF UL', 'UF FR', 'FR UF', 'FR UL', 'FR UR', 'UR FR', 'UR UL'];
turns.forEach((moves, index) => {
  walk = applyMovesToFacelets(walk, words(moves));
  assert(walk[5] + walk[10] + ' ' + walk[3] + walk[37] === expectedEdges[index], 'Check edge positions after ' + moves);
  if (index === 3) assert(walk === applyLetter(applyMovesToFacelets(SOLVED_FACELETS, words(turns[0])), 'c'), 'First swap must solve top-front');
});
assert(walk === SOLVED_FACELETS, 'Lesson 1 walkthrough must solve the entire cube');

const examples: string[] = [];
const setupLetters = new Map<string, string[]>();

for (const page of pages) {
  const html = readFileSync(page, 'utf8');
  html.split('<section').filter(section => checkExample(page, section)).forEach(() => examples.push(page));
  setupLetters.set(page, checkSetupRows(page, html));
  // href="#" is fine when a script handles the click (data-route or id)
  const scripted = html.replace(/<a\b[^>]*\s(?:data-route|id)=[^>]*>/g, tag => tag.replace('href="#"', ''));
  for (const [, link] of scripted.matchAll(/(?:href|src)="([^"]*)"/g)) checkLink(page, link);
  for (const [link] of html.matchAll(new RegExp(`${SITE}[^"'<\\s)]*`, 'g'))) checkLink(page, link);
}

for (const link of [...TUTORIAL_GUIDES.map(g => g.href), ...[...DRILL_CONFIGS.values()].map(c => c.lessonUrl)]) {
  checkLink('public/index.html', link);
}
for (const [, link] of readFileSync('public/sitemap.xml', 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)) {
  checkLink('public/sitemap.xml', link);
}

assert(examples.length >= 6, `expected worked examples, found ${examples.length}`);
assert(existsSync('public/try-blind-solve.html'), 'missing try-blind-solve.html redirect');
assert(readFileSync('public/try-blind-solve.html', 'utf8').includes('/intro.html'), 'try-blind-solve.html should redirect to lesson 1');
assert(existsSync('public/onboarding.html'), 'missing onboarding.html redirect');
assert(readFileSync('public/onboarding.html', 'utf8').includes('/intro.html'), 'onboarding.html should redirect to lesson 1');
assert(existsSync('public/ga-init.js'), 'missing ga-init.js');
assert(readFileSync('public/ga-init.js', 'utf8').includes('localhost'), 'ga-init.js should skip localhost');
for (const guide of TUTORIAL_GUIDES) {
  assert(guide.href.startsWith('/'), `tutorial href must be root-relative: ${guide.href}`);
}
assert(existsSync('public/guides/parity.html'), 'missing parity.html');
assert(existsSync('public/guides/practice-and-troubleshooting.html'), 'missing practice-and-troubleshooting.html');
const sitemap = readFileSync('public/sitemap.xml', 'utf8');
assert(!sitemap.includes('/try-blind-solve.html'), 'sitemap should not list the dropped lesson');
assert(sitemap.includes('<loc>https://blindfoldcubing.com/tutorials</loc>'), 'missing canonical tutorial index');
assert(!sitemap.includes('/tutorials.html'), 'do not list tutorial redirect');
const fallback = readFileSync('public/index.html', 'utf8').split('id="tutorials-guides-grid"')[1].split('</div>')[0];
for (const guide of TUTORIAL_GUIDES) assert(fallback.includes('href="' + guide.href + '"'), 'missing fallback: ' + guide.href);
for (const spa of ['/drill', '/stats', '/playground']) {
  assert(!sitemap.includes(`<loc>https://blindfoldcubing.com${spa}</loc>`), `sitemap should not list SPA route ${spa}`);
}
const titles = pages.map(page => {
  const html = readFileSync(page, 'utf8');
  assert(!html.includes('index.html?route='), `${page}: still uses index.html?route=`);
  const og = [...html.matchAll(/property="og:image"[^>]*content="([^"]+)"/g), ...html.matchAll(/content="([^"]+)"[^>]*property="og:image"/g)];
  const twitter = [...html.matchAll(/name="twitter:image"[^>]*content="([^"]+)"/g), ...html.matchAll(/content="([^"]+)"[^>]*name="twitter:image"/g)];
  for (const [, url] of [...og, ...twitter]) {
    assert(/\.(jpg|jpeg|png)$/i.test(url), `${page}: share image must be raster (${url})`);
    const file = url.replace('https://blindfoldcubing.com/', 'public/');
    assert(existsSync(file) || existsSync(join('public', url.split('/').pop() ?? '')), `${page}: missing share image ${url}`);
  }
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1] ?? '';
  return { page, title };
});
const titled = titles.filter(item => item.title);
const unique = new Set(titled.map(item => item.title));
assert(unique.size === titled.length, 'page titles must be unique');

assert(readFileSync('public/sitemap.xml', 'utf8').includes('/guides/parity.html'), 'sitemap missing parity page');
assert(readFileSync('public/sitemap.xml', 'utf8').includes('/guides/practice-and-troubleshooting.html'), 'sitemap missing practice page');
for (const path of [
  '/practice/speffz-trainer.html',
  '/practice/letter-pairs.html',
  '/practice/edge-tracing.html',
  '/guides/gear.html',
  '/about.html'
]) {
  assert(readFileSync('public/sitemap.xml', 'utf8').includes(path), `sitemap missing ${path}`);
  assert(existsSync(join('public', path.slice(1))), `missing ${path}`);
}
assert(readFileSync('public/sitemap.xml', 'utf8').includes('<lastmod>2026-12-27</lastmod>'), 'sitemap missing about lastmod');
assert(existsSync('public/favicon.ico'), 'missing /favicon.ico');
assert(existsSync('public/media/favicon-32.png'), 'missing 32x32 favicon');
assert(existsSync('public/media/apple-touch-icon.png'), 'missing apple-touch-icon');
assert(!readFileSync('public/index.html', 'utf8').includes('cdn.tailwindcss.com'), 'homepage still loads Tailwind Play CDN');
assert(existsSync('public/tailwind.css'), 'missing compiled tailwind.css');

const stripTags = (html: string): string => html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
const mandatedLandingDescriptions = new Map([
  ['public/lettering-system.html', 'Learn the Speffz lettering scheme with interactive edge and corner maps. Find each sticker from A to X, identify the buffers and try a free five-sticker quiz.'],
  ['public/practice/speffz-trainer.html', 'Use the free Speffz trainer to practice edge and corner letters in your browser. Choose a drill or print the lettering sheet for reference.'],
  ['public/guides/speffz-notation.html', 'Print the Speffz lettering chart for a 3×3 cube. Keep edge and corner letters, buffers, setup moves and Old Pochmann algorithms together on one sheet.']
]);
for (const page of pages) {
  const html = readFileSync(page, 'utf8');
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';
  const mandated = mandatedLandingDescriptions.get(page);
  if (mandated) {
    assert(description === mandated, `${page}: expected the organic landing description`);
    continue;
  }
  assert(description.length <= 155, `${page}: meta description is ${description.length} chars`);
}
for (const lesson of [
  'public/guides/tracing-edges.html',
  'public/guides/tracing-corners.html',
  'public/guides/improve-visualization-memory.html',
  'public/guides/solving-edges.html',
  'public/guides/solving-corners.html',
  'public/guides/parity.html',
  'public/guides/first-blind-solve.html',
  'public/guides/practice-and-troubleshooting.html'
]) {
  const html = readFileSync(lesson, 'utf8');
  assert(html.includes('"@type": "Article"'), `${lesson}: missing Article JSON-LD`);
  assert(html.includes('"@type": "BreadcrumbList"'), `${lesson}: missing BreadcrumbList JSON-LD`);
}
for (const practice of [
  'public/practice/edge-tracing.html',
  'public/practice/letter-pairs.html',
  'public/practice/speffz-trainer.html'
]) {
  const words = stripTags(readFileSync(practice, 'utf8')).split(/\s+/).filter(Boolean);
  assert(words.length >= 250, `${practice}: thin content (${words.length} words)`);
}

const evenScramble = readFileSync('public/guides/solving-edges.html', 'utf8');
const oddScramble = readFileSync('public/guides/parity.html', 'utf8');
const evenEdges = words(evenScramble.match(/<code class="memo-edges">([^<]*)</)?.[1]);
const evenCorners = words(evenScramble.match(/<code class="memo-corners">([^<]*)</)?.[1]);
const oddEdges = words(oddScramble.match(/<code class="memo-edges">([^<]*)</)?.[1]);
const oddCorners = words(oddScramble.match(/<code class="memo-corners">([^<]*)</)?.[1]);
assert(evenEdges.length % 2 === 0 && evenCorners.length % 2 === 0, 'no-parity example must have even letter counts');
assert(oddEdges.length % 2 === 1 && oddCorners.length % 2 === 1, 'parity example must have odd letter counts');
assert(evenScramble.includes('data-example-scramble="F R2 B\' D2 F\' B"'), 'lesson 6 missing the no-parity scramble');
assert(readFileSync('public/guides/solving-corners.html', 'utf8').includes('data-example-scramble="F R2 B\' D2 F\' B"'), 'lesson 7 missing the no-parity scramble');
assert(evenScramble.includes('data-example-letters="v v"'), 'lesson 6 missing the letter-built practice case');
assert(readFileSync('public/guides/solving-corners.html', 'utf8').includes('data-example-letters="K N"'), 'lesson 7 missing the letter-built practice case');
for (const page of ['public/guides/solving-edges.html', 'public/guides/solving-corners.html']) {
  const html = readFileSync(page, 'utf8');
  assert(!/<figure[^>]*(data-cube|data-facelets)/.test(html), `${page}: still uses a flat cube figure`);
  assert(html.includes('data-setup-explorer'), `${page}: missing the setup explorer`);
}
const practiceWidgets = ['data-setup-map', 'data-setup-builder', 'data-execution'];
const playgroundPage = readFileSync('public/index.html', 'utf8');
for (const widget of practiceWidgets) assert(playgroundPage.includes(`${widget}="edges"`), `playground missing ${widget} for edges`);
assert(playgroundPage.includes('id="edge-setups"') && playgroundPage.includes('id="swap-moves"'), 'playground lost a section Lesson 6 links to');
const cornerLesson = readFileSync('public/guides/solving-corners.html', 'utf8');
assert(cornerLesson.includes('data-setup-map') && cornerLesson.includes('data-setup-builder'), 'lesson 7 missing a setup widget');
const edgeLesson = readFileSync('public/guides/solving-edges.html', 'utf8');
assert(edgeLesson.includes('data-guided-execution="edges"'), 'lesson 6 missing the guided execution cube');
assert(edgeLesson.includes('id="setup-swap-undo"') && edgeLesson.includes('id="move-notation"') && edgeLesson.includes('id="corner-effect"'), 'lesson 6 lost a Lesson 1 link id');
assert(!edgeLesson.includes('Step through the path on a 3D cube'), 'lesson 6 still steps the Lesson 1 path with the old widget');

const allowedEdgeFaces = new Set(['L', 'D', 'Lw', 'Dw']);
const allowedCornerFaces = new Set(['R', 'F', 'D']);
function setupFaces(setup: string): string[] {
  return setup.split(' ').filter(Boolean).map(move => move.replace(/['2]/g, ''));
}
for (const page of ['public/guides/solving-edges.html', 'public/guides/solving-corners.html', 'public/guides/speffz-notation.html']) {
  const html = readFileSync(page, 'utf8');
  for (const [, letter, setupCell] of html.matchAll(/<tr data-letter="(\w)">.*?<td class="setup">(.*?)<\/td>/g)) {
    const setup = setupCell === 'none' ? '' : setupCell.replace(/<\/?code>/g, '');
    const allowed = letter === letter.toLowerCase() ? allowedEdgeFaces : allowedCornerFaces;
    assert(setupFaces(setup).every(face => allowed.has(face)), `${page}: setup for ${letter} uses a forbidden face`);
  }
}

const allLetters = [...EDGE_LETTERS, ...CORNER_LETTERS].sort().join();
// Edge setups are listed in the playground, corner setups in the playground and Lesson 7.
const engineSetups = new MoveApplier();
const playgroundTable = { ...edgeSetupMoves, ...cornerSetupMoves };
for (const letter of [...EDGE_LETTERS, ...CORNER_LETTERS]) {
  const table = letter === letter.toLowerCase() ? engineSetups.setupMoves : engineSetups.cornerSetupMoves;
  assert(playgroundTable[letter] === (table.get(letter) ?? ''), `playground: wrong setup for ${letter}`);
}
const lessonSevenSetups = setupLetters.get('public/guides/solving-corners.html') ?? [];
assert([...lessonSevenSetups].sort().join() === [...CORNER_LETTERS].sort().join(), 'lesson 7 should list every corner setup');
for (const shown of [setupLetters.get('public/guides/speffz-notation.html') ?? []]) {
  assert([...shown].sort().join() === allLetters, `expected all 43 setups, got ${shown.length}`);
}

// Lesson 10 names these outcomes. Count pieces, not stickers: inspectPieces lists every sticker of a piece.
const COURSE_SCRAMBLE = words("F R2 B D' F' B'");
const COURSE_EDGES = words('v h x p c n c');
const COURSE_CORNERS = words('K N C S D O D');

function misplacedPieces(facelets: string, pieceType: 'edge' | 'corner'): number {
  const stickers = pieceType === 'edge' ? 2 : 3;
  const inspection = inspectPieces(faceletsToCubeState(facelets), pieceType);
  // inspectPieces lists every sticker, including the buffer; EDGE_LETTERS leaves the buffer out
  return (24 - inspection.inPosition.length) / stickers;
}

function turnedPieces(facelets: string, pieceType: 'edge' | 'corner'): number {
  const stickers = pieceType === 'edge' ? 2 : 3;
  return inspectPieces(faceletsToCubeState(facelets), pieceType).wrongOrientation.length / stickers;
}

function executeMemo(edges: string[], doParity: boolean, corners: string[]): string {
  let state = applyLetters(applyMovesToFacelets(SOLVED_FACELETS, COURSE_SCRAMBLE), edges);
  if (doParity) state = applyMovesToFacelets(state, words(PARITY_ALGORITHM));
  return applyLetters(state, corners);
}

function assertLeft(facelets: string, edges: number, corners: number, message: string): void {
  assert(misplacedPieces(facelets, 'edge') === edges, `${message}: expected ${edges} edges out of place`);
  assert(misplacedPieces(facelets, 'corner') === corners, `${message}: expected ${corners} corners out of place`);
  assert(turnedPieces(facelets, 'edge') === 0 && turnedPieces(facelets, 'corner') === 0, `${message}: unexpected twist or flip`);
}

assertLeft(executeMemo(COURSE_EDGES, true, COURSE_CORNERS), 0, 0, 'correct memo');
assertLeft(executeMemo(COURSE_EDGES, false, COURSE_CORNERS), 2, 2, 'parity forgotten');
assertLeft(applyMovesToFacelets(SOLVED_FACELETS, words(PARITY_ALGORITHM)), 2, 2, 'parity on an even memo');

for (let i = 0; i < COURSE_EDGES.length; i++) {
  assertLeft(executeMemo(COURSE_EDGES.filter((_, j) => j !== i), true, COURSE_CORNERS), 2, 2, `skipped edge letter ${i}`);
  assertLeft(executeMemo(COURSE_EDGES.flatMap((letter, j) => j === i ? [letter, letter] : [letter]), true, COURSE_CORNERS), 2, 2, `edge letter ${i} done twice`);
}
for (let i = 0; i < COURSE_CORNERS.length; i++) {
  assertLeft(executeMemo(COURSE_EDGES, true, COURSE_CORNERS.filter((_, j) => j !== i)), 2, 2, `skipped corner letter ${i}`);
  assertLeft(executeMemo(COURSE_EDGES, true, COURSE_CORNERS.flatMap((letter, j) => j === i ? [letter, letter] : [letter])), 2, 2, `corner letter ${i} done twice`);
}

// Missing the two-edge cycle drops the count from 7 to 4, so parity is not done either.
assertLeft(executeMemo(COURSE_EDGES.slice(0, 4), false, COURSE_CORNERS), 4, 0, 'missed edge cycle c n c');
assertLeft(executeMemo(COURSE_EDGES, true, COURSE_CORNERS.slice(0, 4)), 2, 2, 'missed corner cycle D O D');

for (let i = 0; i < COURSE_EDGES.length - 1; i++) {
  const swapped = [...COURSE_EDGES];
  [swapped[i], swapped[i + 1]] = [swapped[i + 1], swapped[i]];
  assertLeft(executeMemo(swapped, true, COURSE_CORNERS), 3, 0, `edge letters ${i} and ${i + 1} in the wrong order`);
}
assertLeft(executeMemo(['j', ...COURSE_EDGES.slice(1)], true, COURSE_CORNERS), 3, 0, 'edge letter v done as j');
assertLeft(executeMemo([...COURSE_EDGES, ...'a k f a'.split(' ')], true, COURSE_CORNERS), 3, 0, 'three-edge cycle left untraced');
for (let i = 0; i < COURSE_CORNERS.length - 1; i++) {
  const swapped = [...COURSE_CORNERS];
  [swapped[i], swapped[i + 1]] = [swapped[i + 1], swapped[i]];
  assertLeft(executeMemo(COURSE_EDGES, true, swapped), 0, 3, `corner letters ${i} and ${i + 1} in the wrong order`);
}
assertLeft(executeMemo(COURSE_EDGES, true, ['B', ...COURSE_CORNERS.slice(1)]), 0, 3, 'corner letter K done as B');

// The same mistakes on random memos, with odd and even edge counts. Seeded so a failure can be repeated.
let seed = 21;
function randomBelow(limit: number): number {
  seed = (seed * 48271) % 2147483647;
  return seed % limit;
}

/** Random letters, each on a different piece. Both letters of a piece leave the same pieces in position. */
function lettersOnDifferentPieces(pool: string[], pieceType: 'edge' | 'corner', count: number): string[] {
  const letters = [...pool];
  const usedPieces = new Set<string>();
  const picked: string[] = [];
  while (picked.length < count) {
    const [letter] = letters.splice(randomBelow(letters.length), 1);
    const piece = inspectPieces(faceletsToCubeState(applyLetter(SOLVED_FACELETS, letter)), pieceType).inPosition.join();
    if (usedPieces.has(piece)) continue;
    usedPieces.add(piece);
    picked.push(letter);
  }
  return picked;
}

const without = (letters: string[], index: number): string[] => letters.filter((_, i) => i !== index);
const doubled = (letters: string[], index: number): string[] => letters.flatMap((letter, i) => i === index ? [letter, letter] : [letter]);
const isOdd = (letters: string[]): boolean => letters.length % 2 === 1;

function solveFrom(start: string, edges: string[], doParity: boolean, corners: string[]): string {
  const afterEdges = applyLetters(start, edges);
  return applyLetters(doParity ? applyMovesToFacelets(afterEdges, words(PARITY_ALGORITHM)) : afterEdges, corners);
}

const ROUNDS = 40;
for (const firstCycleLength of [4, 5]) {
  const traceMistakes = { four: 0, three: 0, other: 0 };
  for (let round = 0; round < ROUNDS; round++) {
    const e = lettersOnDifferentPieces(EDGE_LETTERS, 'edge', firstCycleLength + 2);
    const c = lettersOnDifferentPieces(CORNER_LETTERS, 'corner', firstCycleLength);
    const firstEdges = e.slice(2);
    const firstCorners = c.slice(2);
    const edges = [...firstEdges, e[0], e[1], e[0]];
    const corners = [...firstCorners, c[0], c[1], c[0]];
    const parity = isOdd(edges);
    // Every letter and the parity algorithm undo themselves, so the reversed solve builds the scramble
    const beforeCorners = applyLetters(SOLVED_FACELETS, [...corners].reverse());
    const start = applyLetters(parity ? applyMovesToFacelets(beforeCorners, words(PARITY_ALGORITHM)) : beforeCorners, [...edges].reverse());
    const name = `${edges.join('')} ${corners.join('')}`;
    const edgeIndex = randomBelow(edges.length);
    const cornerIndex = randomBelow(corners.length);

    assertLeft(solveFrom(start, edges, parity, corners), 0, 0, `${name}: correct memo`);
    assertLeft(solveFrom(start, edges, !parity, corners), 2, 2, `${name}: wrong parity decision`);
    assertLeft(solveFrom(start, edges, parity, firstCorners), 2, 2, `${name}: missed cycle of two corners`);
    assertLeft(solveFrom(start, edges, parity, without(corners, cornerIndex)), 2, 2, `${name}: skipped corner letter`);
    assertLeft(solveFrom(start, edges, parity, doubled(corners, cornerIndex)), 2, 2, `${name}: repeated corner letter`);
    assertLeft(solveFrom(start, without(edges, edgeIndex), parity, corners), 2, 2, `${name}: edge letter skipped in execution`);
    assertLeft(solveFrom(start, doubled(edges, edgeIndex), parity, corners), 2, 2, `${name}: edge letter repeated in execution`);

    // Mistakes made while tracing also change the count, so parity is decided wrongly
    for (const traced of [firstEdges, without(edges, edgeIndex), doubled(edges, edgeIndex)]) {
      const left = solveFrom(start, traced, isOdd(traced), corners);
      assert(misplacedPieces(left, 'corner') === 0 && turnedPieces(left, 'corner') === 0, `${name}: edge tracing mistake moved corners`);
      const misplaced = misplacedPieces(left, 'edge');
      if (misplaced === 4) traceMistakes.four++;
      else if (misplaced === 3) traceMistakes.three++;
      else traceMistakes.other++;
    }
  }
  const { four, three, other } = traceMistakes;
  assert(four > three && three > other && other <= ROUNDS * 3 * 0.1, `edge tracing mistakes: ${JSON.stringify(traceMistakes)}`);
}

const memorization = readFileSync('public/guides/improve-visualization-memory.html', 'utf8');
const personItemRows = [...memorization.matchAll(/<tr data-letter="([A-Z])"><td>\1<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g)];
assert(personItemRows.length === 26, `expected 26 person-and-item rows, found ${personItemRows.length}`);
const personItemLetters = personItemRows.map(([, letter]) => letter);
assert(new Set(personItemLetters).size === 26, 'person-and-item letters must be unique');
assert(personItemLetters.join('') === 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'person-and-item list must cover A-Z');
for (const [, letter, person, item] of personItemRows) {
  assert(person[0] === letter, `${letter}: person "${person}" must start with ${letter}`);
  assert(item[0] === letter, `${letter}: item "${item}" must start with ${letter}`);
}
assert('ABCDEFGHIJKLMNOPQRSTUVWX'.split('').every(letter => personItemLetters.includes(letter)), 'person-and-item list must cover cube letters A-X');
assert(memorization.includes('Inventor') && memorization.includes('Ice cream') && memorization.includes('Opera singer') && memorization.includes('Octopus'), 'I and O rows must be present');

console.log('Course page tests passed');

