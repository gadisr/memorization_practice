import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType } from '../types.js';
import {
  UNDO_WINDOW_MS,
  continueHref,
  continueHrefFromSearch,
  formatSaveStatus,
  resultSummaryLines,
  undoWindowOpen
} from '../services/result-summary.js';

const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
const notation = readFileSync(new URL('../../src/ui/notation-renderer.ts', import.meta.url), 'utf8');
const tracing = readFileSync(new URL('../../src/ui/tracing-renderer.ts', import.meta.url), 'utf8');
const cube = readFileSync(new URL('../../src/ui/smart-cube-renderer.ts', import.meta.url), 'utf8');
const sessions = readFileSync(new URL('../../src/storage/session-storage.ts', import.meta.url), 'utf8');
const notationStore = readFileSync(new URL('../../src/storage/notation-storage.ts', import.meta.url), 'utf8');
const adapter = readFileSync(new URL('../../src/storage/storage-adapter.ts', import.meta.url), 'utf8');
const manager = readFileSync(new URL('../../src/services/notation-session-manager.ts', import.meta.url), 'utf8');
const pairs = readFileSync(new URL('../../src/services/session-manager.ts', import.meta.url), 'utf8');

const notationResults = home.slice(home.indexOf('id="notation-results-screen"'), home.indexOf('id="stats-screen"'));
const rating = home.slice(home.indexOf('id="rating-screen"'), home.indexOf('id="notation-screen"'));

function checkCompactResultMarkup(): void {
  assert.match(notationResults, /id="notation-result-summary"|id="result-summary"/);
  assert.match(notationResults, /Continue/);
  assert.match(notationResults, /Practice again/);
  assert.match(notationResults, /Review answers/);
  assert.match(notationResults, /Add a private note/);
  assert.match(notationResults, /Undo save|Discard result/);
  assert.doesNotMatch(notationResults, /Save & Continue/);
  assert.match(rating, /id="recall-text-input"/);
  assert.match(rating, /id="quality-rating"/);
  assert.match(rating, /Continue/);
  assert.match(rating, /Practice again/);
  assert.doesNotMatch(rating, /Save Session \(Enter\)/);
}

function checkSummaryCopyAndTiming(): void {
  assert.deepEqual(resultSummaryLines({
    correctCount: 4,
    totalCount: 5,
    accuracy: 80,
    missedLetters: ['p'],
    drillType: DrillType.EDGE_NOTATION_DRILL,
    totalPieces: 5,
    averageTimeSeconds: 1.2,
    totalTimeSeconds: 6
  }), [
    '4 / 5 correct',
    '80% accuracy',
    'You missed P.',
    'Elapsed 6.0s (informational)'
  ]);
  const timed = resultSummaryLines({
    correctCount: 8,
    totalCount: 8,
    accuracy: 100,
    drillType: DrillType.FLASH_PAIRS,
    pairCount: 8,
    averageTimeSeconds: 2,
    totalTimeSeconds: 16
  });
  assert.equal(timed[0], '8 / 8 correct');
  assert.match(timed.join(' '), /16\.0s/);
}

function checkSaveStatusLabels(): void {
  assert.equal(formatSaveStatus('saving'), 'Saving');
  assert.equal(formatSaveStatus('saved-device'), 'Saved on this device');
  assert.equal(formatSaveStatus('saved'), 'Saved');
  assert.equal(formatSaveStatus('pending-sync'), 'Pending sync');
  assert.equal(formatSaveStatus('failed'), 'Save failed');
}

function checkContinueNavigation(): void {
  assert.equal(continueHref({ lessonHref: '/lettering-system.html', lessonNumber: 2 }), '/lettering-system.html');
  assert.equal(continueHref({ fromPlan: true, planHref: '/drill?activity=daily-plan' }), '/drill?activity=daily-plan');
  assert.equal(continueHref({}), '/stats');
  assert.equal(continueHrefFromSearch('?activity=daily-plan'), '/drill?activity=daily-plan');
  assert.equal(continueHrefFromSearch('?activity=daily-drill'), '/drill?activity=daily-plan');
  assert.equal(continueHrefFromSearch('?drill=EDGE_TRACING_DRILL'), '/stats');
}

function checkUndoWindow(): void {
  assert.equal(UNDO_WINDOW_MS, 15 * 60 * 1000);
  assert.equal(undoWindowOpen(1_000, 1_000 + UNDO_WINDOW_MS), true);
  assert.equal(undoWindowOpen(1_000, 1_000 + UNDO_WINDOW_MS + 1), false);
}

function checkAutomaticSaveAndOwnerSafeUndoContracts(): void {
  assert.match(app, /persistNotationOnce|finalizeNotationSession|autoSaveNotation|saveGradedNotation/);
  assert.match(app, /paintSaveStatus/);
  assert.match(readFileSync(new URL('../../src/services/result-summary.ts', import.meta.url), 'utf8'), /Saving|Saved on this device|Pending sync|Save failed/);
  assert.match(app, /Undo save|Discard result/);
  assert.match(app, /retry-save-notation-btn|retry-save-btn/);
  assert.match(app, /function practiceAgain\(\): void \{[\s\S]*?void handleStartSession\(\);/);
  assert.match(manager, /snapshot|completedSession/);
  assert.match(pairs, /gradeSession/);
  assert.match(sessions, /existing|some\(session => session\.id/);
  assert.match(notationStore, /saveNotationSession/);
  assert.match(adapter, /deleteSession|discardSession|undoSession/);
  assert.match(tracing, /Continue|Practice again|Undo save|Discard result/);
  assert.match(cube, /Continue|Practice again|Undo save|Discard result/);
  assert.match(notation, /Review answers|result-review/);
}

checkCompactResultMarkup();
checkSummaryCopyAndTiming();
checkSaveStatusLabels();
checkContinueNavigation();
checkUndoWindow();
checkAutomaticSaveAndOwnerSafeUndoContracts();
console.log('UX results tests passed');
