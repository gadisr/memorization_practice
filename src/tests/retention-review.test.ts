// Spaced sticker review: identity, schedule, due set, guest storage, corrections and discard

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType, type EdgePiece, type NotationAttempt } from '../types.js';
import {
  COMFORTABLE_SECONDS,
  SCHEME_VERSION,
  identityFromPiece,
  reviewStickerFromPiece,
  stickerKey
} from '../services/sticker-identity.js';
import {
  REVIEW_INTERVALS,
  reduceReviewEvents,
  type ReviewEvent,
  type ReviewRecord
} from '../services/review-reducer.js';
import { REVIEW_DUE_LIMIT, REVIEW_SET_SIZE, selectReviewSet } from '../services/review-selector.js';
import { reinsertMissedPrompt } from '../services/review-reinsert.js';
import {
  claimGuestReviewEvents,
  commitSessionReview,
  dropSessionReview,
  readReviewEvents,
  recordReviewEvent
} from '../storage/sticker-review-local.js';
import { addCalendarDays } from '../utils/local-date.js';
import {
  createNotationSession,
  finalizeNotationSession,
  gradeNotationSession,
  recordAttempt,
  cancelNotationSession
} from '../services/notation-session-manager.js';

interface FixtureSticker {
  kind: 'edge' | 'corner';
  pieceId: string;
  askedSide: string;
  letter: string;
  colors: string[];
}

const fixture = JSON.parse(readFileSync(new URL('../../src/tests/fixtures/sticker-review.json', import.meta.url), 'utf8')) as {
  scheme: string;
  today: string;
  zone: string;
  edgeA: FixtureSticker;
  edgeQ: FixtureSticker;
  cornerA: FixtureSticker;
};

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
}

const storage = new MemoryStorage();
let nextEvent = 0;

function event(overrides: Partial<ReviewEvent> & { sticker?: FixtureSticker } = {}): ReviewEvent {
  const sticker = overrides.sticker ?? fixture.edgeA;
  const { sticker: _ignored, ...rest } = overrides;
  nextEvent += 1;
  return {
    version: 1,
    id: rest.id ?? `review-${nextEvent}`,
    scheme: rest.scheme ?? fixture.scheme,
    kind: rest.kind ?? sticker.kind,
    pieceId: rest.pieceId ?? sticker.pieceId,
    askedSide: rest.askedSide ?? sticker.askedSide,
    letter: rest.letter ?? sticker.letter,
    userAnswer: rest.userAnswer ?? sticker.letter,
    isCorrect: rest.isCorrect ?? true,
    isCorrection: rest.isCorrection ?? false,
    isTimed: rest.isTimed ?? true,
    timeSeconds: rest.timeSeconds === undefined ? 1.2 : rest.timeSeconds,
    occurredAt: rest.occurredAt ?? `${fixture.today}T15:00:00.000Z`,
    timeZone: rest.timeZone ?? fixture.zone,
    isTimeZoneFallback: rest.isTimeZoneFallback ?? false,
    localDate: rest.localDate ?? fixture.today,
    sessionId: rest.sessionId ?? 'session-1',
    tentative: rest.tentative ?? false
  };
}

function recordOf(events: ReviewEvent[], sticker: FixtureSticker = fixture.edgeA): ReviewRecord | undefined {
  return reduceReviewEvents(events).find(record => record.key === stickerKey({ ...sticker, scheme: fixture.scheme }));
}

function edgeCatalog() {
  const pieces = JSON.parse(readFileSync(new URL('../../public/data/edge-notation.json', import.meta.url), 'utf8')) as EdgePiece[];
  return pieces.map(piece => reviewStickerFromPiece('edge', piece));
}

function checkIdentity(): void {
  assert.equal(SCHEME_VERSION, fixture.scheme);
  assert.equal(COMFORTABLE_SECONDS, 3);

  const edge = identityFromPiece('edge', { colors: ['white', 'blue'] });
  const opposite = identityFromPiece('edge', { colors: ['blue', 'white'] });
  const corner = identityFromPiece('corner', { colors: ['white', 'orange', 'blue'] });
  assert.deepEqual(edge, { scheme: SCHEME_VERSION, kind: 'edge', pieceId: fixture.edgeA.pieceId, askedSide: 'white' });
  assert.equal(stickerKey(edge), stickerKey({ ...fixture.edgeA, scheme: SCHEME_VERSION }));
  assert.notEqual(stickerKey(edge), stickerKey(opposite), 'the asked side is part of the sticker');
  assert.notEqual(stickerKey(edge), stickerKey(corner), 'an edge letter and a corner letter stay separate');
  assert.notEqual(
    stickerKey(edge),
    stickerKey({ ...edge, scheme: 'other-scheme' }),
    'a scheme change cannot reuse the old history'
  );
}

