// Tests for GoCube frame decoding, move mapping and facelet conversion

import assert from 'node:assert/strict';
import { applyMovesToFacelets, SOLVED_FACELETS } from '../services/cube-facelets.js';
import {
  faceletsToCubieState, goCubeStateToFacelets, isLegalFacelets, moveFromGoCube,
  oppositeMove, parseGoCubeFrame
} from '../services/gocube-protocol.js';
import { isLegalCubeState } from '../services/gan-protocol.js';

const AXIS_PERM = [5, 2, 0, 3, 1, 4];
const FACE_PERM = [0, 1, 2, 5, 8, 7, 6, 3];
const FACE_OFFSET = [0, 0, 6, 2, 0, 0];
const LETTER_TO_COLOR: Record<string, number> = { B: 0, F: 1, U: 2, D: 3, R: 4, L: 5 };

function frame(type: number, payload: number[]): Uint8Array {
  const body = [0x2a, 4 + payload.length, type, ...payload];
  const checksum = body.reduce((sum, byte) => sum + byte, 0) & 0xff;
  return Uint8Array.from([...body, checksum, 0x0d, 0x0a]);
}

function faceletsToGoCubeState(facelets: string): Uint8Array {
  const payload = new Uint8Array(60);
  for (let face = 0; face < 6; face++) {
    const axis = AXIS_PERM[face] * 9;
    const offset = FACE_OFFSET[face];
    payload[face * 9] = LETTER_TO_COLOR[facelets[axis + 4]];
    for (let i = 0; i < 8; i++) {
      payload[face * 9 + i + 1] = LETTER_TO_COLOR[facelets[axis + FACE_PERM[(i + offset) % 8]]];
    }
  }
  return payload;
}

assert.equal(goCubeStateToFacelets(faceletsToGoCubeState(SOLVED_FACELETS)), SOLVED_FACELETS);
const nativeSolved = Uint8Array.from([0, 1, 2, 3, 4, 5].flatMap(color => Array(9).fill(color)));
assert.equal(goCubeStateToFacelets(nativeSolved), SOLVED_FACELETS);
assert.ok(isLegalFacelets(SOLVED_FACELETS));
assert.ok(isLegalCubeState(faceletsToCubieState(SOLVED_FACELETS)!));

const TURN_BYTES: Record<string, number> = {
  B: 0x00, "B'": 0x01, F: 0x02, "F'": 0x03, U: 0x04, "U'": 0x05,
  D: 0x06, "D'": 0x07, R: 0x08, "R'": 0x09, L: 0x0a, "L'": 0x0b
};

for (const [move, byte] of Object.entries(TURN_BYTES)) {
  const decoded = parseGoCubeFrame(frame(1, [byte, 0]));
  assert.deepEqual(decoded, [{ type: 'move', move, meta: { axis: AXIS_PERM[byte >> 1], dirBit: byte & 1 } }]);
  const after = applyMovesToFacelets(SOLVED_FACELETS, [move]);
  assert.equal(goCubeStateToFacelets(faceletsToGoCubeState(after)), after, `state after ${move}`);
  assert.ok(isLegalFacelets(after), `legal after ${move}`);
}

const sequence = "R U F' L D' B R' U2".replace('U2', "U U").split(' ');
let model = SOLVED_FACELETS;
for (const move of sequence) {
  const parsed = parseGoCubeFrame(frame(1, [TURN_BYTES[move], 0]));
  assert.equal(parsed[0].type, 'move');
  if (parsed[0].type === 'move') model = applyMovesToFacelets(model, [parsed[0].move]);
}
assert.equal(model, applyMovesToFacelets(SOLVED_FACELETS, sequence));
assert.equal(goCubeStateToFacelets(faceletsToGoCubeState(model)), model);

const packed = parseGoCubeFrame(frame(1, [TURN_BYTES.R, 0, TURN_BYTES.U, 0]));
assert.deepEqual(packed.map(message => message.type === 'move' ? message.move : message.type), ['R', 'U']);

const badChecksum = frame(1, [TURN_BYTES.R, 0]);
badChecksum[badChecksum.length - 3] ^= 0xff;
assert.deepEqual(parseGoCubeFrame(badChecksum), []);

const truncated = Uint8Array.from([0x2a, 0x03, 0x01, 0x0d, 0x0a]);
assert.deepEqual(parseGoCubeFrame(truncated), [{ type: 'truncated' }]);
assert.equal(moveFromGoCube(oppositeMove({ axis: 1, dirBit: 0 }).axis, oppositeMove({ axis: 1, dirBit: 0 }).dirBit), "L'");

const solvedState = parseGoCubeFrame(frame(2, [...faceletsToGoCubeState(SOLVED_FACELETS)]));
assert.deepEqual(solvedState, [{ type: 'state', facelets: SOLVED_FACELETS }]);

assert.ok(!isLegalFacelets('X'.repeat(54)));
assert.ok(!isLegalFacelets(SOLVED_FACELETS.slice(0, 53) + 'R'));
assert.ok(!isLegalFacelets('U'.repeat(54)));
assert.equal(goCubeStateToFacelets(Uint8Array.from([9, ...Array(53).fill(0)])), null);

process.stdout.write('GoCube protocol tests passed\n');
