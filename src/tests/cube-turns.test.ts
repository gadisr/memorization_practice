// Finished cube turns in the lesson drawing must match the cube engine.
import assert from 'node:assert/strict';
import { executionStages, stickerColors, destination, startState, EXAMPLES } from '../services/course-examples.js';
import { SOLVED_FACELETS, applyMovesToFacelets } from '../services/cube-facelets.js';
import { parseTurn, turnedFacelets } from '../ui/trace-widgets.js';

const layers = ['U', 'R', 'F', 'D', 'L', 'B', 'Lw', 'Dw'];
const moves = layers.flatMap(layer => ['', "'", '2'].map(suffix => layer + suffix));
const starts = [SOLVED_FACELETS, startState(EXAMPLES['edge-3']), applyMovesToFacelets(SOLVED_FACELETS, ['F', 'D', 'B', 'U', 'R', "U'", "B'", "D'", "F'", "R'"])];

for (const move of moves) {
  assert.ok(parseTurn(move), `${move} should be a supported turn`);
  for (const start of starts) {
    assert.equal(turnedFacelets(start, move), applyMovesToFacelets(start, [move]), `${move} drawing should match the engine`);
  }
}
assert.equal(parseTurn('M'), null);

const scramble = "F D B U R U' B' D' F' R'".split(' ');
const start = applyMovesToFacelets(SOLVED_FACELETS, scramble);
const stages = executionStages(start, 'cj');
assert.equal(stages.length, 7);
assert.deepEqual(stickerColors(stages[0].state, 'b', 'edge'), ['white', 'green']);
assert.deepEqual(stickerColors(stages[0].state, 'd', 'edge'), ['white', 'orange']);
assert.deepEqual(stickerColors(stages[0].state, 'c', 'edge'), ['green', 'red']);
assert.deepEqual(stickerColors(stages[0].state, 'j', 'edge'), ['white', 'red']);
assert.equal(destination(stages[0].state, 'B', 'corner'), 'B');
assert.equal(destination(stages[0].state, 'C', 'corner'), 'C');

assert.deepEqual(stages[1].moves, ['Lw2', 'D', 'L2']);
assert.deepEqual(stickerColors(stages[1].state, 'b', 'edge'), ['white', 'green']);
assert.deepEqual(stickerColors(stages[1].state, 'd', 'edge'), ['green', 'red']);
assert.equal(destination(stages[1].state, 'B', 'corner'), 'B');
assert.equal(destination(stages[1].state, 'C', 'corner'), 'C');

assert.deepEqual(stickerColors(stages[2].state, 'b', 'edge'), ['green', 'red']);
assert.deepEqual(stickerColors(stages[2].state, 'd', 'edge'), ['white', 'green']);
assert.notEqual(destination(stages[2].state, 'B', 'corner'), 'B');
assert.notEqual(destination(stages[2].state, 'C', 'corner'), 'C');

assert.deepEqual(stages[3].moves, ['L2', "D'", 'Lw2']);
assert.deepEqual(stickerColors(stages[3].state, 'c', 'edge'), ['white', 'green']);
assert.equal(destination(stages[3].state, 'c', 'edge'), 'c');
assert.deepEqual(stickerColors(stages[3].state, 'b', 'edge'), ['green', 'red']);
assert.equal(destination(stages[3].state, 'b', 'edge'), 'j');
assert.deepEqual(stickerColors(stages[3].state, 'd', 'edge'), ['white', 'orange']);

assert.deepEqual(stages[4].moves, ['Dw2', 'L']);
assert.deepEqual(stickerColors(stages[4].state, 'd', 'edge'), ['white', 'red']);

assert.deepEqual(stickerColors(stages[5].state, 'b', 'edge'), ['white', 'red']);
assert.deepEqual(stickerColors(stages[5].state, 'd', 'edge'), ['green', 'red']);
assert.equal(destination(stages[5].state, 'B', 'corner'), 'B');
assert.equal(destination(stages[5].state, 'C', 'corner'), 'C');

assert.deepEqual(stages[6].moves, ["L'", 'Dw2']);
assert.equal(stages[6].state, SOLVED_FACELETS);
