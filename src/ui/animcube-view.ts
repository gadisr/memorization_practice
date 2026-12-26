// Converts the app's facelet string into AnimCube3 facelets and Speffz letters

import { POSITION_LETTERS } from '../models/cube-models.js';

type Face = keyof typeof POSITION_LETTERS;

/** AnimCube3 face order */
const ANIM_FACES: Face[] = ['U', 'D', 'F', 'B', 'L', 'R'];
/** App face order inside a facelet string */
const APP_FACES: Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];

/**
 * For each AnimCube3 sticker, the app sticker index on that face.
 * Taken from the letter placement the old lettering page used, so letters sit on the right stickers.
 */
const ANIM_FROM_APP: Record<Face, number[]> = {
  U: [6, 7, 8, 3, 4, 5, 0, 1, 2],
  D: [0, 3, 6, 1, 4, 7, 2, 5, 8],
  F: [0, 3, 6, 1, 4, 7, 2, 5, 8],
  B: [0, 3, 6, 1, 4, 7, 2, 5, 8],
  L: [2, 1, 0, 5, 4, 3, 8, 7, 6],
  R: [0, 3, 6, 1, 4, 7, 2, 5, 8]
};

const COLOR_TO_ANIM: Record<string, string> = {
  U: 'w', D: 'y', F: 'g', B: 'b', L: 'o', R: 'r'
};

export const LETTER_ORIENTATIONS: Record<number, string> = {
  0: 'flip-vertical',
  1: 'flip-vertical',
  2: 'rotate-180',
  3: 'flip-vertical',
  4: 'flip-vertical',
  5: 'flip-vertical'
};

function appIndex(face: Face, sticker: number): number {
  return APP_FACES.indexOf(face) * 9 + sticker;
}

function speffzAt(face: Face, sticker: number): string {
  return POSITION_LETTERS[face][Math.floor(sticker / 3)][sticker % 3];
}

/** AnimCube3 facelet string. Stickers not in `keep` become light grey when keep is given. Centers always stay colored. */
export function toAnimCubeFacelets(facelets: string, keep?: string[]): string {
  const keepSet = keep ? new Set(keep) : null;
  return ANIM_FACES.flatMap(face =>
    ANIM_FROM_APP[face].map(sticker => {
      const letter = speffzAt(face, sticker);
      const color = facelets[appIndex(face, sticker)];
      if (keepSet && letter !== '*' && !keepSet.has(letter)) return 'l';
      return COLOR_TO_ANIM[color] ?? 'l';
    })
  ).join('');
}

/** 54 Speffz letters in AnimCube3 order. A filter blanks the other kind of sticker. */
export function toAnimCubeLetters(filter: 'all' | 'edges' | 'corners' = 'all'): string {
  return ANIM_FACES.flatMap(face =>
    ANIM_FROM_APP[face].map(sticker => {
      const letter = speffzAt(face, sticker);
      if (letter === '*') return ' ';
      if (filter === 'edges' && letter !== letter.toLowerCase()) return ' ';
      if (filter === 'corners' && letter !== letter.toUpperCase()) return ' ';
      return letter;
    })
  ).join('');
}
