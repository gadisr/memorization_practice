// Recognizes which letter (setup + swap + undo) was performed on a smart cube, by comparing cube states

import { applyPermutation, movesToPermutation } from './cube-facelets.js';
import { CORNER_SWAP_ALGORITHM, EDGE_SWAP_ALGORITHM, PARITY_ALGORITHM, MoveApplier } from './move-applier.js';

// Speffz letters without the buffer piece (edges: b, m; corners: A, E, R)
export const EDGE_LETTERS = 'acdefghijklnopqrstuvwx'.split('');
export const CORNER_LETTERS = 'BCDFGHIJKLMNOPQSTUVWX'.split('');

const moveApplier = new MoveApplier();

export function getLetterMoves(letter: string): string[] {
  const isCorner = letter === letter.toUpperCase();
  const setups = isCorner ? moveApplier.cornerSetupMoves : moveApplier.setupMoves;
  const setup = setups.get(letter) ?? '';
  const swap = isCorner ? CORNER_SWAP_ALGORITHM : EDGE_SWAP_ALGORITHM;
  // An empty setup (d, P) means the swap alone
  const undo = setup ? moveApplier.getInverseMove(setup) : '';
  return `${setup} ${swap} ${undo}`.split(' ').filter(Boolean);
}

const LETTER_PERMUTATIONS = new Map(
  [...EDGE_LETTERS, ...CORNER_LETTERS].map(letter => [letter, movesToPermutation(getLetterMoves(letter))])
);
export const ALGORITHMS = {
  'Edge swap': EDGE_SWAP_ALGORITHM,
  'Corner swap': CORNER_SWAP_ALGORITHM,
  'Parity': PARITY_ALGORITHM
};
export type Algorithm = keyof typeof ALGORITHMS;
export const algorithmNames = Object.keys(ALGORITHMS) as Algorithm[];
const algorithmPermutations = new Map<string, number[]>(
  algorithmNames.map(name => [name, movesToPermutation(ALGORITHMS[name].split(' '))])
);

export function algorithmTargets(choice: Algorithm | 'All', count: number): Algorithm[] {
  return Array.from({ length: count }, (_, i) =>
    choice === 'All' ? algorithmNames[i % algorithmNames.length] : choice);
}

const turnPermutations = new Map<string, number[]>();

export function applyLetter(facelets: string, letter: string): string {
  return applyPermutation(facelets, LETTER_PERMUTATIONS.get(letter)!);
}

export function createExecutionTracker(startFacelets: string, mode: 'letters' | 'algorithms' = 'letters') {
  // The bare swaps also represent letters d and P. Match only the active drill's targets.
  const candidates = mode === 'algorithms' ? algorithmPermutations : LETTER_PERMUTATIONS;
  let checkpoint = startFacelets;
  let current = startFacelets;

  function detect(): string | null {
    if (current === checkpoint) return null;
    const letter = [...candidates.keys()].find(key =>
      applyPermutation(checkpoint, candidates.get(key)!) === current);
    if (!letter) return null;
    checkpoint = current;
    return letter;
  }

  return {
    /** Returns the letter this turn completed, if any */
    applyMove(move: string): string | null {
      if (!turnPermutations.has(move)) turnPermutations.set(move, movesToPermutation([move]));
      current = applyPermutation(current, turnPermutations.get(move)!);
      return detect();
    },
    /** Takes over the state read from the cube, in case turns were missed */
    sync(facelets: string): string | null {
      current = facelets;
      return detect();
    },
    /** Gives up on the current letter and continues from the cube as it is now */
    resync(): void {
      checkpoint = current;
    },
    getFacelets: () => current,
    isAtCheckpoint: () => current === checkpoint
  };
}

export interface PerformedLetter {
  letter: string | null;
  seconds: number;
}

/** In a blind sequence the same letter twice in a row is an undo, because targets never repeat */
export function addBlindLetter(performed: PerformedLetter[], next: PerformedLetter): PerformedLetter[] {
  const last = performed[performed.length - 1];
  return last && last.letter === next.letter ? performed.slice(0, -1) : [...performed, next];
}

export function pickLetters(pool: string[], count: number): string[] {
  const letters: string[] = [];
  while (letters.length < count) {
    const letter = pool[Math.floor(Math.random() * pool.length)];
    if (letter !== letters[letters.length - 1]) letters.push(letter);
  }
  return letters;
}

export function gradeSequence(targets: string[], performed: PerformedLetter[], algorithms = false) {
  const rows = targets.map((target, i) => ({
    target,
    done: performed[i]?.letter ?? null,
    seconds: performed[i]?.seconds ?? null,
    isCorrect: performed[i]?.letter === target
  }));
  const correctCount = rows.filter(row => row.isCorrect).length;
  const brokeAt = rows.findIndex(row => !row.isCorrect);
  const broken = rows[brokeAt];
  const summary = algorithms
    ? !broken ? 'All algorithms correct'
      : broken.done ? `Rep ${brokeAt + 1} · performed ${broken.done} instead of ${broken.target}`
        : `Rep ${brokeAt + 1} · skipped ${broken.target}`
    : !broken
    ? 'All letters correct'
    : broken.done
      ? `Broke at letter ${brokeAt + 1}: did ${broken.done} instead of ${broken.target}`
      : `Broke at letter ${brokeAt + 1}: ${broken.target} was not recognised`;
  return { rows, correctCount, accuracy: (correctCount / targets.length) * 100, summary };
}
