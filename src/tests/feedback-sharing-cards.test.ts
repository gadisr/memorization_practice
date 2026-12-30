// Result cards: real grade models, allowlisted copy, PNG sizes and privacy

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DRILL_CONFIGS } from '../config/drill-config.js';
import { gradeSequence } from '../services/execution-tracker.js';
import { sessionMode } from '../services/session-mode.js';
import {
  RESULT_CARD_FILENAME,
  RESULT_CARD_SITE,
  RESULT_CARD_SQUARE,
  RESULT_CARD_STORY,
  buildResultCardFromHistory,
  buildResultCardFromNotation,
  buildResultCardFromRatedSession,
  buildResultCardFromTracing,
  cardLayoutSize,
  finiteCardNumber,
  installedDrillCardSupport,
  resultCardCopyText,
  wrapCardLabel
} from '../services/result-card.js';
import { DrillType, type NotationSessionData, type SessionData } from '../types.js';

const SECRET = 'Private sentinel note';
const SCRAMBLE = "R U R' U' F2";
const SESSION_ID = 'sess-secret-card';

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

function ratedSession(overrides: Partial<SessionData> = {}): SessionData {
  return {
    id: SESSION_ID,
    date: '2026-06-10T16:00:00.000Z',
    drillType: DrillType.FLASH_PAIRS,
    pairCount: 2,
    pairs: [{ pair: 'AB', displayOrder: 0 }, { pair: 'CD', displayOrder: 1 }],
    timings: [1.2, 1.4],
    averageTime: 1.3,
    totalTime: 2.6,
    recallAccuracy: 50,
    userRecall: 'AB',
    recallValidation: {
      isOrderRequired: false,
      correctPairs: ['AB'],
      incorrectPairs: [],
      missedPairs: ['CD'],
      extraPairs: [],
      accuracy: 50
    },
    vividness: 3,
    notes: SECRET,
    gradedAt: '2026-06-10T16:01:00.000Z',
    ...overrides
  };
}

function notationSession(overrides: Partial<NotationSessionData> = {}): NotationSessionData {
  return {
    id: SESSION_ID,
    date: '2026-06-10T16:00:00.000Z',
    drillType: DrillType.EDGE_NOTATION_DRILL,
    attempts: [
      { pieceColors: ['white', 'green'], correctAnswer: 'a', userAnswer: 'a', isCorrect: true, timeSeconds: 1.1 },
      { pieceColors: ['white', 'red'], correctAnswer: 'b', userAnswer: 'c', isCorrect: false, timeSeconds: 1.4 }
    ],
    totalPieces: 5,
    correctCount: 4,
    accuracy: 80,
    averageTime: 0,
    totalTime: 0,
    notes: SECRET,
    gradedAt: '2026-06-10T16:01:00.000Z',
    ...overrides
  };
}

function assertNoPrivateLeak(text: string): void {
  assert.equal(text.includes(SECRET), false);
  assert.equal(text.includes(SCRAMBLE), false);
  assert.equal(text.includes(SESSION_ID), false);
  assert.equal(text.includes('learner@example.com'), false);
  assert.equal(/personal best|streak|rank|physical solve/i.test(text), false);
}

function checkLayoutsAndFilename(): void {
  assert.deepEqual(RESULT_CARD_SQUARE, { width: 1080, height: 1080 });
  assert.deepEqual(RESULT_CARD_STORY, { width: 1080, height: 1920 });
  assert.deepEqual(cardLayoutSize('square'), RESULT_CARD_SQUARE);
  assert.deepEqual(cardLayoutSize('story'), RESULT_CARD_STORY);
  assert.equal(RESULT_CARD_FILENAME, 'blindfoldcubing-result.png');
  assert.equal(RESULT_CARD_SITE, 'blindfoldcubing.com');
  assert.equal(finiteCardNumber(Number.NaN), null);
  assert.equal(finiteCardNumber(Number.POSITIVE_INFINITY), null);
  assert.equal(finiteCardNumber(-3), null);
  assert.equal(finiteCardNumber('12'), null);
  assert.equal(finiteCardNumber(0), 0);
  const wrapped = wrapCardLabel('Letter Execution (Smart Cube) with an unusually long practice label', 18);
  assert.equal(wrapped.length > 1, true);
  wrapped.forEach(line => assert.equal(line.length <= 18, true));
}

