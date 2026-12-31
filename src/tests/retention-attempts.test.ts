// Ordinary-cube attempt journal: recovery, milestone reuse, edits, deletion and consistency

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  HISTORY_LIMIT,
  consistencyView,
  isIndependentBlindAttempt,
  recoveryFor
} from '../services/attempt-journal.js';
import {
  enqueueMeasurementEvent,
  queuedMeasurementEvents,
  recordAttemptMeasurement
} from '../services/measurement.js';
import {
  claimGuestJournal,
  deleteAttempt,
  editAttempt,
  readAttempts,
  readSkillEvidence,
  recordAttempt,
  recordSkillEvidence,
  setRecoveryStatus
} from '../storage/attempt-journal-local.js';
import {
  findFirstSolve,
  recordFirstSolve
} from '../storage/practice-activity-local.js';
import { writeActiveAccountId } from '../storage/course-progress-local.js';

interface Fixture {
  today: string;
  zone: string;
  symptoms: Record<string, { hypothesis: string; nextAction: string; links: string[] }>;
}

const fixture = JSON.parse(
  readFileSync(new URL('../../src/tests/fixtures/attempt-journal.json', import.meta.url), 'utf8')
) as Fixture;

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
const zone = { timeZone: fixture.zone, isFallback: false };

function log(owner: string | null, overrides: Record<string, unknown> = {}) {
  return recordAttempt(owner, {
    mode: 'independent',
    outcome: 'unsuccessful',
    symptom: 'lost-memo',
    ...overrides
  } as never, { now: evening, zone }, storage);
}

function checkRecoveryHypotheses(): void {
  for (const [symptom, expected] of Object.entries(fixture.symptoms)) {
    const offer = recoveryFor({ mode: 'independent', outcome: 'unsuccessful', symptom: symptom as never });
    assert.ok(offer, symptom);
    assert.equal(offer?.hypothesis, expected.hypothesis);
    assert.equal(offer?.nextAction, expected.nextAction);
    assert.deepEqual(offer?.links.map(link => link.href), expected.links);
    assert.match(offer?.hypothesis ?? '', /too long|missed|forgotten|setup|leftover|flipped|slipped/i);
  }
  assert.equal(recoveryFor({ mode: 'independent', outcome: 'solved' }), null);
  assert.equal(isIndependentBlindAttempt({ mode: 'guided', outcome: 'unsuccessful' }), false);
  assert.equal(isIndependentBlindAttempt({ mode: 'eyes-open', outcome: 'unsuccessful' }), false);
  assert.equal(isIndependentBlindAttempt({ mode: 'independent', outcome: 'unsuccessful' }), true);
  assert.equal(isIndependentBlindAttempt({ mode: 'independent', outcome: 'solved' }), true);
}

function checkGuidedVersusIndependent(): void {
  storage.data.clear();
  const guided = log(null, { id: 'guided-1', mode: 'guided', outcome: 'solved', symptom: null });
  const independent = log(null, { id: 'blind-1', mode: 'independent', outcome: 'unsuccessful', symptom: 'lost-memo' });
  assert.equal(guided.attempt.mode, 'guided');
  assert.equal(independent.attempt.mode, 'independent');
  assert.equal(findFirstSolve(null, storage), null, 'a guided walkthrough is not a first independent solve');
  const visible = readAttempts(null, storage);
  assert.deepEqual(visible.map(attempt => attempt.id).sort(), ['blind-1', 'guided-1']);
}

function checkLostMemoUnsureAndParity(): void {
  storage.data.clear();
  const memo = log(null, { id: 'memo-1', symptom: 'lost-memo' });
  assert.match(memo.attempt.recovery?.nextAction ?? '', /shorter story/i);
  const unsure = log(null, { id: 'unsure-1', symptom: 'unsure' });
  assert.match(unsure.attempt.recovery?.nextAction ?? '', /eyes open/i);
  assert.ok(unsure.attempt.recovery?.links.some(link => link.href.includes('practice-and-troubleshooting')));
  const parity = log(null, { id: 'parity-1', symptom: 'parity-swap' });
  assert.match(parity.attempt.recovery?.nextAction ?? '', /parity/i);
  assert.ok(parity.attempt.recovery?.links.some(link => link.href.includes('parity')));
}

function checkSameTimestampKeepsLaterAttemptFirst(): void {
  storage.data.clear();
  log(null, { id: 'zzz-unsure', symptom: 'unsure', occurredAt: '2026-06-10T16:00:00.000Z' });
  log(null, {
    id: 'aaa-parity',
    outcome: 'almost-solved',
    symptom: 'parity-swap',
    occurredAt: '2026-06-10T16:00:00.000Z'
  });
  const history = readAttempts(null, storage);
  assert.deepEqual(history.map(attempt => attempt.id), ['aaa-parity', 'zzz-unsure']);
  const open = history.find(attempt => attempt.recovery && attempt.recoveryStatus !== 'resolved');
  assert.equal(open?.symptom, 'parity-swap');
  assert.match(open?.recovery?.nextAction ?? '', /parity/i);
}

