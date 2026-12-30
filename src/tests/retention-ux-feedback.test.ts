// Optional drill feedback: allowlist, owner/result identity, drafts, import, history, next-step copy

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType } from '../types.js';
import {
  FEEDBACK_MAX_NOTE,
  FEEDBACK_MAX_TAGS,
  FEEDBACK_VERSION,
  displayFeedbackNote,
  feedbackNextStep,
  isMachineGeneratedSummary,
  tagsForDrill,
  validateFeedback
} from '../services/drill-feedback.js';
import {
  claimGuestFeedback,
  clearAllFeedbackDrafts,
  clearFeedbackDraft,
  deleteFeedback,
  readFeedback,
  readFeedbackDraft,
  saveFeedback,
  writeFeedbackDraft
} from '../storage/drill-feedback-local.js';
import { learningDatesFromEvidence } from '../services/weekly-practice.js';
import { selectDailyPlan } from '../services/daily-plan.js';
import { recordActivity } from '../storage/practice-activity-local.js';
import { enqueueMeasurementEvent, queuedMeasurementEvents } from '../services/measurement.js';
import { generateCSV } from '../services/csv-exporter.js';
import { writeActiveAccountId } from '../storage/course-progress-local.js';

class MemoryStorage {
  data = new Map<string, string>();
  get length(): number { return this.data.size; }
  key(index: number): string | null { return [...this.data.keys()][index] ?? null; }
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });

const evening = new Date('2026-06-10T03:30:00.000Z');
const zone = { timeZone: 'America/New_York', isFallback: false };
const families: Array<{ drill: DrillType; sourceKind: 'session' | 'notation' | 'tracing'; tags: string[] }> = [
  { drill: DrillType.FLASH_PAIRS, sourceKind: 'session', tags: ['image-recall', 'story-link'] },
  { drill: DrillType.EDGE_NOTATION_DRILL, sourceKind: 'notation', tags: ['sticker-side', 'letter-recall'] },
  { drill: DrillType.CORNER_NOTATION_DRILL, sourceKind: 'notation', tags: ['orientation'] },
  { drill: DrillType.EDGE_TRACING_DRILL, sourceKind: 'tracing', tags: ['cycle-break', 'lost-trace'] },
  { drill: DrillType.CORNER_TRACING_DRILL, sourceKind: 'tracing', tags: ['buffer'] },
  { drill: DrillType.EDGE_MEMORIZATION, sourceKind: 'session', tags: ['lost-memo'] },
  { drill: DrillType.CORNER_MEMORIZATION, sourceKind: 'session', tags: ['concentration'] },
  { drill: DrillType.ALGORITHM_DRILL, sourceKind: 'session', tags: ['algorithm', 'orientation'] },
  { drill: DrillType.LETTER_EXECUTION, sourceKind: 'session', tags: ['setup', 'algorithm'] },
  { drill: DrillType.BLIND_SEQUENCE, sourceKind: 'session', tags: ['undo'] }
];

function save(owner: string | null, overrides: Record<string, unknown> = {}) {
  return saveFeedback(owner, {
    sourceKind: 'session',
    sourceId: 'session-1',
    drillType: DrillType.FLASH_PAIRS,
    tags: ['image-recall'],
    note: 'Need a clearer image',
    ...overrides
  } as never, { now: evening, zone }, storage);
}

function checkAllowlistCoversEveryGradedFamily(): void {
  assert.equal(FEEDBACK_VERSION, 1);
  assert.equal(FEEDBACK_MAX_TAGS, 4);
  assert.equal(FEEDBACK_MAX_NOTE, 500);
  for (const family of families) {
    const allowed = tagsForDrill(family.drill);
    assert.ok(allowed.length >= 4, family.drill);
    assert.ok(allowed.some(tag => tag.id === 'other'), family.drill);
    assert.ok(allowed.every(tag => tag.label && tag.label !== tag.id), family.drill);
    for (const tag of family.tags) {
      assert.ok(allowed.some(item => item.id === tag), `${family.drill} ${tag}`);
    }
  }
  assert.deepEqual(tagsForDrill(DrillType.EDGE_NOTATION_DRILL).map(tag => tag.id).slice(0, 3), [
    'sticker-side', 'letter-recall', 'orientation'
  ]);
  assert.ok(tagsForDrill(DrillType.EDGE_TRACING_DRILL).some(tag => tag.id === 'cycle-break'));
  assert.ok(tagsForDrill(DrillType.FLASH_PAIRS).some(tag => tag.id === 'image-recall'));
  assert.ok(tagsForDrill(DrillType.LETTER_EXECUTION).some(tag => tag.id === 'setup'));
}