function checkEveryInstalledDrillMappedOrFallback(): void {
  const kinds = [...DRILL_CONFIGS.keys()];
  assert.equal(kinds.includes(DrillType.FLASH_PAIRS), true);
  assert.equal(kinds.includes(DrillType.EDGE_NOTATION_DRILL), true);
  assert.equal(kinds.includes(DrillType.CORNER_NOTATION_DRILL), true);
  assert.equal(kinds.includes(DrillType.EDGE_TRACING_DRILL), true);
  assert.equal(kinds.includes(DrillType.CORNER_TRACING_DRILL), true);
  assert.equal(kinds.includes(DrillType.EDGE_MEMORIZATION), true);
  assert.equal(kinds.includes(DrillType.CORNER_MEMORIZATION), true);
  assert.equal(kinds.includes(DrillType.LETTER_EXECUTION), true);
  assert.equal(kinds.includes(DrillType.BLIND_SEQUENCE), true);
  for (const drill of kinds) {
    const support = installedDrillCardSupport(drill);
    assert.equal(support === 'mapped' || support === 'fallback', true, drill);
  }
  assert.equal(installedDrillCardSupport('ALGORITHMS'), 'fallback');
  assert.equal(installedDrillCardSupport('NOT_A_DRILL'), 'fallback');
}

function checkRatedAndMemorizationModels(): void {
  const flash = buildResultCardFromRatedSession(ratedSession());
  assert.equal(flash.kind, 'result');
  assert.equal(flash.drill, DrillType.FLASH_PAIRS);
  assert.equal(flash.drillName, 'Flash Pairs');
  assert.match(flash.scoreValue, /50/);
  assert.match(flash.details.join(' '), /2 pairs/);
  assert.equal(flash.copyText.includes(RESULT_CARD_SITE), true);
  assertNoPrivateLeak(flash.copyText);
  assert.equal(Object.isFrozen(flash), true);

  const memo = buildResultCardFromRatedSession(ratedSession({
    drillType: DrillType.EDGE_MEMORIZATION,
    pairCount: 4,
    recallAccuracy: 75
  }));
  assert.equal(memo.drillName, 'Edge Memorization');
  assert.match(memo.details.join(' '), /4 pairs/);
  assert.match(memo.scoreValue, /75/);

  const untimed = buildResultCardFromRatedSession(ratedSession({ averageTime: 0, totalTime: 0 }));
  assert.equal(sessionMode({ drillType: DrillType.FLASH_PAIRS, averageTime: 0, pairCount: 8 }), 'untimed');
  assert.match(untimed.modeLabel ?? '', /untimed/i);
  assert.equal(/s per pair|average time/i.test(untimed.details.join(' ')), false);

  const invalid = buildResultCardFromRatedSession(ratedSession({
    recallAccuracy: Number.NaN,
    averageTime: Number.POSITIVE_INFINITY,
    pairCount: Number.NaN
  }));
  assert.equal(invalid.kind, 'invitation');
  assert.match(invalid.copyText, /Flash Pairs|practice/i);
  assertNoPrivateLeak(invalid.copyText);
}

