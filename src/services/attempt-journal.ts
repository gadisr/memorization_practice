/**
 * Attempt journal rules: recovery hypotheses, independent attempts and the optional consistency view.
 * Hypotheses follow Lesson 10. They are possible causes, not diagnoses.
 */

export const HISTORY_LIMIT = 8;
export const CONSISTENCY_SAMPLE = 10;
export const CONSISTENCY_GOAL = '3 successful solves in 5 attempts';
export const BLINDFOLD_SOLVE_ACTIVITY = 'blindfold-solve';
export const BLINDFOLD_SOLVE_HREF = '/drill?activity=blindfold-solve';
export const MAX_ATTEMPT_SECONDS = 86400;
export const MAX_ATTEMPT_COMMENT = 500;

export type AttemptMode = 'guided' | 'independent' | 'eyes-open';
export type AttemptOutcome = 'solved' | 'almost-solved' | 'unsuccessful' | 'stopped-memo' | 'stopped-execution';
export type AttemptSymptom =
  | 'lost-memo'
  | 'lost-trace'
  | 'flipped-or-twisted'
  | 'parity-swap'
  | 'cube-scrambled'
  | 'unsure';
export type RecoveryStatus = 'open' | 'try-now' | 'saved-for-tomorrow' | 'resolved';
export type SkillKind =
  | 'execution-edges'
  | 'execution-corners'
  | 'parity-odd'
  | 'parity-even'
  | 'parity-practice';

export interface RecoveryLink {
  href: string;
  label: string;
}

export interface RecoveryOffer {
  symptom: AttemptSymptom;
  hypothesis: string;
  nextAction: string;
  links: RecoveryLink[];
}

export interface AttemptLike {
  id: string;
  mode: AttemptMode;
  outcome: AttemptOutcome;
  symptom?: AttemptSymptom | null;
  recoveryStatus?: RecoveryStatus | null;
  deleted?: boolean;
  occurredAt: string;
  localDate: string;
  memoSeconds?: number | null;
  executionSeconds?: number | null;
  comment?: string | null;
}

export interface DurationParse {
  ok: boolean;
  value: number | null;
  error?: string;
}

export interface CommentParse {
  ok: boolean;
  value: string | null;
  error?: string;
}

export function isBlindfoldSolveActivity(search: string): boolean {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return params.get('activity') === BLINDFOLD_SOLVE_ACTIVITY;
}

export function shouldOfferHomeSolveEntry(input: {
  lastVisitedLesson: number | null;
  completedLessons: number[];
  hasSolveHistory: boolean;
  planRecommendsActivity: boolean;
}): boolean {
  if (input.hasSolveHistory || input.planRecommendsActivity) return true;
  const lessons = [input.lastVisitedLesson, ...input.completedLessons].filter((value): value is number => value !== null);
  return lessons.some(lesson => lesson >= 6 && lesson <= 10);
}

export function parseAttemptSeconds(value: unknown): DurationParse {
  if (value === null || value === undefined || value === '') return { ok: true, value: null };
  const parsed = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_ATTEMPT_SECONDS) {
    return { ok: false, value: null, error: 'Enter a finite number of seconds from 0 to 86400, or leave it blank.' };
  }
  return { ok: true, value: parsed };
}

export function parseAttemptComment(value: unknown): CommentParse {
  if (value === null || value === undefined) return { ok: true, value: null };
  const text = String(value).trim();
  if (!text) return { ok: true, value: null };
  if (text.length > MAX_ATTEMPT_COMMENT) {
    return { ok: false, value: null, error: 'Keep the private comment to 500 characters.' };
  }
  return { ok: true, value: text };
}

/** Render comments as text. Callers must use textContent, never HTML. */
export function displayAttemptComment(value: string | null | undefined): string {
  return value ?? '';
}

/** Only voluntarily timed, completed independent attempts are comparable. */
export function comparableTimedAttempts<T extends AttemptLike>(attempts: T[]): T[] {
  return attempts.filter(attempt =>
    !attempt.deleted
    && attempt.mode === 'independent'
    && attempt.outcome === 'solved'
    && attempt.memoSeconds !== null && attempt.memoSeconds !== undefined
    && attempt.executionSeconds !== null && attempt.executionSeconds !== undefined
  );
}

