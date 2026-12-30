// Tests for letter recognition, using simulated turns and the capture recorded from a real cube

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyMovesToFacelets, SOLVED_FACELETS } from '../services/cube-facelets.js';
import {
  ALGORITHMS, algorithmNames, algorithmTargets, addBlindLetter, applyLetter, CORNER_LETTERS, createExecutionTracker, EDGE_LETTERS,
  getLetterMoves, gradeSequence, pickLetters
} from '../services/execution-tracker.js';

const ALL_LETTERS = [...EDGE_LETTERS, ...CORNER_LETTERS];

// A smart cube reports quarter turns relative to its centers. A wide move turns the centers:
// Lw = R x' and Dw = U y'. These maps say which center is now on each holder face.
const ROTATIONS: Record<string, Record<string, string>> = {
  Lw: { U: 'B', F: 'U', D: 'F', B: 'D' },
  "Lw'": { U: 'F', F: 'D', D: 'B', B: 'U' },
  Dw: { R: 'F', B: 'R', L: 'B', F: 'L' },
  "Dw'": { F: 'R', R: 'B', B: 'L', L: 'F' }
};
const WIDE_AS_FACE: Record<string, string> = { Lw: 'R', "Lw'": "R'", Dw: 'U', "Dw'": "U'" };

function toCubeTurns(moves: string[]): string[] {
  let frame: Record<string, string> = { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' };
  const quarters = moves.flatMap(m => (m.endsWith('2') ? [m.slice(0, -1), m.slice(0, -1)] : [m]));
  return quarters.map(move => {
    const faceTurn = WIDE_AS_FACE[move] ?? move;
    const reported = frame[faceTurn[0]] + faceTurn.slice(1);
    const rotation = ROTATIONS[move];
    if (rotation) {
      const before = frame;
      frame = { ...before };
      Object.entries(rotation).forEach(([to, from]) => { frame[to] = before[from]; });
    }
    return reported;
  });
}

function perform(tracker: ReturnType<typeof createExecutionTracker>, moves: string[]): string[] {
  return moves.map(move => tracker.applyMove(move)).filter((letter): letter is string => letter !== null);
}

function cancelTurns(turns: string[]): string[] {
  const inverse = (move: string) => (move.endsWith("'") ? move[0] : `${move}'`);
  return turns.reduce<string[]>(
    (kept, move) => (kept[kept.length - 1] === inverse(move) ? kept.slice(0, -1) : [...kept, move]), []
  );
}

const scrambled = applyMovesToFacelets(SOLVED_FACELETS, "R U F' L2 D B R' U2 F L".split(' '));

assert.equal(ALL_LETTERS.length, 43);
assert.equal(new Set(ALL_LETTERS.map(l => applyLetter(scrambled, l))).size, 43, 'letters are distinguishable');

for (const letter of ALL_LETTERS) {
  const turns = toCubeTurns(getLetterMoves(letter));
  // The conversion to cube-reported turns gives the same state as the app's wide moves
  assert.equal(applyMovesToFacelets(scrambled, turns), applyLetter(scrambled, letter), `conversion for ${letter}`);
  // Recognized exactly once and nothing else, including d and P
  const tracker = createExecutionTracker(scrambled);
  assert.deepEqual(perform(tracker, turns), [letter], `detections during ${letter}`);
  assert.ok(tracker.isAtCheckpoint());
  // Some algorithms contain turns that cancel (R R'); skipping them works too
  assert.deepEqual(perform(createExecutionTracker(scrambled), cancelTurns(turns)), [letter]);
  // Doing the letter again undoes it
  assert.equal(applyLetter(applyLetter(scrambled, letter), letter), scrambled, `${letter} undoes itself`);
}

// A long sequence, one letter after another, without re-scrambling
const sequence = pickLetters(ALL_LETTERS, 40);
const longRun = createExecutionTracker(scrambled);
assert.deepEqual(perform(longRun, sequence.flatMap(l => toCubeTurns(getLetterMoves(l)))), sequence);

// An unfinished letter is not recognized; after resync the next letter is
const unfinished = createExecutionTracker(scrambled);
assert.deepEqual(perform(unfinished, toCubeTurns(getLetterMoves('r')).slice(0, 9)), []);
assert.ok(!unfinished.isAtCheckpoint());
unfinished.resync();
assert.deepEqual(perform(unfinished, toCubeTurns(getLetterMoves('h'))), ['h']);

// Missed turns are recovered from the full state
const missed = createExecutionTracker(scrambled);
assert.equal(missed.sync(applyLetter(scrambled, 'k')), 'k');

// Undo handling and grading
const at = (letter: string) => ({ letter, seconds: 1 });
assert.deepEqual(['a', 'h', 'h', 'c'].map(at).reduce(addBlindLetter, []).map(p => p.letter), ['a', 'c']);
assert.equal(gradeSequence(['a', 'r'], ['a', 'r'].map(at)).accuracy, 100);
assert.equal(gradeSequence(['a', 'r'], ['a', 'h'].map(at)).summary, 'Broke at letter 2: did h instead of r');
assert.equal(gradeSequence(['a', 'r'], [at('a')]).summary, 'Broke at letter 2: r was not recognised');

// Replay of the real Gen2 cube capture
interface CaptureEvent { step: string; move?: string; facelets?: string; serial?: number; disconnect?: boolean }
const fixture = new URL('../../src/tests/fixtures/gan-capture-gen2.json', import.meta.url);
const { events }: { events: CaptureEvent[] } = JSON.parse(readFileSync(fixture, 'utf8'));

let model: string | null = null;
let comparedStates = 0;
for (const event of events) {
  if (event.move && model) model = applyMovesToFacelets(model, [event.move]);
  if (event.facelets) {
    if (model) {
      assert.equal(model, event.facelets, `real cube state at serial ${event.serial}`);
      comparedStates++;
    }
    model = event.facelets;
  }
  if (event.disconnect) model = null;
}
assert.ok(comparedStates > 50);

// The speed step was the edge swap twice by hand: that is letter d, twice
const speedStart = events.find(e => e.step === 'speed' && e.facelets)!.facelets!;
const speedTurns = events.filter(e => e.step === 'speed' && e.move).map(e => e.move!);
assert.deepEqual(perform(createExecutionTracker(speedStart), speedTurns), ['d', 'd']);

// The same recorded GAN turns should be identified by algorithm in this mode.
assert.deepEqual(perform(createExecutionTracker(speedStart, 'algorithms'), speedTurns), ['Edge swap', 'Edge swap']);
assert.deepEqual(algorithmTargets('All', 4), ['Edge swap', 'Corner swap', 'Parity', 'Edge swap']);
for (const name of algorithmNames) {
  assert.deepEqual(algorithmTargets(name, 2), [name, name]);
  for (const start of [SOLVED_FACELETS, applyMovesToFacelets(SOLVED_FACELETS, ['F', 'D', 'L', 'B'])]) {
    const tracker = createExecutionTracker(start, 'algorithms');
    const turns = toCubeTurns(ALGORITHMS[name].split(' '));
    assert.deepEqual(perform(tracker, turns.slice(0, -1)), []);
    assert.equal(tracker.applyMove(turns[turns.length - 1]), name);
    assert.equal(tracker.sync(tracker.getFacelets()), null);
    assert.deepEqual(perform(tracker, turns), [name]);
    const missed = createExecutionTracker(start, 'algorithms');
    missed.applyMove(turns[0]);
    assert.equal(missed.sync(applyMovesToFacelets(start, turns)), name);
  }
}
const mixed = createExecutionTracker(SOLVED_FACELETS, 'algorithms');
const algorithmSequence = algorithmTargets('All', 6);
assert.deepEqual(perform(mixed, algorithmSequence.flatMap(name => toCubeTurns(ALGORITHMS[name].split(' ')))), algorithmSequence);
const scored = gradeSequence(algorithmTargets('All', 3), [
  { letter: 'Edge swap', seconds: 2 }, { letter: 'Parity', seconds: 3 }, { letter: null, seconds: 4 }
], true);
assert.equal(scored.correctCount, 1);
assert.match(scored.summary, /Parity instead of Corner swap/);

process.stdout.write('Execution tracker tests passed\n');
