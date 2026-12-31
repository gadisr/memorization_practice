import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType, type NotationSessionData, type SessionData } from '../types.js';
import { buildDrillShare, buildSiteShare } from '../services/native-share.js';
import {
  cleanShareDestination,
  shareCopyText,
  shareGesturePayload,
  sharePreviewText
} from '../services/native-share.js';
import {
  buildResultCardFromNotation,
  buildResultCardFromRatedSession,
  buildResultCardFromTracing
} from '../services/result-card.js';
import { resultDurationCopy, resultSummaryLines } from '../services/result-summary.js';
import { sessionMode } from '../services/session-mode.js';

const SECRET = 'Private sentinel note';
const SESSION_ID = 'sess-secret-share';

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8');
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
    totalTime: 6.2,
    notes: SECRET,
    gradedAt: '2026-06-10T16:01:00.000Z',
    ...overrides
  };
}

function urlOccurrences(text: string, url: string): number {
  if (!url) return 0;
  return text.split(url).length - 1;
}

function checkOneShareTriggerAndDialogContract(): void {
  const app = read('../../src/app.ts');
  const tracing = read('../../src/ui/tracing-renderer.ts');
  const cube = read('../../src/ui/smart-cube-renderer.ts');
  const shareUi = read('../../src/ui/native-share.ts') + read('../../src/ui/result-card.ts') + read('../../src/ui/share-dialog.ts');
  const html = read('../../public/index.html');
  const css = read('../../public/site.css');
  assert.match(html, /data-native-share="site"/);
  assert.match(html, /Share site/);
  assert.doesNotMatch(app, /view === 'review'[\s\S]{0,160}startStickerReview/);
  assert.match(app, /case 'review':[\s\S]*startStickerReview\(start\.review\)/);
  assert.match(shareUi, /Share my result/);
  assert.match(shareUi, /Invite someone to practice/);
  assert.match(app, /mountResultShare|Share trigger|data-result-share/);
  assert.match(tracing, /mountResultShare|data-result-share/);
  assert.match(cube, /mountResultShare|data-result-share/);
  assert.doesNotMatch(app, /Share practice/);
  assert.doesNotMatch(tracing, /Share practice/);
  assert.doesNotMatch(cube, /Share practice/);
  assert.match(css, /#native-share-dialog[\s\S]*max-height/);
  assert.match(css, /#native-share-dialog[\s\S]*overflow:\s*auto/);
  assert.match(shareUi, /Close/);
  assert.match(shareUi, /Square/);
  assert.match(shareUi, /Story/);
}

function checkCleanPreviewAndSingleUrlPayload(): void {
  const site = buildSiteShare();
  const drill = buildDrillShare({ drill: DrillType.FLASH_PAIRS, count: 2 });
  const cleanSite = cleanShareDestination(site.url);
  const cleanDrill = cleanShareDestination(drill.url);
  assert.equal(cleanSite.includes('utm_'), false);
  assert.equal(cleanDrill.includes('utm_'), false);
  assert.equal(new URL(cleanSite).origin, 'https://blindfoldcubing.com');
  assert.equal(new URL(cleanDrill).searchParams.get('drill'), 'FLASH_PAIRS');
  assert.equal(new URL(cleanDrill).searchParams.get('count'), '2');
  assert.match(site.url, /utm_source=blindfoldcubing/);
  assert.match(drill.url, /utm_campaign=drill/);

  const preview = sharePreviewText(site);
  assert.equal(preview.includes('utm_'), false);
  assert.equal(preview.includes(site.url), false);
  const copied = shareCopyText(site);
  assert.equal(urlOccurrences(copied, site.url), 1);
  const gesture = shareGesturePayload(site);
  assert.equal(gesture.url, site.url);
  assert.equal((gesture.text ?? '').includes(site.url), false);
  assert.equal(urlOccurrences(`${gesture.text ?? ''} ${gesture.url ?? ''}`, site.url), 1);

  const card = buildResultCardFromRatedSession(ratedSession());
  assert.equal(card.copyText.includes(SECRET), false);
  assert.equal(urlOccurrences(card.copyText, card.invitationUrl), 1);
  assert.equal(card.invitationUrl.includes('utm_source=blindfoldcubing'), true);
}

function checkSharedDurationAndScoreCopy(): void {
  const short = notationSession();
  assert.equal(sessionMode({
    drillType: DrillType.EDGE_NOTATION_DRILL,
    averageTime: 0,
    totalPieces: 5
  }), 'short');
  const screen = resultSummaryLines({
    correctCount: 4,
    totalCount: 5,
    accuracy: 80,
    missedLetters: ['b'],
    drillType: DrillType.EDGE_NOTATION_DRILL,
    totalPieces: 5,
    averageTimeSeconds: 0,
    totalTimeSeconds: 6.2
  });
  assert.equal(screen[0], '4 / 5 correct');
  assert.equal(screen.some(line => /per (sticker|piece)|\/s|speed/i.test(line)), false);
  assert.equal(screen.some(line => /informational/i.test(line)), true);

  const duration = resultDurationCopy({
    drillType: DrillType.EDGE_NOTATION_DRILL,
    averageTime: 0,
    totalTime: 6.2,
    totalPieces: 5
  });
  assert.equal(duration.comparable, false);
  assert.match(duration.modeLabel, /untimed|short/i);
  assert.equal(duration.competitive.length, 0);
  assert.match(duration.informational.join(' '), /informational/i);

  const card = buildResultCardFromNotation(short);
  assert.match(card.scoreValue, /4\s*\/\s*5/);
  assert.match(card.modeLabel, /untimed|short/i);
  assert.equal(/s per (piece|sticker)/i.test(card.details.join(' ')), false);
  assert.match(card.details.join(' ') + ' ' + card.copyText, /informational/i);
  assert.equal(card.copyText.includes(SECRET), false);

  const timed = resultDurationCopy({
    drillType: DrillType.FLASH_PAIRS,
    averageTime: 1.3,
    totalTime: 2.6,
    pairCount: 2
  });
  assert.equal(timed.comparable, true);
  assert.match(timed.competitive.join(' '), /2\.6|1\.30s per pair/);

  const untimedPairs = buildResultCardFromRatedSession(ratedSession({ averageTime: 0, totalTime: 0 }));
  assert.match(untimedPairs.modeLabel, /untimed/i);
  assert.equal(/s per pair/i.test(untimedPairs.details.join(' ')), false);

  const full = buildResultCardFromNotation(notationSession({
    totalPieces: 24,
    correctCount: 22,
    accuracy: 91.666,
    averageTime: 1.25,
    totalTime: 30
  }));
  assert.match(full.details.join(' '), /1\.25s per (piece|sticker)/);
}

function checkFamilyTimingAndScoreContracts(): void {
  const review = buildResultCardFromNotation(notationSession({
    isReview: true,
    averageTime: 2.2,
    totalTime: 17
  }));
  assert.match(review.modeLabel, /untimed|review/i);
  assert.equal(/s per (piece|sticker)/i.test(review.details.join(' ')), false);

  const retry = buildResultCardFromNotation(notationSession({ isCorrection: true, averageTime: 1.1, totalTime: 5 }));
  assert.match(retry.modeLabel, /retry|correction/i);
  assert.equal(/s per (piece|sticker)/i.test(retry.details.join(' ')), false);

  const tracing = buildResultCardFromTracing({
    drillType: DrillType.EDGE_TRACING_DRILL,
    isCorrect: false,
    score: 40,
    totalTime: 18.5,
    scramble: "R U R' U'",
    notes: SECRET
  });
  assert.match(tracing.scoreValue, /40/);
  assert.match(tracing.details.join(' '), /1 scramble/);
  assert.match(tracing.details.join(' ') + tracing.copyText, /informational/i);
  assert.equal(tracing.copyText.includes(SECRET), false);
  assert.equal(tracing.copyText.includes("R U R'"), false);

  const memo = buildResultCardFromRatedSession(ratedSession({
    drillType: DrillType.EDGE_MEMORIZATION,
    pairCount: 4,
    recallAccuracy: 75
  }));
  assert.match(memo.details.join(' '), /4 pairs/);

  const cube = buildResultCardFromRatedSession(ratedSession({
    drillType: DrillType.LETTER_EXECUTION,
    pairCount: 3,
    pairs: [{ pair: 'A', displayOrder: 0 }, { pair: 'B', displayOrder: 1 }, { pair: 'C', displayOrder: 2 }],
    timings: [1.1, 1.4],
    averageTime: 1.25,
    recallAccuracy: 66.6,
    recallValidation: {
      isOrderRequired: true,
      correctPairs: ['A', 'C'],
      incorrectPairs: [],
      missedPairs: ['B'],
      extraPairs: [],
      accuracy: 66.6
    }
  }));
  assert.match(cube.scoreValue, /2\s*\/\s*3/);
  assert.match(cube.details.join(' '), /Skipped 1|skipped/i);

  const uniform = buildResultCardFromRatedSession(ratedSession({
    drillType: DrillType.ALGORITHM_DRILL,
    pairCount: 2,
    recallAccuracy: 100,
    pairs: [{ pair: 'Parity', displayOrder: 0 }, { pair: 'Parity', displayOrder: 1 }]
  }));
  assert.equal(uniform.scoreLabel, 'Repetitions');
  assert.ok(uniform.details.includes('Parity'));

  const mixed = buildResultCardFromRatedSession(ratedSession({
    drillType: DrillType.ALGORITHM_DRILL,
    pairCount: 2,
    recallAccuracy: 100,
    pairs: [{ pair: 'Edge swap', displayOrder: 0 }, { pair: 'Parity', displayOrder: 1 }]
  }));
  assert.ok(mixed.details.includes('Mixed algorithms'));

  const blind = buildResultCardFromRatedSession(ratedSession({
    drillType: DrillType.BLIND_SEQUENCE,
    pairCount: 4,
    recallAccuracy: 50
  }));
  assert.match(blind.drillName, /Blind Sequence/);
}

function checkPrivateNoteStatesAndTallySeparation(): void {
  const notes = read('../../src/ui/drill-feedback.ts');
  const product = read('../../src/ui/product-feedback.ts');
  const html = read('../../public/index.html');
  assert.match(notes, /Add a private note/);
  assert.match(notes, /Save changes/);
  assert.match(notes, /Cancel/);
  assert.match(notes, /Edit/);
  assert.match(notes, /Remove/);
  assert.match(html, /Add a private note/);
  assert.doesNotMatch(notes, /tally\.so|TALLY_FORM_ID|Give feedback on this drill/);
  assert.match(product, /Give feedback on this drill/);
  assert.doesNotMatch(product, /bld_drill_feedback|saveFeedback/);
  const tracing = read('../../src/ui/tracing-renderer.ts');
  const cube = read('../../src/ui/smart-cube-renderer.ts');
  assert.match(tracing, /Add a private note/);
  assert.match(cube, /Add a private note/);
}

const checks = [
  checkOneShareTriggerAndDialogContract,
  checkCleanPreviewAndSingleUrlPayload,
  checkSharedDurationAndScoreCopy,
  checkFamilyTimingAndScoreContracts,
  checkPrivateNoteStatesAndTallySeparation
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
  console.error(`ux-sharing: ${failed} failed`);
  process.exit(1);
}
console.log('UX sharing tests passed');
