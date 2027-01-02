/**
 * Versioned optional drill feedback. Tags are a per-drill allowlist.
 * Canonical identity is owner + source kind + the client result/session ID.
 * Session notes stay on the original record as a legacy fallback. Smart-cube
 * summaries stay machine-generated and are never treated as the learner note.
 */

import { DrillType } from '../types.js';

export const FEEDBACK_VERSION = 1;
export const FEEDBACK_MAX_TAGS = 4;
export const FEEDBACK_MAX_NOTE = 500;

export type FeedbackSourceKind = 'session' | 'notation' | 'tracing';

export interface FeedbackTag {
  id: string;
  label: string;
}

export interface FeedbackInput {
  drillType: DrillType | string;
  tags: string[];
  note?: string;
}

export interface FeedbackValidation {
  ok: boolean;
  tags: string[];
  note: string;
  error?: string;
}

const NOTATION_TAGS: FeedbackTag[] = [
  { id: 'sticker-side', label: 'Sticker side' },
  { id: 'letter-recall', label: 'Letter recall' },
  { id: 'orientation', label: 'Orientation' },
  { id: 'other', label: 'Other' }
];

const TRACING_TAGS: FeedbackTag[] = [
  { id: 'cycle-break', label: 'Starting another cycle' },
  { id: 'buffer', label: 'Buffer' },
  { id: 'orientation', label: 'Orientation' },
  { id: 'lost-trace', label: 'Lost the trace' },
  { id: 'other', label: 'Other' }
];

const MEMO_TAGS: FeedbackTag[] = [
  { id: 'image-recall', label: 'Image recall' },
  { id: 'story-link', label: 'Story link' },
  { id: 'lost-memo', label: 'Lost the memo' },
  { id: 'concentration', label: 'Concentration' },
  { id: 'other', label: 'Other' }
];

const EXECUTION_TAGS: FeedbackTag[] = [
  { id: 'setup', label: 'Setup' },
  { id: 'algorithm', label: 'Algorithm' },
  { id: 'undo', label: 'Undo' },
  { id: 'orientation', label: 'Orientation' },
  { id: 'other', label: 'Other' }
];

const NEXT_STEP: Record<string, string> = {
  'sticker-side': 'You reported sticker side. Recheck which sticker the highlighted color names.',
  'letter-recall': 'You reported letter recall. Review the missed stickers, then try a short mixed set.',
  orientation: 'You reported orientation. Check which side of the piece you are naming or tracing.',
  'cycle-break': 'You reported starting another cycle. Replay the trace on paper and mark where each extra cycle starts.',
  buffer: 'You reported the buffer. Trace from the buffer again on a short scramble.',
  'lost-trace': 'You reported losing the trace. Replay the same scramble slowly and compare each cycle.',
  'image-recall': 'You reported image recall. Rehearse one pair at a time before the next short set.',
  'story-link': 'You reported the story link. Rebuild the link between two pairs before recalling.',
  'lost-memo': 'You reported losing the memo. Rehearse a shorter group, then recall it.',
  concentration: 'You reported concentration. Try a shorter set with fewer distractions.',
  setup: 'You reported setup. Repeat the written setup with eyes open on a normal cube.',
  algorithm: 'You reported the algorithm. Repeat the swap slowly from a written memo.',
  undo: 'You reported undo. Practice restoring the setup after one letter.'
};

function asDrillType(drillType: DrillType | string): DrillType | null {
  return (Object.values(DrillType) as string[]).includes(drillType) ? drillType as DrillType : null;
}

export function sourceKindForDrill(drillType: DrillType | string): FeedbackSourceKind {
  const known = asDrillType(drillType);
  if (!known) return 'session';
  switch (known) {
    case DrillType.EDGE_NOTATION_DRILL:
    case DrillType.CORNER_NOTATION_DRILL:
      return 'notation';
    case DrillType.EDGE_TRACING_DRILL:
    case DrillType.CORNER_TRACING_DRILL:
      return 'tracing';
    case DrillType.FLASH_PAIRS:
    case DrillType.EDGE_MEMORIZATION:
    case DrillType.CORNER_MEMORIZATION:
    case DrillType.LETTER_EXECUTION:
    case DrillType.BLIND_SEQUENCE:
    case DrillType.ALGORITHM_DRILL:
      return 'session';
    default: {
      const unexpected: never = known;
      return unexpected;
    }
  }
}

export function tagsForDrill(drillType: DrillType | string): FeedbackTag[] {
  const known = asDrillType(drillType);
  if (!known) return [];
  switch (known) {
    case DrillType.EDGE_NOTATION_DRILL:
    case DrillType.CORNER_NOTATION_DRILL:
      return NOTATION_TAGS;
    case DrillType.EDGE_TRACING_DRILL:
    case DrillType.CORNER_TRACING_DRILL:
      return TRACING_TAGS;
    case DrillType.FLASH_PAIRS:
    case DrillType.EDGE_MEMORIZATION:
    case DrillType.CORNER_MEMORIZATION:
      return MEMO_TAGS;
    case DrillType.LETTER_EXECUTION:
    case DrillType.BLIND_SEQUENCE:
      return EXECUTION_TAGS;
    case DrillType.ALGORITHM_DRILL:
      return [{ id: 'finger-tricks', label: 'Finger tricks' }, ...EXECUTION_TAGS.filter(tag => tag.id !== 'setup' && tag.id !== 'undo')];
    default: {
      const unexpected: never = known;
      return unexpected;
    }
  }
}

export function validateFeedback(input: FeedbackInput): FeedbackValidation {
  const allowed = new Set(tagsForDrill(input.drillType).map(tag => tag.id));
  const tags = [...input.tags];
  const note = (input.note ?? '').trim();
  if (note.length > FEEDBACK_MAX_NOTE) {
    return { ok: false, tags, note, error: 'The private note is too long.' };
  }
  if (tags.length > FEEDBACK_MAX_TAGS) {
    return { ok: false, tags, note, error: 'Choose at most four reasons.' };
  }
  if (new Set(tags).size !== tags.length) {
    return { ok: false, tags, note, error: 'Each reason can be chosen once.' };
  }
  if (tags.some(tag => !allowed.has(tag))) {
    return { ok: false, tags, note, error: 'That reason does not belong to this drill.' };
  }
  return { ok: true, tags, note };
}

export function isMachineGeneratedSummary(drillType: DrillType | string, notes?: string | null): boolean {
  if (!notes) return false;
  if (drillType !== DrillType.LETTER_EXECUTION && drillType !== DrillType.BLIND_SEQUENCE) return false;
  return /letters?\./i.test(notes) || /^Memo\s+\d/i.test(notes);
}

export function displayFeedbackNote(options: {
  feedback?: { note?: string; deleted?: boolean } | null;
  sessionNotes?: string | null;
  drillType: DrillType | string;
}): string {
  if (options.feedback && !options.feedback.deleted && options.feedback.note) {
    return options.feedback.note;
  }
  if (isMachineGeneratedSummary(options.drillType, options.sessionNotes)) return '';
  return options.sessionNotes?.trim() ?? '';
}

export function feedbackNextStep(input: { drillType: DrillType | string; tags: string[]; note?: string }): string | null {
  const recognized = input.tags.find(tag => tag !== 'other' && NEXT_STEP[tag] && tagsForDrill(input.drillType).some(item => item.id === tag));
  return recognized ? NEXT_STEP[recognized] : null;
}

export function canonicalSourceId(record: { id: string; activityId?: string }): string {
  return record.activityId || record.id;
}