const RECOVERY: Record<AttemptSymptom, RecoveryOffer> = {
  'lost-memo': {
    symptom: 'lost-memo',
    hypothesis: 'The story was too long, not vivid enough, or not rehearsed.',
    nextAction: 'Rehearse a shorter story, then a short recall set.',
    links: [
      { href: '/guides/improve-visualization-memory.html', label: 'Lesson 5: memorization' },
      { href: '/drill?drill=FLASH_PAIRS', label: 'Short recall set' }
    ]
  },
  'lost-trace': {
    symptom: 'lost-trace',
    hypothesis: 'A letter was missed, the scheme slipped, or the trace started from the wrong sticker.',
    nextAction: 'Replay the trace on paper and compare cycle breaks.',
    links: [
      { href: '/guides/tracing-edges.html', label: 'Lesson 3: tracing edges' },
      { href: '/guides/tracing-corners.html', label: 'Lesson 4: tracing corners' }
    ]
  },
  'flipped-or-twisted': {
    symptom: 'flipped-or-twisted',
    hypothesis: 'A flipped edge or twisted corner was missed, or a cycle closed on the wrong sticker.',
    nextAction: 'Check sticker orientation and cycle closure in the matching trace lesson.',
    links: [
      { href: '/guides/tracing-edges.html', label: 'Lesson 3: tracing edges' },
      { href: '/guides/tracing-corners.html', label: 'Lesson 4: tracing corners' }
    ]
  },
  'parity-swap': {
    symptom: 'parity-swap',
    hypothesis: 'Parity was forgotten or not needed, or a target was skipped or repeated.',
    nextAction: 'Check parity, skipped or repeated targets, then try the odd/even exercise.',
    links: [{ href: '/guides/parity.html', label: 'Lesson 8: parity' }]
  },
  'cube-scrambled': {
    symptom: 'cube-scrambled',
    hypothesis: 'A setup was not undone, an algorithm slipped, or orientation was lost.',
    nextAction: 'Rehearse setup, swap and undo from a written memo with eyes open.',
    links: [
      { href: '/guides/solving-edges.html', label: 'Lesson 6: executing edges' },
      { href: '/guides/solving-corners.html', label: 'Lesson 7: executing corners' }
    ]
  },
  unsure: {
    symptom: 'unsure',
    hypothesis: 'The leftover pieces do not yet name a single cause.',
    nextAction: 'Repeat the same scramble eyes open and use the Lesson 10 troubleshooting table.',
    links: [
      { href: '/guides/practice-and-troubleshooting.html', label: 'Lesson 10: troubleshooting' },
      { href: '/guides/first-blind-solve.html', label: 'Lesson 9: first blind solve' }
    ]
  }
};

export function isAttemptSymptom(value: unknown): value is AttemptSymptom {
  return typeof value === 'string' && value in RECOVERY;
}

export function isIndependentBlindAttempt(attempt: { mode: AttemptMode; outcome: AttemptOutcome }): boolean {
  return attempt.mode === 'independent';
}

export function isUnsuccessfulAttempt(attempt: { outcome: AttemptOutcome }): boolean {
  return attempt.outcome !== 'solved';
}

/** Recovery is offered after a miss. Causes stay hypotheses. */
export function recoveryFor(input: {
  mode: AttemptMode;
  outcome: AttemptOutcome;
  symptom?: AttemptSymptom | null;
}): RecoveryOffer | null {
  if (input.outcome === 'solved') return null;
  const symptom = input.symptom && isAttemptSymptom(input.symptom) ? input.symptom : 'unsure';
  return RECOVERY[symptom];
}

export function remainingIndependentSuccess(attempts: AttemptLike[]): AttemptLike | null {
  const successes = attempts
    .filter(attempt => !attempt.deleted && attempt.mode === 'independent' && attempt.outcome === 'solved')
    .sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt) || left.id.localeCompare(right.id));
  return successes[0] ?? null;
}

export interface ConsistencyView {
  successes: number;
  sampleSize: number;
  commonSymptoms: { symptom: AttemptSymptom; count: number }[];
  goal: string;
}

/** Opt-in only. Uses the last ten independent attempts and never invents a time comparison. */
export function consistencyView(attempts: AttemptLike[], optedIn: boolean): ConsistencyView | null {
  if (!optedIn) return null;
  const independent = attempts
    .filter(attempt => !attempt.deleted && attempt.mode === 'independent')
    .sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt) || right.id.localeCompare(left.id))
    .slice(0, CONSISTENCY_SAMPLE);
  const counts = new Map<AttemptSymptom, number>();
  independent.forEach(attempt => {
    if (attempt.outcome === 'solved' || !attempt.symptom || !isAttemptSymptom(attempt.symptom)) return;
    counts.set(attempt.symptom, (counts.get(attempt.symptom) ?? 0) + 1);
  });
  const commonSymptoms = [...counts.entries()]
    .map(([symptom, count]) => ({ symptom, count }))
    .sort((left, right) => right.count - left.count || left.symptom.localeCompare(right.symptom));
  return {
    successes: independent.filter(attempt => attempt.outcome === 'solved').length,
    sampleSize: independent.length,
    commonSymptoms,
    goal: CONSISTENCY_GOAL
  };
}

export function symptomLabel(symptom: AttemptSymptom): string {
  switch (symptom) {
    case 'lost-memo': return 'Lost the memo';
    case 'lost-trace': return 'Lost the trace';
    case 'flipped-or-twisted': return 'Flipped edges or twisted corners';
    case 'parity-swap': return 'Two edges and two corners swapped';
    case 'cube-scrambled': return 'Cube still scrambled';
    case 'unsure': return 'Unsure';
    default: {
      const unexpected: never = symptom;
      return String(unexpected);
    }
  }
}

export function outcomeLabel(outcome: AttemptOutcome): string {
  switch (outcome) {
    case 'solved': return 'Solved';
    case 'almost-solved': return 'Almost solved';
    case 'unsuccessful': return 'Unsuccessful';
    case 'stopped-memo': return 'Stopped during memo';
    case 'stopped-execution': return 'Stopped during execution';
    default: {
      const unexpected: never = outcome;
      return String(unexpected);
    }
  }
}

export function modeLabel(mode: AttemptMode): string {
  switch (mode) {
    case 'guided': return 'Guided example';
    case 'independent': return 'Independent blind attempt';
    case 'eyes-open': return 'Eyes-open practice';
    default: {
      const unexpected: never = mode;
      return String(unexpected);
    }
  }
}