function checkRecoveryActionsEditsAndHistory(): void {
  storage.data.clear();
  for (let index = 1; index <= HISTORY_LIMIT + 3; index++) {
    log(null, { id: `hist-${index}`, occurredAt: `2026-06-0${Math.min(index, 9)}T12:00:00.000Z` });
  }
  const history = readAttempts(null, storage);
  assert.equal(history.length, HISTORY_LIMIT);
  const [latest] = readAttempts(null, storage, { includeAll: true });
  assert.ok(latest);

  const saved = setRecoveryStatus(null, 'hist-1', 'saved-for-tomorrow', storage);
  assert.equal(saved?.recoveryStatus, 'saved-for-tomorrow');
  const trying = setRecoveryStatus(null, 'hist-1', 'try-now', storage);
  assert.equal(trying?.recoveryStatus, 'try-now');
  const resolved = setRecoveryStatus(null, 'hist-1', 'resolved', storage);
  assert.equal(resolved?.recoveryStatus, 'resolved');

  const edited = editAttempt(null, 'hist-2', { outcome: 'almost-solved', symptom: 'unsure' }, storage);
  assert.equal(edited?.outcome, 'almost-solved');
  assert.equal(edited?.symptom, 'unsure');
  assert.equal(edited?.id, 'hist-2');
  assert.equal(edited?.localDate, log(null, { id: 'hist-2' }).attempt.localDate);
}

function checkMilestoneReuseAndCorrection(): void {
  storage.data.clear();
  recordFirstSolve(null, 'lesson-9', storage);
  const original = findFirstSolve(null, storage);
  assert.equal(original?.activity.kind === 'solve' && original.activity.source, 'lesson-9');

  log(null, { id: 'journal-miss', outcome: 'unsuccessful', symptom: 'lost-memo' });
  assert.equal(findFirstSolve(null, storage)?.activity.id, original?.activity.id);
  const kept = findFirstSolve(null, storage)?.activity;
  assert.equal(kept?.kind === 'solve' && kept.source, 'lesson-9', 'the old milestone stays when the journal arrives');

  const success = log(null, { id: 'journal-solve', outcome: 'solved', symptom: null });
  assert.equal(success.attempt.outcome, 'solved');
  assert.equal(findFirstSolve(null, storage)?.activity.id, original?.activity.id);
  assert.equal(findFirstSolve(null, storage)?.activity.occurredAt, original?.activity.occurredAt);

  editAttempt(null, 'journal-solve', { outcome: 'unsuccessful', symptom: 'unsure' }, storage);
  const afterCorrection = findFirstSolve(null, storage)?.activity;
  assert.equal(afterCorrection?.kind === 'solve' && afterCorrection.source, 'lesson-9', 'correcting a later journal success keeps the lesson milestone');
}

function checkJournalSuccessAndWithdrawal(): void {
  storage.data.clear();
  log(null, { id: 'first-success', outcome: 'solved', symptom: null });
  const milestone = findFirstSolve(null, storage);
  assert.ok(milestone);
  assert.equal(milestone?.activity.kind === 'solve' && milestone.activity.source, 'journal');

  editAttempt(null, 'first-success', { outcome: 'almost-solved', symptom: 'unsure' }, storage);
  assert.equal(findFirstSolve(null, storage), null, 'withdrawing the only independent success recomputes the milestone');

  log(null, { id: 'second-success', outcome: 'solved', symptom: null });
  const restored = findFirstSolve(null, storage)?.activity;
  assert.equal(restored?.kind === 'solve' && restored.source, 'journal');
  deleteAttempt(null, 'second-success', storage);
  assert.equal(findFirstSolve(null, storage), null);
}

function checkDeletionReplay(): void {
  storage.data.clear();
  log(null, { id: 'gone-1', outcome: 'unsuccessful', symptom: 'lost-trace' });
  assert.equal(deleteAttempt(null, 'gone-1', storage)?.deleted, true);
  assert.equal(readAttempts(null, storage).length, 0);
  assert.equal(deleteAttempt(null, 'gone-1', storage)?.deleted, true);
  const replayed = recordAttempt(null, {
    id: 'gone-1',
    mode: 'independent',
    outcome: 'unsuccessful',
    symptom: 'lost-trace'
  }, { now: evening, zone }, storage);
  assert.equal(replayed.attempt.deleted, true, 'replaying a create after delete does not resurrect the attempt');
  assert.equal(readAttempts(null, storage).length, 0);
}

