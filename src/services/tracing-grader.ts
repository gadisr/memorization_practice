// Grades a traced letter sequence: apply every letter to the scrambled cube and see what is solved

import { CORNER_PIECES, CubeState, EDGE_PIECES, POSITION_LETTERS } from '../models/cube-models.js';
import { cubeStateToFacelets, faceletsToCubeState, SOLVED_FACELETS } from './cube-facelets.js';
import { applyLetter, CORNER_LETTERS, EDGE_LETTERS } from './execution-tracker.js';

export type PieceType = 'edge' | 'corner';

const FACE_ORDER = ['U', 'R', 'F', 'D', 'L', 'B'] as const;
const stickerIndex = new Map<string, number>(FACE_ORDER.flatMap((face, faceIndex) =>
  POSITION_LETTERS[face].flat().map((letter, i): [string, number] => [letter, faceIndex * 9 + i])
).filter(([letter]) => letter !== '*'));

export function applyTrace(cube: CubeState, sequence: string, pieceType: PieceType): CubeState {
  const validLetters = pieceType === 'edge' ? EDGE_LETTERS : CORNER_LETTERS;
  const letters = sequence.trim().split(/\s+/).filter(Boolean);
  const facelets = letters.reduce((state, letter) => {
    if (!validLetters.includes(letter)) {
      throw new Error(`'${letter}' is not a ${pieceType} target. Valid letters are: ${validLetters.join(' ')}`);
    }
    return applyLetter(state, letter);
  }, cubeStateToFacelets(cube));
  return faceletsToCubeState(facelets);
}

/** All sticker letters on the same piece position as this one (a solved piece's colors identify it) */
function pieceLetters(letter: string): string[] {
  const table: Record<string, readonly string[]> = letter === letter.toLowerCase() ? EDGE_PIECES : CORNER_PIECES;
  const colorSet = (l: string) => [...table[l]].sort().join();
  return Object.keys(table).filter(other => colorSet(other) === colorSet(letter));
}

/** Lists the positions holding their own piece, and which of those are flipped or twisted */
export function inspectPieces(cube: CubeState, pieceType: PieceType) {
  const facelets = cubeStateToFacelets(cube);
  const letters = [...stickerIndex.keys()].filter(l => (l === l.toLowerCase()) === (pieceType === 'edge'));
  const solved = letters.filter(l => facelets[stickerIndex.get(l)!] === SOLVED_FACELETS[stickerIndex.get(l)!]);
  // Pieces share a set of face colors across their stickers
  const pieceAt = (state: string, letter: string): string => {
    return pieceLetters(letter).map(l => state[stickerIndex.get(l)!]).sort().join('');
  };
  const inPosition = letters.filter(l => pieceAt(facelets, l) === pieceAt(SOLVED_FACELETS, l));
  return {
    isSolved: solved.length === letters.length,
    inPosition,
    wrongOrientation: inPosition.filter(l => !solved.includes(l))
  };
}