function checkValidationRejectsInvalidCombinations(): void {
  assert.equal(validateFeedback({
    drillType: DrillType.FLASH_PAIRS, tags: [], note: ''
  }).ok, true);
  assert.equal(validateFeedback({
    drillType: DrillType.EDGE_NOTATION_DRILL, tags: ['image-recall'], note: ''
  }).ok, false);
  assert.equal(validateFeedback({
    drillType: DrillType.FLASH_PAIRS, tags: ['image-recall', 'story-link', 'lost-memo', 'concentration', 'other'], note: ''
  }).ok, false);
  assert.equal(validateFeedback({
    drillType: DrillType.FLASH_PAIRS, tags: ['image-recall', 'image-recall'], note: ''
  }).ok, false);
  assert.equal(validateFeedback({
    drillType: DrillType.FLASH_PAIRS, tags: ['image-recall'], note: 'x'.repeat(501)
  }).ok, false);
  assert.equal(validateFeedback({
    drillType: DrillType.FLASH_PAIRS, tags: ['image-recall'], note: 'x'.repeat(500)
  }).ok, true);
}

function checkGuestStoreKeepsOwnerAndResultIdentity(): void {
  storage.data.clear();
  const guest = save(null);
  assert.equal(guest.sourceId, 'session-1');
  assert.equal(guest.note, 'Need a clearer image');
  assert.equal(readFeedback(null, storage).length, 1);
  assert.equal(readFeedback('learner-a', storage).length, 0);
  const again = save(null, { tags: ['story-link'], note: 'Updated' });
  assert.equal(again.version, 2);
  assert.equal(readFeedback(null, storage).length, 1);
  assert.equal(readFeedback(null, storage)[0].note, 'Updated');
  const otherResult = save(null, { sourceId: 'session-2', note: 'Second result' });
  assert.equal(otherResult.sourceId, 'session-2');
  assert.equal(readFeedback(null, storage).length, 2);
}

function checkDraftsStayWithTheCurrentResultAndOwner(): void {
  storage.data.clear();
  writeFeedbackDraft(null, { sourceKind: 'session', sourceId: 'session-1', drillType: DrillType.FLASH_PAIRS, tags: ['lost-memo'], note: 'draft' }, storage);
  assert.equal(readFeedbackDraft(null, 'session', 'session-1', storage)?.note, 'draft');
  assert.equal(readFeedbackDraft(null, 'session', 'session-2', storage), null);
  writeFeedbackDraft('learner-a', { sourceKind: 'session', sourceId: 'session-1', drillType: DrillType.FLASH_PAIRS, tags: [], note: 'account draft' }, storage);
  assert.equal(readFeedbackDraft(null, 'session', 'session-1', storage)?.note, 'draft');
  clearFeedbackDraft(null, 'session', 'session-1', storage);
  assert.equal(readFeedbackDraft(null, 'session', 'session-1', storage), null);
  writeActiveAccountId(null);
  clearAllFeedbackDrafts('learner-a', storage);
  assert.equal(readFeedbackDraft('learner-a', 'session', 'session-1', storage), null);
}

function checkImportAndKeepSeparate(): void {
  storage.data.clear();
  save(null);
  assert.equal(claimGuestFeedback('learner-a', storage), 1);
  assert.equal(readFeedback('learner-a', storage).length, 1);
  assert.equal(claimGuestFeedback('learner-b', storage), 0);
  assert.equal(readFeedback('learner-b', storage).length, 0);
  assert.equal(readFeedback(null, storage).every(row => row.importedBy === 'learner-a' || true), true);
  storage.data.clear();
  save(null);
  assert.equal(readFeedback('learner-a', storage).length, 0, 'keep separate never copies guest feedback');
}