function checkSpacing(): void {
  assert.deepEqual([...REVIEW_INTERVALS], [1, 3, 7, 14, 30]);
  const days = ['2026-06-10', '2026-06-11', '2026-06-14', '2026-06-21', '2026-07-05', '2026-08-04'];
  const events: ReviewEvent[] = [];
  days.slice(0, 5).forEach((localDate, index) => {
    events.push(event({
      id: `comfort-${index + 1}`,
      localDate,
      occurredAt: `${localDate}T15:00:00.000Z`
    }));
    const record = recordOf(events)!;
    assert.equal(record.comfortableStreak, index + 1);
    assert.equal(record.nextDueDate, addCalendarDays(localDate, REVIEW_INTERVALS[Math.min(index, 4)]));
  });
  events.push(event({ id: 'comfort-6', localDate: '2026-08-04', occurredAt: '2026-08-04T15:00:00.000Z' }));
  assert.equal(recordOf(events)!.nextDueDate, addCalendarDays('2026-08-04', 30));
}

function checkSameDayMissAndSlow(): void {
  const first = event({ id: 'day-1' });
  const secondComfort = event({ id: 'day-2', occurredAt: '2026-06-10T16:00:00.000Z' });
  let records = reduceReviewEvents([first, secondComfort]);
  assert.equal(recordOf([first, secondComfort])!.comfortableStreak, 1, 'one comfortable advance per local day');
  assert.equal(recordOf([first, secondComfort])!.nextDueDate, '2026-06-11');

  const miss = event({
    id: 'day-miss',
    isCorrect: false,
    userAnswer: 'b',
    occurredAt: '2026-06-10T17:00:00.000Z'
  });
  const afterMiss = recordOf([first, secondComfort, miss])!;
  assert.equal(afterMiss.comfortableStreak, 0);
  assert.equal(afterMiss.nextDueDate, '2026-06-11');
  assert.equal(afterMiss.lastMissAt, miss.occurredAt);

  const slow = recordOf([event({ id: 'slow', timeSeconds: 3.01 })])!;
  assert.equal(slow.comfortableStreak, 0);
  assert.equal(slow.nextDueDate, '2026-06-11');

  const untimed = recordOf([event({ id: 'untimed', isTimed: false, timeSeconds: 0.4 })])!;
  assert.equal(untimed.comfortableStreak, 0);
  assert.equal(untimed.nextDueDate, '2026-06-11');

  const missing = recordOf([event({ id: 'missing-time', timeSeconds: null })])!;
  assert.equal(missing.comfortableStreak, 0);

  const correction = recordOf([
    event({ id: 'base', localDate: '2026-06-09', occurredAt: '2026-06-09T15:00:00.000Z' }),
    event({ id: 'retry', isCorrection: true, isTimed: false, occurredAt: '2026-06-10T15:00:00.000Z' })
  ])!;
  assert.equal(correction.comfortableStreak, 1, 'a correction does not advance the streak');
  assert.equal(correction.nextDueDate, '2026-06-11');
  void records;
}

function checkOutOfOrder(): void {
  const later = event({ id: 'later', localDate: '2026-06-14', occurredAt: '2026-06-14T15:00:00.000Z' });
  const earlier = event({ id: 'earlier', localDate: '2026-06-10', occurredAt: '2026-06-10T15:00:00.000Z' });
  const replayed = recordOf([later, earlier])!;
  const ordered = recordOf([earlier, later])!;
  assert.deepEqual(replayed, ordered);
  assert.equal(replayed.comfortableStreak, 2);
  assert.equal(replayed.nextDueDate, addCalendarDays('2026-06-14', 3));
  assert.equal(replayed.lastProcessedAttemptId, 'later');
}

function checkDueSet(): void {
  const catalog = edgeCatalog();
  assert.equal(catalog.length, 24);
  const due = catalog.slice(0, 2);
  const records: ReviewRecord[] = due.map((sticker, index) => ({
    key: sticker.key,
    scheme: sticker.scheme,
    kind: sticker.kind,
    pieceId: sticker.pieceId,
    askedSide: sticker.askedSide,
    letter: sticker.letter,
    nextDueDate: index === 0 ? '2026-06-01' : '2026-06-08',
    lastReviewedAt: '2026-06-01T12:00:00.000Z',
    comfortableStreak: 0,
    lastMissAt: index === 0 ? '2026-06-09T12:00:00.000Z' : '2026-06-08T12:00:00.000Z',
    lastProcessedAttemptId: `due-${index}`,
    lastComfortableDate: null
  }));
  const first = selectReviewSet({
    catalog, records, localDate: fixture.today, seed: 'guest|2026-06-10|edge|speffz-1'
  });
  const second = selectReviewSet({
    catalog, records, localDate: fixture.today, seed: 'guest|2026-06-10|edge|speffz-1'
  });
  assert.equal(first.pieces.length, REVIEW_SET_SIZE);
  assert.equal(REVIEW_DUE_LIMIT, 6);
  assert.deepEqual(first.pieces.map(piece => piece.key), second.pieces.map(piece => piece.key));
  assert.deepEqual(first.pieces.slice(0, 2).map(piece => piece.key), [due[0].key, due[1].key]);
  assert.equal(new Set(first.pieces.map(piece => piece.key)).size, 8);
  assert.equal(first.isMixedPractice, false);

  const empty = selectReviewSet({
    catalog, records: [], localDate: fixture.today, seed: 'guest|2026-06-10|edge|speffz-1'
  });
  assert.equal(empty.pieces.length, 8);
  assert.equal(empty.isMixedPractice, true);
  assert.equal(empty.nextDueDate, null);

  const laterDue: ReviewRecord[] = catalog.slice(0, 3).map(sticker => ({
    key: sticker.key, scheme: sticker.scheme, kind: sticker.kind, pieceId: sticker.pieceId,
    askedSide: sticker.askedSide, letter: sticker.letter, nextDueDate: '2026-06-12',
    lastReviewedAt: '2026-06-10T12:00:00.000Z', comfortableStreak: 1, lastMissAt: null,
    lastProcessedAttemptId: sticker.key, lastComfortableDate: fixture.today
  }));
  const mixed = selectReviewSet({
    catalog, records: laterDue, localDate: fixture.today, seed: 'account|2026-06-10|edge|speffz-1'
  });
  assert.equal(mixed.isMixedPractice, true);
  assert.equal(mixed.nextDueDate, '2026-06-12');
}

