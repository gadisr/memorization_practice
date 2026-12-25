// Checks the static pages: worked examples solve the cube, setup tables match the engine, and links exist

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DRILL_CONFIGS } from '../config/drill-config.js';
import { applyMovesToFacelets, faceletsToCubeState, SOLVED_FACELETS } from '../services/cube-facelets.js';
import { applyLetter, CORNER_LETTERS, EDGE_LETTERS } from '../services/execution-tracker.js';
import { MoveApplier, PARITY_ALGORITHM } from '../services/move-applier.js';
import { inspectPieces } from '../services/tracing-grader.js';
import { TUTORIAL_GUIDES } from '../ui/tutorials-renderer.js';

const SITE = 'https://blindfoldcubing.com';
const APP_ROUTES = ['/', '/tutorials', '/drill', '/stats', '/playground', '/login', '/register'];

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

const pages = ['public', 'public/guides'].flatMap(dir =>
  readdirSync(dir).filter(name => name.endsWith('.html')).map(name => join(dir, name))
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
assert(existsSync('public/try-blind-solve.html'), 'missing try-blind-solve.html');
assert(existsSync('public/guides/practice-and-troubleshooting.html'), 'missing practice-and-troubleshooting.html');
assert(readFileSync('public/sitemap.xml', 'utf8').includes('/try-blind-solve.html'), 'sitemap missing try-blind-solve.html');
assert(readFileSync('public/sitemap.xml', 'utf8').includes('/guides/practice-and-troubleshooting.html'), 'sitemap missing practice page');

const allLetters = [...EDGE_LETTERS, ...CORNER_LETTERS].sort().join();
const lessonSetups = ['public/guides/solving-edges.html', 'public/guides/solving-corners.html']
  .flatMap(page => setupLetters.get(page) ?? []);
for (const shown of [lessonSetups, setupLetters.get('public/guides/speffz-notation.html') ?? []]) {
  assert([...shown].sort().join() === allLetters, `expected all 43 setups, got ${shown.length}`);
}

console.log('Course page tests passed');