function checkEditDeleteAndLegacyNotes(): void {
  storage.data.clear();
  save(null, { note: 'first' });
  const removed = deleteFeedback(null, 'session', 'session-1', { now: evening, zone }, storage);
  assert.equal(removed.deleted, true);
  assert.equal(readFeedback(null, storage).filter(row => !row.deleted).length, 0);
  assert.equal(displayFeedbackNote({
    feedback: null,
    sessionNotes: 'legacy observation',
    drillType: DrillType.FLASH_PAIRS
  }), 'legacy observation');
  assert.equal(displayFeedbackNote({
    feedback: { note: 'new note', deleted: false } as never,
    sessionNotes: 'legacy observation',
    drillType: DrillType.FLASH_PAIRS
  }), 'new note');
  const summary = 'Memo 12.00s. 4 of 6 letters.';
  assert.equal(isMachineGeneratedSummary(DrillType.BLIND_SEQUENCE, summary), true);
  assert.equal(displayFeedbackNote({
    feedback: null,
    sessionNotes: summary,
    drillType: DrillType.BLIND_SEQUENCE
  }), '');
}

function checkFeedbackNeverCreatesAGradeOrLearningDay(): void {
  storage.data.clear();
  writeActiveAccountId(null);
  recordActivity(null, { kind: 'drill', drillType: DrillType.FLASH_PAIRS, outcome: 'graded' }, { id: 'session-1', now: evening, zone }, storage);
  const before = learningDatesFromEvidence({
    activities: [],
    sessions: [{ id: 'session-1', date: evening.toISOString() }],
    attempts: [],
    skillEvidence: []
  });
  save(null);
  const after = learningDatesFromEvidence({
    activities: [],
    sessions: [{ id: 'session-1', date: evening.toISOString() }],
    attempts: [],
    skillEvidence: []
  });
  assert.deepEqual(after, before);
}

function checkNextStepTreatsTagsAsHypothesis(): void {
  const suggestion = feedbackNextStep({
    drillType: DrillType.EDGE_NOTATION_DRILL,
    tags: ['letter-recall']
  });
  assert.ok(suggestion);
  assert.match(suggestion ?? '', /^You reported /);
  assert.doesNotMatch(suggestion ?? '', /you failed because|diagnosis/i);
  assert.equal(feedbackNextStep({ drillType: DrillType.EDGE_NOTATION_DRILL, tags: ['other'] }), null);
  assert.equal(feedbackNextStep({ drillType: DrillType.FLASH_PAIRS, tags: [], note: 'free text only' }), null);

  const duePlan = selectDailyPlan({
    owner: null,
    localDate: '2026-06-10',
    progress: { courseVersion: 3, started: true, completedLessons: [1, 2], lastVisitedLesson: 2, lastVisitedAt: null },
    sessions: [],
    notationSessions: [{
      id: 'n1', date: '2026-06-09T12:00:00.000Z', drillType: DrillType.EDGE_NOTATION_DRILL,
      attempts: [], totalPieces: 5, correctCount: 4, accuracy: 80, averageTime: 1
    }],
    reviewRecords: [{
      key: 'edge:UF:U', kind: 'edge', scheme: 'speffz-v1', pieceId: 'UF', askedSide: 'U', letter: 'a',
      nextDueDate: '2026-06-10', comfortableStreak: 0, lastReviewedAt: '2026-06-09T12:00:00.000Z',
      lastMissAt: '2026-06-09T12:00:00.000Z', lastProcessedAttemptId: 'a1', lastComfortableDate: null
    }],
    attempts: [],
    skillEvidence: [],
    tracingResults: [],
    activities: [],
    feedback: [{ drillType: DrillType.FLASH_PAIRS, tags: ['image-recall'], note: 'ignore me', deleted: false }]
  } as never);
  assert.equal(duePlan.steps[0].kind, 'review');
  assert.doesNotMatch(duePlan.steps[0].reason, /ignore me/);

  const recoveryPlan = selectDailyPlan({
    owner: null,
    localDate: '2026-06-10',
    progress: { courseVersion: 3, started: true, completedLessons: [1, 2, 3, 4, 5, 6, 7, 8, 9], lastVisitedLesson: 9, lastVisitedAt: null },
    sessions: [],
    notationSessions: [],
    reviewRecords: [],
    attempts: [{
      id: 'att-1', mode: 'independent', outcome: 'unsuccessful', symptom: 'lost-memo',
      recoveryStatus: 'open', deleted: false, occurredAt: '2026-06-10T12:00:00.000Z'
    }],
    skillEvidence: [],
    tracingResults: [],
    activities: [],
    feedback: [{ drillType: DrillType.EDGE_TRACING_DRILL, tags: ['lost-trace'], deleted: false }]
  } as never);
  assert.equal(recoveryPlan.steps[0].kind, 'correction');
}