function checkReinsertCap(): void {
  const pieces = ['a', 'b', 'c', 'd', 'e'];
  const once = reinsertMissedPrompt(pieces, 0, new Set(), piece => piece);
  assert.deepEqual(once.pieces, ['a', 'b', 'c', 'a', 'd', 'e']);
  assert.equal(once.reinserted.has('a'), true);
  const again = reinsertMissedPrompt(once.pieces, 3, once.reinserted, piece => piece);
  assert.deepEqual(again.pieces, once.pieces, 'a sticker is reinserted at most once in the set');
  const last = reinsertMissedPrompt(['a', 'b'], 1, new Set(), piece => piece);
  assert.deepEqual(last.pieces, ['a', 'b'], 'reinsert only when two later prompts can sit in front of it');
}

function checkStorageAndDiscard(): void {
  storage.data.clear();
  const recorded = recordReviewEvent(null, event({ id: 'keep', tentative: true }), storage);
  assert.equal(recorded.isNew, true);
  assert.equal(recordReviewEvent(null, event({ id: 'keep', userAnswer: 'z', tentative: true }), storage).isNew, false);
  assert.equal(readReviewEvents(null, storage)[0].userAnswer, fixture.edgeA.letter);

  dropSessionReview(null, 'session-1', storage);
  assert.deepEqual(readReviewEvents(null, storage), []);

  recordReviewEvent(null, event({ id: 'guest-1', sessionId: 'guest-session', tentative: false }), storage);
  recordReviewEvent('learner-a', event({ id: 'account-1', sessionId: 'account-session' }), storage);
  assert.equal(readReviewEvents(null, storage).length, 1);
  assert.equal(readReviewEvents('learner-a', storage).length, 1);
  assert.equal(claimGuestReviewEvents('learner-a', storage), 1);
  assert.equal(readReviewEvents('learner-a', storage).map(item => item.id).sort().join(','), 'account-1,guest-1');
  assert.equal(claimGuestReviewEvents('learner-b', storage), 0, 'a claimed guest history stays with the first account');

  recordReviewEvent('learner-a', event({ id: 'pending-save', sessionId: 'save-me', tentative: true }), storage);
  commitSessionReview('learner-a', 'save-me', storage);
  assert.equal(readReviewEvents('learner-a', storage).find(item => item.id === 'pending-save')!.tentative, false);
}

async function checkCorrectionsDoNotInventSessions(): Promise<void> {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  storage.data.clear();
  const piece: EdgePiece = { colors: ['white', 'blue'], notation: 'a' };
  const attempt: NotationAttempt = {
    pieceColors: piece.colors, correctAnswer: 'a', userAnswer: 'a', isCorrect: true, timeSeconds: 1
  };
  await createNotationSession(DrillType.EDGE_NOTATION_DRILL, { pieces: [piece], persist: false });
  recordAttempt(attempt);
  gradeNotationSession();
  await finalizeNotationSession();
  assert.equal([...storage.data.keys()].some(key => key.startsWith('bld_notation_session_')), false);
  const events = readReviewEvents(null);
  assert.equal(events.length, 1);
  assert.equal(events[0].isCorrection, true);
  assert.equal(events[0].isTimed, false);

  storage.data.clear();
  await createNotationSession(DrillType.EDGE_NOTATION_DRILL, { pieces: [piece] });
  recordAttempt({ ...attempt, userAnswer: 'b', isCorrect: false });
  gradeNotationSession();
  cancelNotationSession();
  assert.deepEqual(readReviewEvents(null), [], 'discarded work keeps no answer evidence');
}

async function main(): Promise<void> {
  checkIdentity();
  checkSpacing();
  checkSameDayMissAndSlow();
  checkOutOfOrder();
  checkDueSet();
  checkReinsertCap();
  checkStorageAndDiscard();
  await checkCorrectionsDoNotInventSessions();
  console.log('retention-review tests passed');
}

void main();
