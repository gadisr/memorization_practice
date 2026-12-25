// Converts between Kociemba facelet strings (as reported by smart cubes) and the app's CubeState

import { CubeState, FullMove, FACE_COLORS } from '../models/cube-models.js';
import { apply_move } from './cube-scrambler.js';

type FaceKey = keyof typeof FACE_COLORS;

const FACE_ORDER: FaceKey[] = ['U', 'R', 'F', 'D', 'L', 'B'];

export const SOLVED_FACELETS = FACE_ORDER.map(face => face.repeat(9)).join('');

export function faceletsToCubeState(facelets: string): CubeState {
  const faces = {} as CubeState['faces'];
  FACE_ORDER.forEach((face, faceIndex) => {
    const colors = [0, 1, 2].map(row =>
      [0, 1, 2].map(col => FACE_COLORS[facelets[faceIndex * 9 + row * 3 + col] as FaceKey] as string)
    );
    faces[face] = { center: colors[1][1], colors };
  });
  return { faces };
}

export function cubeStateToFacelets(cube: CubeState): string {
  const faceByColor = new Map<string, FaceKey>(FACE_ORDER.map(face => [FACE_COLORS[face], face]));
  return FACE_ORDER
    .map(face => cube.faces[face].colors.flat().map(color => faceByColor.get(color)).join(''))
    .join('');
}

/** Sticker permutation of a move sequence: result[i] is the old index of the sticker now at i */
export function movesToPermutation(moves: string[]): number[] {
  const faces = {} as CubeState['faces'];
  FACE_ORDER.forEach((face, faceIndex) => {
    const colors = [0, 1, 2].map(row => [0, 1, 2].map(col => String(faceIndex * 9 + row * 3 + col)));
    faces[face] = { center: colors[1][1], colors };
  });
  const cube = { faces };
  moves.forEach(move => apply_move(cube, move as FullMove));
  return FACE_ORDER.flatMap(face => cube.faces[face].colors.flat().map(Number));
}

export function applyPermutation(facelets: string, permutation: number[]): string {
  return permutation.map(from => facelets[from]).join('');
}

export function applyMovesToFacelets(facelets: string, moves: string[]): string {
  const cube = faceletsToCubeState(facelets);
  moves.forEach(move => apply_move(cube, move as FullMove));
  return cubeStateToFacelets(cube);
}
