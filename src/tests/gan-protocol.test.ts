// Tests for the GAN protocol helpers and the facelet conversion

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import type * as GanLibrary from 'gan-web-bluetooth';
import {
  applyMovesToFacelets, cubeStateToFacelets, faceletsToCubeState, SOLVED_FACELETS
} from '../services/cube-facelets.js';
import {
  checkTurns, countSerialGaps, CubieState, identifyProtocol, isLegalCubeState, redactDeviceName,
  SINGLE_TURNS, SPECIAL_TURNS
} from '../services/gan-protocol.js';

// The library's ESM build does not load in Node, so use its CommonJS build here
const { toKociembaFacelets } = createRequire(import.meta.url)('gan-web-bluetooth') as typeof GanLibrary;

// Standard Kociemba cubie-level definitions of the six clockwise turns (independent of the app's engine)
const solved: CubieState = {
  CP: [0, 1, 2, 3, 4, 5, 6, 7], CO: [0, 0, 0, 0, 0, 0, 0, 0],
  EP: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], EO: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
};
const TURNS: Record<string, CubieState> = {
  U: { CP: [3, 0, 1, 2, 4, 5, 6, 7], CO: solved.CO, EP: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], EO: solved.EO },
  R: { CP: [4, 1, 2, 0, 7, 5, 6, 3], CO: [2, 0, 0, 1, 1, 0, 0, 2], EP: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], EO: solved.EO },
  F: { CP: [1, 5, 2, 3, 0, 4, 6, 7], CO: [1, 2, 0, 0, 2, 1, 0, 0], EP: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], EO: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  D: { CP: [0, 1, 2, 3, 5, 6, 7, 4], CO: solved.CO, EP: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], EO: solved.EO },
  L: { CP: [0, 2, 6, 3, 4, 1, 5, 7], CO: [0, 1, 2, 0, 0, 2, 1, 0], EP: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], EO: solved.EO },
  B: { CP: [0, 1, 3, 7, 4, 5, 2, 6], CO: [0, 0, 1, 2, 0, 0, 2, 1], EP: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], EO: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }
};

function compose(state: CubieState, turn: CubieState): CubieState {
  return {
    CP: turn.CP.map(from => state.CP[from]),
    CO: turn.CP.map((from, i) => (state.CO[from] + turn.CO[i]) % 3),
    EP: turn.EP.map(from => state.EP[from]),
    EO: turn.EP.map((from, i) => (state.EO[from] + turn.EO[i]) % 2)
  };
}

function toFacelets({ CP, CO, EP, EO }: CubieState): string {
  return toKociembaFacelets(CP, CO, EP, EO);
}

// Facelet conversion round trip
assert.equal(toFacelets(solved), SOLVED_FACELETS);
assert.equal(cubeStateToFacelets(faceletsToCubeState(SOLVED_FACELETS)), SOLVED_FACELETS);

// The app's cube engine agrees with the library for every turn and for long random sequences
const names = Object.keys(TURNS);
let state = solved;
const moves: string[] = [];
for (let i = 0; i < 500; i++) {
  const face = names[(i * 7 + Math.floor(i / 6) * 5) % names.length];
  const suffix = ['', "'", '2'][(i + Math.floor(i / 3)) % 3];
  const quarterTurns = suffix === '' ? 1 : suffix === '2' ? 2 : 3;
  for (let q = 0; q < quarterTurns; q++) state = compose(state, TURNS[face]);
  moves.push(face + suffix);
  assert.ok(isLegalCubeState(state));
  assert.equal(applyMovesToFacelets(SOLVED_FACELETS, moves), toFacelets(state), `after ${moves.join(' ')}`);
}

// Illegal states
assert.ok(!isLegalCubeState({ ...solved, CP: [0, 0, 2, 3, 4, 5, 6, 7] }));
assert.ok(!isLegalCubeState({ ...solved, CO: [1, 0, 0, 0, 0, 0, 0, 0] }));
assert.ok(!isLegalCubeState({ ...solved, EP: [1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }));

// Protocol identification
assert.equal(identifyProtocol(['0000180a-0000-1000-8000-00805f9b34fb', '6E400001-B5A3-F393-E0A9-E50E24DC4179'])?.protocol, 'Gen2');
assert.equal(identifyProtocol(['8653000a-43e6-47b7-9cb0-5fc21d4ae340'])?.protocol, 'Gen3');
assert.equal(identifyProtocol(['00000010-0000-fff7-fff6-fff5fff4fff0'])?.protocol, 'Gen4');
assert.equal(identifyProtocol(['0000180a-0000-1000-8000-00805f9b34fb']), null);
assert.equal(redactDeviceName('GAN12uiM_A1B2'), 'GAN12uiM');

// Requested turns
const single = SINGLE_TURNS.map(t => t.label);
assert.deepEqual(checkTurns(SINGLE_TURNS, single), { completed: 12, isDone: true, error: null });
assert.equal(checkTurns(SINGLE_TURNS, ['U', 'L']).error, 'Asked for R, the cube reported L');
assert.ok(checkTurns(SPECIAL_TURNS, ["R'", "R'", 'R', "R'", "L'", 'R', 'L', "R'"]).isDone);
assert.deepEqual(checkTurns(SPECIAL_TURNS, ['R']), { completed: 0, isDone: false, error: null });
assert.ok(checkTurns(SPECIAL_TURNS, ['R', "R'"]).error);

// Serial numbers wrap at 255
assert.equal(countSerialGaps([254, 255, 0, 1]), 0);
assert.equal(countSerialGaps([1, 2, 4]), 1);

process.stdout.write('GAN protocol tests passed\n');
