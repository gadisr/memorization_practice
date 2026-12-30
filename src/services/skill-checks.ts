/**
 * Six teaching-hypothesis skill checks. Missing coverage stays unknown and never becomes a solve percentage.
 */

import { DrillType, type NotationSessionData, type SessionData } from '../types.js';
import type { SkillKind } from './attempt-journal.js';
import type { TracingResult } from '../storage/tracing-evidence-local.js';

export const LETTER_ANSWERS = 48;
export const LETTER_ACCURACY = 95;
export const LETTER_DISTINCT = 20;
export const TRACE_WINDOW = 5;
export const TRACE_CORRECT = 3;
export const MEMO_PAIRS = 6;

export type SkillId =
  | 'letters'
  | 'edge-tracing'
  | 'corner-tracing'
  | 'memorization'
  | 'execution'
  | 'parity';

export type SkillStatus = 'unknown' | 'unmet' | 'met';
export type SkillSource = 'graded' | 'self-confirmed' | 'none';

export interface SkillCheck {
  id: SkillId;
  label: string;
  status: SkillStatus;
  source: SkillSource;
  evidence: string;
  missing: string;
  nextStep: string;
  href: string;
  progress: string;
  started: boolean;
  percentClaim: null;
}

export interface SkillEvidenceLike {
  kind: SkillKind | string;
  confirmed: boolean;
}

export interface SkillCheckInput {
  sessions?: SessionData[];
  notationSessions?: NotationSessionData[];
  tracingResults?: TracingResult[];
  skillEvidence?: SkillEvidenceLike[];
}

const LABELS: Record<SkillId, string> = {
  letters: 'Letters',
  'edge-tracing': 'Edge tracing',
  'corner-tracing': 'Corner tracing',
  memorization: 'Memorization',
  execution: 'Execution',
  parity: 'Parity'
};

function stickerId(colors: string[]): string {
  return colors.map(color => color.toLowerCase()).join('|');
}

function independentNotation(sessions: NotationSessionData[], drillType: DrillType): NotationSessionData[] {
  return sessions
    .filter(session => session.drillType === drillType && !session.isCorrection)
    .sort((left, right) => Date.parse(right.date) - Date.parse(left.date) || right.id.localeCompare(left.id));
}

function lastAnswers(sessions: NotationSessionData[], drillType: DrillType, limit: number) {
  const answers: { correct: boolean; sticker: string }[] = [];
  for (const session of independentNotation(sessions, drillType)) {
    for (let index = session.attempts.length - 1; index >= 0; index--) {
      const attempt = session.attempts[index];
      answers.push({ correct: attempt.isCorrect, sticker: stickerId(attempt.pieceColors) });
      if (answers.length >= limit) return answers;
    }
  }
  return answers;
}

function lettersCheck(sessions: NotationSessionData[]): SkillCheck {
  const edges = lastAnswers(sessions, DrillType.EDGE_NOTATION_DRILL, LETTER_ANSWERS);
  const corners = lastAnswers(sessions, DrillType.CORNER_NOTATION_DRILL, LETTER_ANSWERS);
  const edgeDistinct = new Set(edges.map(answer => answer.sticker)).size;
  const cornerDistinct = new Set(corners.map(answer => answer.sticker)).size;
  const edgeAccuracy = edges.length ? (edges.filter(answer => answer.correct).length / edges.length) * 100 : 0;
  const cornerAccuracy = corners.length ? (corners.filter(answer => answer.correct).length / corners.length) * 100 : 0;
  const covered = edges.length >= LETTER_ANSWERS && corners.length >= LETTER_ANSWERS
    && edgeDistinct >= LETTER_DISTINCT && cornerDistinct >= LETTER_DISTINCT;
  const met = covered && edgeAccuracy >= LETTER_ACCURACY && cornerAccuracy >= LETTER_ACCURACY;
  return {
    id: 'letters',
    label: LABELS.letters,
    started: edges.length + corners.length > 0,
    progress: `Edges ${edges.length}/${LETTER_ANSWERS} · Corners ${corners.length}/${LETTER_ANSWERS}`,
    status: !covered ? 'unknown' : met ? 'met' : 'unmet',
    source: covered ? 'graded' : 'none',
    evidence: covered
      ? `${Math.round(edgeAccuracy)}% of the last ${LETTER_ANSWERS} edge answers and ${Math.round(cornerAccuracy)}% of the last ${LETTER_ANSWERS} corner answers.`
      : `${edges.length} edge answers and ${corners.length} corner answers so far.`,
    missing: covered ? 'Keep reviewing misses.' : 'Missing coverage: need 48 independent edge and 48 corner answers covering 20 stickers of each kind.',
    nextStep: 'Review misses and uncovered stickers',
    href: '/drill?drill=EDGE_NOTATION_DRILL',
    percentClaim: null
  };
}

function tracingCheck(
  id: 'edge-tracing' | 'corner-tracing',
  drillType: DrillType.EDGE_TRACING_DRILL | DrillType.CORNER_TRACING_DRILL,
  results: TracingResult[],
  lessonHref: string,
  lessonLabel: string
): SkillCheck {
  const recent = results
    .filter(result => result.drillType === drillType && !result.isCorrection)
    .sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt) || right.id.localeCompare(left.id))
    .slice(0, TRACE_WINDOW);
  const distinctCorrect = new Set(recent.filter(result => result.isCorrect).map(result => result.scramble)).size;
  const covered = recent.length >= TRACE_CORRECT;
  const met = distinctCorrect >= TRACE_CORRECT;
  return {
    id,
    label: LABELS[id],
    started: recent.length > 0,
    progress: `${distinctCorrect} distinct correct · ${recent.length} recent ${recent.length === 1 ? 'trace' : 'traces'}`,
    status: !covered && !met ? 'unknown' : met ? 'met' : 'unmet',
    source: recent.length ? 'graded' : 'none',
    evidence: recent.length
      ? `${distinctCorrect} different correct scramble${distinctCorrect === 1 ? '' : 's'} among the last ${recent.length} traces.`
      : 'No independent traces yet.',
    missing: met ? '' : 'Missing coverage: need three different correct scrambles among the last five independent traces.',
    nextStep: `Repeat ${lessonLabel} with a fresh scramble`,
    href: lessonHref,
    percentClaim: null
  };
}

