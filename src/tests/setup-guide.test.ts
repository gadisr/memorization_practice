// Checks the setup-move rules taught in Lessons 6 and 7 against the cube engine
import assert from 'node:assert/strict';
import { SETUP_RULES, checkSetup, courseSetup, disturbedPieces, inverseMoves, setupGuide, setupRoute, stickerAfter, wrongStickers } from '../services/setup-guide.js';
import { movesToPermutation } from '../services/cube-facelets.js';
import { getLetterMoves } from '../services/execution-tracker.js';
import { EXAMPLES, startState } from '../services/course-examples.js';
import { executionPanels } from '../ui/setup-lesson.js';

const words = (moves: string) => moves.split(/\s+/).filter(Boolean);

for (const type of ['edge', 'corner'] as const) {
  const rules = SETUP_RULES[type];

  // Safe turns leave every protected sticker in place; avoided turns move at least one.
  for (const layer of rules.safeLayers) for (const suffix of ['', "'", '2']) assert.deepEqual(disturbedPieces(type, [layer + suffix]), [], `${type}: ${layer + suffix} should be safe`);
  for (const layer of rules.avoidLayers) for (const suffix of ['', "'", '2']) assert.ok(disturbedPieces(type, [layer + suffix]).length > 0, `${type}: ${layer + suffix} should move a protected piece`);

  // Every door is one listed turn away from the swap spot, and its other stickers are not doors.
  for (const [door, turns] of Object.entries(rules.doors)) {
    for (const turn of turns) assert.equal(stickerAfter(door, [turn]), rules.swapSpot, `${type}: ${turn} should take ${door} to ${rules.swapSpot}`);
    // Bringing another sticker of the same piece to the swap spot would twist or flip it.
    for (const other of wrongStickers(door)) for (const turn of rules.doors[other] ?? []) assert.ok(!checkSetup({ type, letter: door, moves: [turn] }).ok, `${type}: ${turn} puts ${other}, not ${door}, at the swap spot`);
  }

  for (const letter of rules.targets) {
    const { setup, undo } = courseSetup(letter);
    const moves = words(setup);
    if (letter === rules.swapSpot) { assert.equal(setup, ''); continue; }

    // The course setup only uses safe turns, brings the right sticker to the swap spot and is undone exactly.
    assert.ok(checkSetup({ type, letter, moves }).ok, `${type}: course setup for ${letter} fails`);
    assert.equal(inverseMoves(setup), undo);
    assert.deepEqual(movesToPermutation(words(`${setup} ${undo}`)), movesToPermutation([]), `${type}: undo of ${letter} does not cancel`);
    const letterMoves = getLetterMoves(letter);
    assert.deepEqual(letterMoves.slice(0, moves.length), moves, `${letter}: letter moves should start with the course setup`);
    assert.deepEqual(letterMoves.slice(-moves.length), words(undo), `${letter}: letter moves should end with the undo`);

    // The lesson's route: reach a door, then turn the door into the swap spot.
    const guide = setupGuide(letter);
    const route = setupRoute(letter, moves);
    const door = route.at(-2)!;
    assert.ok(door in rules.doors, `${type}: ${letter} should finish at a door, got ${door}`);
    assert.ok(rules.doors[door].includes(moves.at(-1)!), `${type}: last turn of ${letter} should take door ${door} to ${rules.swapSpot}`);
    assert.deepEqual(guide.doors, route.slice(1, -1));
    // Doors need one turn; every other target in the course tables needs the route plus that turn.
    assert.equal(moves.length, letter in rules.doors ? 1 : guide.doors.length + 1);
  }

  // The checker accepts another safe setup and rejects unsafe or incomplete ones.
  const alternative = type === 'edge' ? { letter: 'j', moves: ['Dw2', 'Lw'] } : { letter: 'K', moves: ['R', 'F'] };
  assert.ok(checkSetup({ type, ...alternative }).ok, `${type}: alternative setup rejected`);
  const wrong = type === 'edge' ? { letter: 'l', moves: ['L'] } : { letter: 'M', moves: ['R'] };
  assert.equal(checkSetup({ type, ...wrong }).reason, 'not-at-spot');
  const unsafe = type === 'edge' ? { letter: 'b', moves: ['U'] } : { letter: 'A', moves: ['U'] };
  assert.equal(checkSetup({ type, ...unsafe }).reason, 'unsafe');
  assert.equal(checkSetup({ type, letter: rules.targets[0], moves: [] }).reason, 'empty');
  assert.equal(checkSetup({ type, letter: rules.targets[0], moves: ['X'] }).reason, 'invalid');
}

// The quarter-turn count treats a half turn as two turns.
assert.equal(checkSetup({ type: 'edge', letter: 'v', moves: ['D2', 'L2'] }).quarterTurns, 4);

// The five-edge walkthrough lists the real moves and ends on a solved cube.
const fiveEdges = executionPanels(startState(EXAMPLES['edge-5']), 'jvkc');
const shownMoves = [...fiveEdges.matchAll(/data-moves="([^"]*)"/g)].map(match => match[1]);
assert.equal(shownMoves.length, 12);
assert.deepEqual(shownMoves.flatMap(words), [...'jvkc'].flatMap(getLetterMoves));
assert.equal(fiveEdges.match(/The whole cube is solved/g)?.length, 1);
// d needs no setup, so its letter has only the swap.
assert.equal(executionPanels(startState(EXAMPLES['edge-5']), 'd').match(/data-exec-step/g)?.length, 1);

console.log('Setup guide rules, doors, routes and checker tests passed');