function checkNotationShortReviewAndRetry(): void {
  const shortSet = buildResultCardFromNotation(notationSession({ totalPieces: 5, correctCount: 4, accuracy: 80, averageTime: 0 }));
  assert.equal(shortSet.kind, 'result');
  assert.match(shortSet.scoreValue, /4\s*\/\s*5/);
  assert.match(shortSet.details.join(' '), /5 stickers|5 pieces/);
  assert.match(shortSet.modeLabel ?? '', /untimed|short/i);
  assert.equal(/s per (piece|sticker)/i.test(shortSet.details.join(' ')), false);
  assertNoPrivateLeak(shortSet.copyText);

  const review = buildResultCardFromNotation(notationSession({
    drillType: DrillType.CORNER_NOTATION_DRILL,
    totalPieces: 8,
    correctCount: 6,
    accuracy: 75,
    isReview: true,
    averageTime: 2.2
  }));
  assert.match(review.modeLabel ?? '', /untimed|review/i);
  assert.equal(/s per (piece|sticker)/i.test(review.details.join(' ')), false);

  const retry = buildResultCardFromNotation(notationSession({ isCorrection: true, averageTime: 1.1 }));
  assert.match(retry.modeLabel ?? '', /retry|correction/i);
  assert.equal(/s per (piece|sticker)/i.test(retry.details.join(' ')), false);

  const full = buildResultCardFromNotation(notationSession({
    totalPieces: 24,
    correctCount: 22,
    accuracy: 91.666,
    averageTime: 1.25
  }));
  assert.match(full.details.join(' '), /1\.25s per (piece|sticker)/);
}

function checkTracingAndSmartCubeGradeModels(): void {
  const live = buildResultCardFromTracing({
    drillType: DrillType.EDGE_TRACING_DRILL,
    isCorrect: false,
    score: 40,
    totalTime: 18.5,
    scramble: SCRAMBLE,
    notes: SECRET
  });
  assert.equal(live.kind, 'result');
  assert.match(live.scoreValue, /40/);
  assert.match(live.details.join(' '), /1 scramble/);
  assertNoPrivateLeak(live.copyText);

  const history = buildResultCardFromTracing({
    drillType: DrillType.CORNER_TRACING_DRILL,
    isCorrect: true,
    scramble: SCRAMBLE
  });
  assert.match(history.scoreValue, /Correct/i);
  assert.equal(history.scoreValue.includes('40'), false);
  assertNoPrivateLeak(history.copyText);

  const correction = buildResultCardFromTracing({
    drillType: DrillType.EDGE_TRACING_DRILL,
    isCorrect: false,
    isCorrection: true,
    score: 0
  });
  assert.match(correction.modeLabel ?? '', /retry|correction/i);

  const grade = gradeSequence(['A', 'B', 'C'], [
    { letter: 'A', seconds: 1.1 },
    { letter: null, seconds: 0.8 },
    { letter: 'C', seconds: 1.4 }
  ]);
  const cube = buildResultCardFromRatedSession(ratedSession({
    drillType: DrillType.LETTER_EXECUTION,
    pairCount: 3,
    pairs: [{ pair: 'A', displayOrder: 0 }, { pair: 'B', displayOrder: 1 }, { pair: 'C', displayOrder: 2 }],
    timings: [1.1, 1.4],
    averageTime: 1.25,
    recallAccuracy: grade.accuracy,
    recallValidation: {
      isOrderRequired: true,
      correctPairs: grade.rows.filter(row => row.isCorrect).map(row => row.target),
      incorrectPairs: [],
      missedPairs: ['B'],
      extraPairs: [],
      accuracy: grade.accuracy
    },
    notes: SECRET
  }));
  assert.equal(cube.drillName.includes('Letter Execution'), true);
  assert.match(cube.scoreValue, /2\s*\/\s*3/);
  assert.match(cube.details.join(' '), /3 letters/);
  assert.match(cube.details.join(' '), /Skipped 1|skipped/i);
  assertNoPrivateLeak(cube.copyText);
  for (const [first, label] of [['Parity', 'Parity'], ['Edge swap', 'Mixed algorithms'], [SECRET, '']]) {
    const card = buildResultCardFromRatedSession(ratedSession({
      drillType: DrillType.ALGORITHM_DRILL, pairCount: 2, recallAccuracy: 100,
      pairs: [{ pair: first, displayOrder: 0 }, { pair: 'Parity', displayOrder: 1 }]
    }));
    assert.equal(card.scoreLabel, 'Repetitions');
    assert.ok(card.details.includes('2 repetitions'));
    if (label) assert.ok(card.details.includes(label));
    assertNoPrivateLeak(card.copyText);
  }
}

