import { DrillType } from '../types.js';
import type { DailyPlanStep } from './daily-plan.js';
import { validatedDrillCount } from './drill-count.js';
import { getDrillConfig, isSmartCubeDrill } from '../config/drill-config.js';
import { formatDrillName } from '../utils/drill-name-formatter.js';

export const DRILL_GROUPS = [
  { title: 'Letter recognition', icon: 'grid_on', description: 'Learn the Speffz letters', drills: [DrillType.EDGE_NOTATION_DRILL, DrillType.CORNER_NOTATION_DRILL] },
  { title: 'Tracing', icon: 'route', description: 'Follow cycles around the cube', drills: [DrillType.EDGE_TRACING_DRILL, DrillType.CORNER_TRACING_DRILL] },
  { title: 'Memorization', icon: 'psychology', description: 'Build images, stories and recall', drills: [DrillType.FLASH_PAIRS, DrillType.EDGE_MEMORIZATION, DrillType.CORNER_MEMORIZATION] },
  { title: 'Smart cube', icon: 'bluetooth', description: 'Optional · Bluetooth cube required', drills: [DrillType.ALGORITHM_DRILL, DrillType.LETTER_EXECUTION, DrillType.BLIND_SEQUENCE] }
] as const;

export type DrillView = 'catalog' | 'setup' | 'review' | 'solve' | 'plan' | 'daily';

export const DAILY_DRILL_HREF = '/drill?activity=daily-drill';

// Only reconstruct known internal destinations. No account, plan or lesson IDs in the link.
export function dailyDrillChoice(steps: readonly DailyPlanStep[]) {
  for (const step of steps) {
    if (step.status !== 'pending' || !step.href.startsWith('/drill?')) continue;
    const params = new URLSearchParams(step.href.slice(7));
    const review = params.get('review');
    if (step.kind === 'review' && (review === 'edge' || review === 'corner')) {
      return { label: step.label, minutes: step.minutes, href: '/drill?review=' + review, kind: step.kind };
    }
    if (step.kind !== 'drill' && step.kind !== 'correction') continue;
    const drill = params.get('drill') as DrillType;
    if (!getDrillConfig(drill) || isSmartCubeDrill(drill)) continue;
    const count = params.has('count') ? '&count=' + validatedDrillCount(drill, params.get('count')) : '';
    return { label: step.label, minutes: step.minutes, href: drillHref(drill) + count, kind: step.kind };
  }
  return { label: 'Five edge stickers', minutes: 2, href: drillHref(DrillType.EDGE_NOTATION_DRILL) + '&count=5', kind: 'drill' };
}

export const PLAN_HREF = '/drill?activity=daily-plan';

export function planActionLabel(step: { href: string; kind: string; label: string }): string {
  const url = new URL(step.href, 'https://blindfoldcubing.com');
  if (url.pathname === '/drill') {
    if (url.searchParams.get('activity') === 'blindfold-solve') return 'Open solve practice';
    if (url.searchParams.has('review')) return 'Start sticker review';
    if (url.searchParams.has('drill')) return 'Set up drill';
    return 'Choose a drill';
  }
  if (url.pathname === '/intro.html') return 'Open Lesson 1';
  if (step.kind === 'lesson') {
    const lesson = step.label.match(/Lesson \d+/i)?.[0];
    return lesson ? 'Open ' + lesson : 'Open lesson';
  }
  return 'Open guide';
}

export function drillHref(drill: DrillType): string {
  return '/drill?drill=' + encodeURIComponent(drill);
}

export function catalogDrillLabel(drill: DrillType): string {
  switch (drill) {
    case DrillType.ALGORITHM_DRILL:
      return 'Algorithms';
    case DrillType.LETTER_EXECUTION:
      return 'Letter Execution';
    case DrillType.BLIND_SEQUENCE:
      return 'Blind Sequence';
    case DrillType.FLASH_PAIRS:
    case DrillType.EDGE_NOTATION_DRILL:
    case DrillType.CORNER_NOTATION_DRILL:
    case DrillType.EDGE_TRACING_DRILL:
    case DrillType.CORNER_TRACING_DRILL:
    case DrillType.EDGE_MEMORIZATION:
    case DrillType.CORNER_MEMORIZATION:
      return formatDrillName(drill);
    default: {
      const unexpected: never = drill;
      return unexpected;
    }
  }
}

export function homePracticeActionLabel(choice: { kind: string }): string {
  return choice.kind === 'review' ? 'Start sticker review' : 'Start daily drill';
}

export function dailyPreviewActionLabel(choice: { kind: string }): string {
  return choice.kind === 'review' ? 'Start sticker review' : 'Start';
}

export type RecommendedPracticeStart =
  | { kind: 'drill'; drill: DrillType; count: number; href: string }
  | { kind: 'review'; review: 'edge' | 'corner'; href: string }
  | { kind: 'setup'; drill: DrillType; href: string }
  | { kind: 'unsupported'; href: string };

export function recommendedPracticeStart(href: string): RecommendedPracticeStart {
  const url = new URL(href, 'https://blindfoldcubing.com');
  if (url.pathname.replace(/\/+$/, '') !== '/drill') return { kind: 'unsupported', href };
  const review = url.searchParams.get('review');
  if (review === 'edge' || review === 'corner') {
    return { kind: 'review', review, href: '/drill?review=' + review };
  }
  const drill = url.searchParams.get('drill') as DrillType | null;
  if (!drill || !getDrillConfig(drill)) return { kind: 'unsupported', href };
  const count = url.searchParams.has('count') ? '&count=' + validatedDrillCount(drill, url.searchParams.get('count')) : '';
  const resolved = drillHref(drill) + count;
  if (isSmartCubeDrill(drill)) return { kind: 'setup', drill, href: resolved };
  return { kind: 'drill', drill, count: validatedDrillCount(drill, url.searchParams.get('count')), href: resolved };
}

export function drillView(search: string): DrillView {
  const params = new URLSearchParams(search);
  if (params.get('activity') === 'blindfold-solve') return 'solve';
  if (params.get('activity') === 'sticker-review' || ['edge', 'corner'].includes(params.get('review') ?? '')) return 'review';
  if (params.get('activity') === 'daily-drill' && !params.has('drill')) return 'daily';
  if (params.get('activity') === 'daily-plan' && !params.has('drill')) return 'plan';
  const drill = params.get('drill') as DrillType | null;
  return drill && getDrillConfig(drill) ? 'setup' : 'catalog';
}

export function showCatalogRecommendation(path: string, search: string): boolean {
  return path.replace(/\/+$/, '') === '/drill' && drillView(search) === 'catalog';
}