function checkAccountsStaySeparate(): void {
  storage.data.clear();
  writeActiveAccountId('learner-a');
  log('learner-a', { id: 'a-1' });
  log(null, { id: 'guest-1' });
  assert.equal(readAttempts('learner-b', storage).length, 0);
  assert.equal(readAttempts('learner-a', storage).map(attempt => attempt.id).join(), 'a-1');
  assert.equal(claimGuestJournal('learner-a', storage), 1);
  assert.equal(readAttempts('learner-a', storage).map(attempt => attempt.id).sort().join(), 'a-1,guest-1');
  assert.equal(claimGuestJournal('learner-b', storage), 0);
  assert.equal(readAttempts('learner-b', storage).length, 0);
}

function checkSkillEvidence(): void {
  storage.data.clear();
  recordSkillEvidence(null, { kind: 'execution-edges', confirmed: true }, { now: evening, zone }, storage);
  recordSkillEvidence(null, { kind: 'execution-corners', confirmed: true }, { now: evening, zone }, storage);
  recordSkillEvidence(null, { kind: 'parity-odd', confirmed: true, scramble: 'F R2 B D\' F\' B\'' }, { now: evening, zone }, storage);
  recordSkillEvidence(null, { kind: 'parity-even', confirmed: true, scramble: 'F R2 B\' D2 F\' B' }, { now: evening, zone }, storage);
  recordSkillEvidence(null, { kind: 'parity-practice', confirmed: true }, { now: evening, zone }, storage);
  const evidence = readSkillEvidence(null, storage);
  assert.deepEqual(evidence.map(row => row.kind).sort(), [
    'execution-corners', 'execution-edges', 'parity-even', 'parity-odd', 'parity-practice'
  ]);
}

function checkConsistencyAndEvents(): void {
  storage.data.clear();
  for (let index = 1; index <= 12; index++) {
    log(null, {
      id: `cons-${index}`,
      occurredAt: `2026-06-${String(index).padStart(2, '0')}T16:00:00.000Z`,
      outcome: index % 3 === 0 ? 'solved' : 'unsuccessful',
      symptom: index % 3 === 0 ? null : 'lost-memo'
    });
  }
  const hidden = consistencyView(readAttempts(null, storage, { includeAll: true }), false);
  assert.equal(hidden, null, 'consistency stays hidden until the learner opts in');
  const shown = consistencyView(readAttempts(null, storage, { includeAll: true }), true);
  assert.equal(shown?.sampleSize, 10);
  assert.equal(shown?.successes, 4);
  assert.equal(shown?.commonSymptoms[0]?.symptom, 'lost-memo');
  assert.equal(shown?.goal, '3 successful solves in 5 attempts');

  recordAttemptMeasurement({
    id: 'first-blind',
    mode: 'independent',
    outcome: 'unsuccessful',
    occurredAt: evening.toISOString(),
    timeZone: fixture.zone,
    isTimeZoneFallback: false,
    localDate: '2026-06-09'
  }, null, storage, { firstAttempt: true });
  recordAttemptMeasurement({
    id: 'try-again',
    mode: 'independent',
    outcome: 'unsuccessful',
    occurredAt: evening.toISOString(),
    timeZone: fixture.zone,
    isTimeZoneFallback: false,
    localDate: '2026-06-10'
  }, null, storage, { recovery: true });
  recordAttemptMeasurement({
    id: 'undo-success',
    mode: 'independent',
    outcome: 'solved',
    occurredAt: evening.toISOString(),
    timeZone: fixture.zone,
    isTimeZoneFallback: false,
    localDate: '2026-06-10'
  }, null, storage, { correctedSuccess: true });
  const kinds = queuedMeasurementEvents(storage).map(event => event.kind);
  assert.ok(kinds.includes('first_attempt'));
  assert.ok(kinds.includes('recovery'));
  assert.ok(kinds.includes('corrected_success'));
  assert.equal(enqueueMeasurementEvent({
    version: 1,
    event_id: 'noop',
    kind: 'journal',
    learner_key: 'guestbrowser01',
    occurred_at: evening.toISOString(),
    time_zone: fixture.zone,
    is_time_zone_fallback: false,
    local_date: '2026-06-09',
    source_category: 'guest'
  }, storage), true);
}

function run(): void {
  checkRecoveryHypotheses();
  checkGuidedVersusIndependent();
  checkLostMemoUnsureAndParity();
  checkSameTimestampKeepsLaterAttemptFirst();
  checkRecoveryActionsEditsAndHistory();
  checkMilestoneReuseAndCorrection();
  checkJournalSuccessAndWithdrawal();
  checkDeletionReplay();
  checkAccountsStaySeparate();
  checkSkillEvidence();
  checkConsistencyAndEvents();
  console.log('retention attempts tests passed');
}

run();