function checkHistoryFallbackAndAlgorithmsRows(): void {
  const legacy = buildResultCardFromHistory({
    drillType: DrillType.FLASH_PAIRS,
    id: SESSION_ID,
    notes: SECRET
  });
  assert.equal(legacy.kind, 'invitation');
  assert.match(legacy.copyText, /same kind|practice/i);
  assertNoPrivateLeak(legacy.copyText);

  const unknown = buildResultCardFromHistory({
    drillType: 'ALGORITHMS',
    accuracy: 100,
    pairCount: 6,
    notes: SECRET,
    algorithmName: 'Sexy Move',
    skipped: 1,
    rows: [
      { algorithm: 'Sexy Move', skipped: false, correct: true, seconds: 1.2 },
      { algorithm: 'Sexy Move', skipped: true, correct: false, seconds: 0.4 },
      { algorithm: 'Sune', skipped: false, correct: false, seconds: 2.5 }
    ]
  });
  assert.equal(unknown.kind, 'invitation');
  assert.equal(unknown.copyText.includes('Sexy Move'), false);
  assertNoPrivateLeak(unknown.copyText);

  const matching = buildResultCardFromHistory(ratedSession({ recallAccuracy: 50, pairCount: 2 }));
  const result = buildResultCardFromRatedSession(ratedSession({ recallAccuracy: 50, pairCount: 2 }));
  assert.equal(matching.copyText, result.copyText);
}

function checkSourceIsolationAndCopy(): void {
  const service = read('src/services/result-card.ts') + read('src/ui/result-card.ts') + read('src/ui/share-dialog.ts');
  assert.match(service, /createObjectURL|toBlob/);
  assert.match(service, /revokeObjectURL/);
  assert.match(service, /canShare/);
  assert.match(service, /blindfoldcubing-result\.png/);
  assert.match(service, /1080/);
  assert.match(service, /1920/);
  assert.match(read('src/services/result-card.ts'), /logo\.svg|\/media\/logo/);
  assert.doesNotMatch(service, /location\.href/);
  assert.doesNotMatch(service, /bld_drill_feedback/);
  assert.doesNotMatch(service, /drill-feedback-local/);
  const notes = read('src/ui/drill-feedback.ts');
  assert.doesNotMatch(notes, /Share result|result-card/);
  const product = read('src/ui/product-feedback.ts');
  assert.doesNotMatch(product, /Share result|result-card/);
  const worker = read('public/sw.js');
  assert.doesNotMatch(worker, /tally\.so/);
  const privacy = read('public/privacy.html');
  assert.match(privacy, /Share result|result card/i);
  const copy = resultCardCopyText(buildResultCardFromRatedSession(ratedSession()));
  assert.equal(copy.includes('Flash Pairs'), true);
  assert.equal(copy.includes(RESULT_CARD_SITE), true);
  assertNoPrivateLeak(copy);
}

const checks = [
  checkLayoutsAndFilename,
  checkEveryInstalledDrillMappedOrFallback,
  checkRatedAndMemorizationModels,
  checkNotationShortReviewAndRetry,
  checkTracingAndSmartCubeGradeModels,
  checkHistoryFallbackAndAlgorithmsRows,
  checkSourceIsolationAndCopy
];

let failed = 0;
for (const check of checks) {
  try {
    check();
  } catch (error) {
    failed += 1;
    console.error(check.name, error);
  }
}
if (failed) {
  console.error(`feedback-sharing-cards: ${failed} failed`);
  process.exit(1);
}
console.log('feedback-sharing-cards tests passed');
