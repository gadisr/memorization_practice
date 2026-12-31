/**
 * Organic landing destinations. A start happens only after an explicit click.
 * Paste, reload, Back and crawlers keep the setup or lesson page.
 */

import { DrillType } from '../types.js';
import { FIVE_STICKER_HREF } from './home-variant.js';

export const LANDING_PRACTICE_START_KEY = 'bld_landing_practice_start_v1';
export const SEO_SNIPPET_COMMIT = '73551a964c62f96b470f2e068450176c60c896fe';

export const LANDING_SNIPPETS = [
  {
    path: '/lettering-system.html',
    title: 'Speffz Lettering Scheme | Interactive 3×3 Cube Maps',
    description: 'Learn the Speffz lettering scheme with interactive edge and corner maps. Find each sticker from A to X, identify the buffers and try a free five-sticker quiz.'
  },
  {
    path: '/practice/speffz-trainer.html',
    title: 'Speffz Trainer | Free Edge and Corner Drills for 3BLD',
    description: 'Use the free Speffz trainer to practice edge and corner letters in your browser. Choose a drill or print the lettering sheet for reference.'
  },
  {
    path: '/guides/speffz-notation.html',
    title: 'Speffz Lettering Chart | Free Printable Cheat Sheet',
    description: 'Print the Speffz lettering chart for a 3×3 cube. Keep edge and corner letters, buffers, setup moves and Old Pochmann algorithms together on one sheet.'
  }
] as const;

export interface LandingPractice {
  path: string;
  href: string;
  fiveSticker: boolean;
  immediate: boolean;
}

const LANDINGS: readonly LandingPractice[] = [
  { path: '/lettering-system.html', href: FIVE_STICKER_HREF, fiveSticker: true, immediate: true },
  { path: '/guides/speffz-notation.html', href: FIVE_STICKER_HREF, fiveSticker: true, immediate: true },
  { path: '/practice/speffz-trainer.html', href: FIVE_STICKER_HREF, fiveSticker: true, immediate: true },
  { path: '/guides/parity.html', href: '/guides/parity.html#parity-decision', fiveSticker: false, immediate: false },
  { path: '/guides/improve-visualization-memory.html', href: '/drill?drill=' + DrillType.FLASH_PAIRS + '&count=3', fiveSticker: false, immediate: true },
  { path: '/practice/letter-pairs.html', href: '/drill?drill=' + DrillType.FLASH_PAIRS + '&count=5', fiveSticker: false, immediate: true },
  { path: '/guides/tracing-edges.html', href: '/drill?drill=' + DrillType.EDGE_TRACING_DRILL + '&count=1', fiveSticker: false, immediate: true },
  { path: '/practice/edge-tracing.html', href: '/drill?drill=' + DrillType.EDGE_TRACING_DRILL + '&count=1', fiveSticker: false, immediate: true }
];

export interface LandingStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function browserSession(): LandingStore {
  return {
    getItem: key => {
      try { return sessionStorage.getItem(key); } catch { return null; }
    },
    setItem: (key, value) => {
      try { sessionStorage.setItem(key, value); } catch { /* a pasted URL still opens setup */ }
    },
    removeItem: key => {
      try { sessionStorage.removeItem(key); } catch { /* ignore */ }
    }
  };
}

function normalizePath(pathname: string): string {
  const path = pathname.replace(/\/+$/, '') || '/';
  return path === '/public/lettering-system.html' ? '/lettering-system.html' : path;
}

export function landingPracticeForPath(pathname: string): LandingPractice | null {
  const path = normalizePath(pathname);
  return LANDINGS.find(item => item.path === path) ?? null;
}

export function markLandingPracticeStart(href: string, store: LandingStore = browserSession()): void {
  if (!href.startsWith('/drill?')) return;
  store.setItem(LANDING_PRACTICE_START_KEY, href);
}

export function consumeLandingPracticeStart(
  store: LandingStore = browserSession(),
  pathname = typeof window === 'undefined' ? '' : window.location.pathname,
  search = typeof window === 'undefined' ? '' : window.location.search
): string | null {
  const href = store.getItem(LANDING_PRACTICE_START_KEY);
  store.removeItem(LANDING_PRACTICE_START_KEY);
  if (!href) return null;
  return matchesDrillHref(pathname, search, href) ? href : null;
}

function matchesDrillHref(pathname: string, search: string, href: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path !== '/drill') return false;
  const expected = new URL(href, 'https://blindfoldcubing.com');
  const actual = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  for (const key of ['drill', 'count'] as const) {
    if ((expected.searchParams.get(key) ?? '') !== (actual.get(key) ?? '')) return false;
  }
  return Boolean(expected.searchParams.get('drill'));
}

export function bindLandingPracticeClicks(root: ParentNode = document): void {
  root.querySelectorAll<HTMLAnchorElement>('[data-landing-start]').forEach(link => {
    link.addEventListener('click', () => {
      const href = link.getAttribute('data-landing-start') || link.getAttribute('href') || '';
      markLandingPracticeStart(href);
    });
  });
}