function memorizationCheck(sessions: SessionData[]): SkillCheck {
  const sets = sessions.filter(session =>
    (session.drillType === DrillType.FLASH_PAIRS
      || session.drillType === DrillType.EDGE_MEMORIZATION
      || session.drillType === DrillType.CORNER_MEMORIZATION)
  );
  const recalls = sets.filter(session => session.pairCount >= MEMO_PAIRS);
  const met = recalls.some(session => session.recallAccuracy >= 100);
  return {
    id: 'memorization',
    label: LABELS.memorization,
    started: sets.length > 0,
    progress: `${recalls.filter(session => session.recallAccuracy >= 100).length} perfect · ${recalls.length} sets of 6+ pairs`,
    status: recalls.length === 0 ? 'unknown' : met ? 'met' : 'unmet',
    source: recalls.length ? 'graded' : 'none',
    evidence: met
      ? 'A complete short sequence of at least six pairs was recalled without hints.'
      : recalls.length
        ? 'Short recall sets are saved, and none yet recalled every pair in a six-pair sequence.'
        : 'No six-pair recall set yet.',
    missing: met ? '' : 'Missing coverage: need a complete short sequence of at least six pairs recalled without hints.',
    nextStep: 'Rehearse smaller groups in Lesson 5',
    href: '/guides/improve-visualization-memory.html',
    percentClaim: null
  };
}

function confirmed(evidence: SkillEvidenceLike[], kind: string): boolean {
  return evidence.some(row => row.kind === kind && row.confirmed);
}

function executionCheck(evidence: SkillEvidenceLike[]): SkillCheck {
  const edges = confirmed(evidence, 'execution-edges');
  const corners = confirmed(evidence, 'execution-corners');
  const met = edges && corners;
  return {
    id: 'execution',
    label: LABELS.execution,
    started: edges || corners,
    progress: `${Number(edges) + Number(corners)}/2 memos confirmed`,
    status: !edges && !corners ? 'unknown' : met ? 'met' : 'unmet',
    source: edges || corners ? 'self-confirmed' : 'none',
    evidence: met
      ? 'You confirmed executing a written edge memo and a written corner memo with eyes open.'
      : edges || corners
        ? 'One written memo is confirmed. The other still needs an eyes-open run on a normal cube.'
        : 'No eyes-open execution has been confirmed yet.',
    missing: met ? '' : 'Missing evidence: confirm executing both a written edge and corner memo with eyes open on a normal cube.',
    nextStep: 'Repeat the worked examples in Lessons 6–7',
    href: edges ? '/guides/solving-corners.html' : '/guides/solving-edges.html',
    percentClaim: null
  };
}

function parityCheck(evidence: SkillEvidenceLike[]): SkillCheck {
  const odd = confirmed(evidence, 'parity-odd');
  const even = confirmed(evidence, 'parity-even');
  const practice = confirmed(evidence, 'parity-practice');
  const met = odd && even && practice;
  const any = odd || even || practice;
  return {
    id: 'parity',
    label: LABELS.parity,
    started: any,
    progress: `${[odd, even, practice].filter(Boolean).length}/3 checks confirmed`,
    status: !any ? 'unknown' : met ? 'met' : 'unmet',
    source: any ? 'self-confirmed' : 'none',
    evidence: met
      ? 'You decided one odd case and one even case and confirmed practicing the fix.'
      : any
        ? 'Some parity work is confirmed. The remaining odd, even or practice step is still open.'
        : 'No parity decisions are confirmed yet.',
    missing: met ? '' : 'Missing evidence: need one correct odd decision, one even decision, and a confirmed practice of the fix.',
    nextStep: 'Try Lesson 8’s examples',
    href: '/guides/parity.html',
    percentClaim: null
  };
}

export function historySkillStatus(check: SkillCheck): string {
  if (!check.started) return 'Not started';
  if (check.status !== 'met') return 'In progress';
  return check.source === 'self-confirmed' ? 'Self-confirmed' : 'Goal met';
}

export function evaluateSkillChecks(input: SkillCheckInput): SkillCheck[] {
  const notation = input.notationSessions ?? [];
  const sessions = input.sessions ?? [];
  const traces = input.tracingResults ?? [];
  const evidence = input.skillEvidence ?? [];
  return [
    lettersCheck(notation),
    tracingCheck('edge-tracing', DrillType.EDGE_TRACING_DRILL, traces, '/guides/tracing-edges.html', 'Lesson 3'),
    tracingCheck('corner-tracing', DrillType.CORNER_TRACING_DRILL, traces, '/guides/tracing-corners.html', 'Lesson 4'),
    memorizationCheck(sessions),
    executionCheck(evidence),
    parityCheck(evidence)
  ];
}

export function skillStatusLabel(check: SkillCheck): string {
  switch (check.status) {
    case 'unknown': return 'Try this next';
    case 'unmet': return check.nextStep;
    case 'met': return check.source === 'self-confirmed' ? 'Self-confirmed' : 'Met from graded practice';
    default: {
      const unexpected: never = check.status;
      return String(unexpected);
    }
  }
}

export function recommendedSkill(checks: SkillCheck[]): SkillCheck {
  return checks.find(check => check.status !== 'met') ?? checks[checks.length - 1];
}
