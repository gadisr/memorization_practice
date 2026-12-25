// Decode GoCube / Rubik's Connected Bluetooth frames into moves and Kociemba facelets

import { CubieState, isLegalCubeState } from './gan-protocol.js';

export const GOCUBE_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const GOCUBE_WRITE = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const GOCUBE_READ = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
export const GOCUBE_REQUEST_STATE = 0x33;

const PREFIX = 0x2a;
const MOVE_TYPE = 1;
const STATE_TYPE = 2;
const STATE_PAYLOAD = 54;
const AXIS_PERM = [5, 2, 0, 3, 1, 4];
const FACE_PERM = [0, 1, 2, 5, 8, 7, 6, 3];
const FACE_OFFSET = [0, 0, 6, 2, 0, 0];
const COLOR_LETTERS = 'BFUDRL';
const FACE_LETTERS = 'URFDLB';
const OPPOSITE_AXIS = [3, 4, 5, 0, 1, 2];

const CORNER_FACELETS = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]
];
const EDGE_FACELETS = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]
];

export interface GoCubeMoveMeta {
  axis: number;
  dirBit: number;
}

export type GoCubeMessage =
  | { type: 'move'; move: string; meta: GoCubeMoveMeta }
  | { type: 'truncated' }
  | { type: 'state'; facelets: string };

export function isGoCubeName(name: string | undefined): boolean {
  return Boolean(name && (name.startsWith('GoCube') || name.startsWith('Rubiks')));
}

export function moveFromGoCube(axis: number, dirBit: number): string {
  return FACE_LETTERS.charAt(axis) + (dirBit === 0 ? '' : "'");
}

export function oppositeMove(meta: GoCubeMoveMeta): GoCubeMoveMeta {
  return { axis: OPPOSITE_AXIS[meta.axis], dirBit: 1 - meta.dirBit };
}

function checksumValid(frame: Uint8Array): boolean {
  if (frame.length < 7) return false;
  let sum = 0;
  for (let i = 0; i <= frame.length - 4; i++) sum += frame[i];
  return (sum & 0xff) === frame[frame.length - 3];
}

/** Convert the cube's 54 color stickers into a URFDLB facelet string */
export function goCubeStateToFacelets(payload: Uint8Array): string | null {
  if (payload.length < STATE_PAYLOAD) return null;
  const facelets: string[] = Array(54);
  for (let face = 0; face < 6; face++) {
    const axis = AXIS_PERM[face] * 9;
    const offset = FACE_OFFSET[face];
    const center = payload[face * 9];
    if (center > 5) return null;
    facelets[axis + 4] = COLOR_LETTERS.charAt(center);
    for (let i = 0; i < 8; i++) {
      const color = payload[face * 9 + i + 1];
      if (color > 5) return null;
      facelets[axis + FACE_PERM[(i + offset) % 8]] = COLOR_LETTERS.charAt(color);
    }
  }
  return facelets.join('');
}

function cornerIndex(facelets: string, position: number): { piece: number; ori: number } | null {
  const stickers = CORNER_FACELETS[position].map(i => facelets[i]);
  const ori = stickers.findIndex(letter => letter === 'U' || letter === 'D');
  if (ori < 0) return null;
  const key = [0, 1, 2].map(n => stickers[(ori + n) % 3]).join('');
  const piece = CORNER_FACELETS.findIndex((_, j) =>
    CORNER_FACELETS[j].map(i => FACE_LETTERS[Math.floor(i / 9)]).join('') === key
  );
  return piece < 0 ? null : { piece, ori };
}

function edgeIndex(facelets: string, position: number): { piece: number; ori: number } | null {
  const a = facelets[EDGE_FACELETS[position][0]];
  const b = facelets[EDGE_FACELETS[position][1]];
  for (let piece = 0; piece < 12; piece++) {
    const solved = EDGE_FACELETS[piece].map(i => FACE_LETTERS[Math.floor(i / 9)]);
    if (a === solved[0] && b === solved[1]) return { piece, ori: 0 };
    if (a === solved[1] && b === solved[0]) return { piece, ori: 1 };
  }
  return null;
}

export function faceletsToCubieState(facelets: string): CubieState | null {
  if (facelets.length !== 54) return null;
  if ([...FACE_LETTERS].some((face, i) => facelets[i * 9 + 4] !== face)) return null;
  const counts = Object.fromEntries([...FACE_LETTERS].map(face => [face, 0]));
  for (const letter of facelets) {
    if (!(letter in counts)) return null;
    counts[letter]++;
  }
  if (Object.values(counts).some(count => count !== 9)) return null;

  const CP: number[] = [];
  const CO: number[] = [];
  const EP: number[] = [];
  const EO: number[] = [];
  for (let i = 0; i < 8; i++) {
    const corner = cornerIndex(facelets, i);
    if (!corner) return null;
    CP.push(corner.piece);
    CO.push(corner.ori);
  }
  for (let i = 0; i < 12; i++) {
    const edge = edgeIndex(facelets, i);
    if (!edge) return null;
    EP.push(edge.piece);
    EO.push(edge.ori);
  }
  return { CP, CO, EP, EO };
}

export function isLegalFacelets(facelets: string): boolean {
  const state = faceletsToCubieState(facelets);
  return state !== null && isLegalCubeState(state);
}

export function parseGoCubeFrame(frame: Uint8Array): GoCubeMessage[] {
  if (frame.length < 4) return [];
  if (frame[0] !== PREFIX || frame[frame.length - 2] !== 0x0d || frame[frame.length - 1] !== 0x0a) {
    return [];
  }
  if (frame.length >= 7 && !checksumValid(frame)) return [];

  const msgType = frame[2];
  if (msgType === MOVE_TYPE) {
    if (frame.length < 8) return [{ type: 'truncated' }];
    const payload = frame.subarray(3, frame.length - 3);
    const moves: GoCubeMessage[] = [];
    for (let i = 0; i + 1 < payload.length; i += 2) {
      const axis = AXIS_PERM[payload[i] >> 1];
      if (axis === undefined) continue;
      const dirBit = payload[i] & 1;
      moves.push({ type: 'move', move: moveFromGoCube(axis, dirBit), meta: { axis, dirBit } });
    }
    return moves;
  }
  if (msgType === STATE_TYPE) {
    const facelets = goCubeStateToFacelets(frame.subarray(3, 3 + STATE_PAYLOAD));
    return facelets ? [{ type: 'state', facelets }] : [];
  }
  return [];
}