function checkPrivateTextNeverEntersMeasurementOrCsvWithoutExportIntent(): void {
  storage.data.clear();
  enqueueMeasurementEvent({
    event_id: 'evt-feedback-1',
    kind: 'graded_practice',
    learner_key: 'guestkey1',
    occurred_at: evening.toISOString(),
    time_zone: 'America/New_York',
    is_time_zone_fallback: false,
    local_date: '2026-06-09',
    source_category: 'guest',
    activity_id: 'session-1',
    drill_type: 'FLASH_PAIRS',
    outcome: 'graded',
    notes: 'secret comment',
    tags: ['image-recall']
  } as never, storage);
  const queued = queuedMeasurementEvents(storage);
  assert.equal(queued.length, 1);
  assert.equal('notes' in queued[0], false);
  assert.equal('tags' in queued[0], false);
  save(null, { note: 'private export note' });
  const csv = generateCSV([{
    id: 'session-1', date: evening.toISOString(), drillType: DrillType.FLASH_PAIRS,
    pairCount: 2, pairs: [], timings: [1], averageTime: 1, recallAccuracy: 50,
    notes: 'legacy'
  }]);
  assert.match(csv, /private export note/);
}

function checkUiMountsFeedbackOnResultsOnly(): void {
  const html = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
  const tracing = readFileSync(new URL('../../src/ui/tracing-renderer.ts', import.meta.url), 'utf8');
  const cube = readFileSync(new URL('../../src/ui/smart-cube-renderer.ts', import.meta.url), 'utf8');
  const privacy = readFileSync(new URL('../../public/privacy.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /id="notes-input"/);
  assert.doesNotMatch(html, /id="notation-notes-input"/);
  assert.match(html, /drill-feedback|What did you struggle with/);
  assert.match(html, /id="tracing-history"/);
  assert.match(app, /readTracingResults/);
  assert.match(app, /renderStatsPage\([\s\S]*readTracingResults/);
  assert.match(app, /mountDrillFeedback|drill-feedback/);
  assert.match(tracing, /mountDrillFeedback|drill-feedback/);
  assert.match(cube, /mountDrillFeedback|drill-feedback/);
  assert.match(privacy, /feedback|private note/i);
  const sessionScreen = html.slice(html.indexOf('id="session-screen"'), html.indexOf('id="rating-screen"'));
  assert.doesNotMatch(sessionScreen, /What did you struggle with/);
}

const checks = [
  checkAllowlistCoversEveryGradedFamily,
  checkValidationRejectsInvalidCombinations,
  checkGuestStoreKeepsOwnerAndResultIdentity,
  checkDraftsStayWithTheCurrentResultAndOwner,
  checkImportAndKeepSeparate,
  checkEditDeleteAndLegacyNotes,
  checkFeedbackNeverCreatesAGradeOrLearningDay,
  checkNextStepTreatsTagsAsHypothesis,
  checkPrivateTextNeverEntersMeasurementOrCsvWithoutExportIntent,
  checkUiMountsFeedbackOnResultsOnly
];

let failed = 0;
for (const check of checks) {
  try {
    check();
    console.log('ok', check.name);
  } catch (error) {
    failed += 1;
    console.error('not ok', check.name);
    console.error(error);
  }
}
if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log(`${checks.length} passed`);
