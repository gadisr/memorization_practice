// The rules for Old Pochmann setup moves: which pieces a setup must protect, which turns it may use,
// and how to route any target to a sticker the swap reaches in one turn.

import { POSITION_LETTERS } from '../models/cube-models.js';
import { movesToPermutation } from './cube-facelets.js';
import { pieceGroup } from './course-examples.js';
import { CORNER_LETTERS, EDGE_LETTERS } from './execution-tracker.js';
import { MoveApplier } from './move-applier.js';
import type { PieceType } from './tracing-grader.js';

export type SetupType = PieceType;

const faces = ['U', 'R', 'F', 'D', 'L', 'B'] as const;
// Speffz letter at each facelet index, in the face order used by facelet strings.
const faceletLetters = faces.flatMap(face => POSITION_LETTERS[face].flat()) as string[];
const words = (moves: string): string[] => moves.split(/\s+/).filter(Boolean);

export interface SetupRules {
  type: SetupType;
  /** The sticker the swap takes from. */
  swapSpot: string;
  buffer: string[];
  /** Pieces the swap also trades: two corners for edges, two edges for corners. */
  sidePieces: string[];
  safeLayers: string[];
  avoidLayers: string[];
  /** Stickers one allowed turn away from the swap spot, and the turns that take each one there. */
  doors: Record<string, string[]>;
  targets: string[];
}

/** Every sticker of the pieces a setup must leave where they are. */
export function protectedStickers(type: SetupType): string[] {
  return type === 'edge' ? ['b', 'm', 'B', 'N', 'Q', 'C', 'J', 'M'] : ['A', 'E', 'R', 'a', 'q', 'd', 'e'];
}

function rulesFor(type: SetupType): SetupRules {
  const isEdge = type === 'edge';
  return {
    type,
    swapSpot: isEdge ? 'd' : 'P',
    buffer: isEdge ? ['b', 'm'] : ['A', 'E', 'R'],
    sidePieces: isEdge ? ['B', 'N', 'Q', 'C', 'J', 'M'] : ['a', 'q', 'd', 'e'],
    safeLayers: isEdge ? ['L', 'D', 'Lw', 'Dw'] : ['R', 'F', 'D'],
    avoidLayers: isEdge ? ['U', 'R', 'F', 'B'] : ['U', 'L', 'B'],
    doors: isEdge ? { l: ["L'"], r: ['L'], x: ['L2'] } : {
      C: ['F'], F: ['F2'], U: ["F'"],
      M: ["R'"], N: ['R2'], O: ['R'],
      H: ['D2'], L: ['D'], T: ["D'"]
    },
    targets: isEdge ? EDGE_LETTERS : CORNER_LETTERS
  };
}
export const SETUP_RULES: Record<SetupType, SetupRules> = { edge: rulesFor('edge'), corner: rulesFor('corner') };

const movePattern = /^(Uw|Rw|Fw|Dw|Lw|Bw|[URFDLB])(['2])?$/;

/** Quarter turns in a move, with a half turn counted as two. */
export function quarterTurns(move: string): number {
  return move.endsWith('2') ? 2 : 1;
}

/** Where the sticker that started at `letter` is after these moves. */
export function stickerAfter(letter: string, moves: string[]): string {
  const start = faceletLetters.indexOf(letter);
  if (start < 0) throw new Error(`${letter} is not a sticker letter`);
  if (!moves.length) return letter;
  return faceletLetters[movesToPermutation(moves).indexOf(start)];
}

/** Each sticker the starting sticker visits, beginning with `letter`. */
export function setupRoute(letter: string, moves: string[]): string[] {
  const steps = [letter];
  moves.forEach((_, i) => steps.push(stickerAfter(letter, moves.slice(0, i + 1))));
  return steps;
}

/** Protected stickers that these moves take out of place, including flips and twists. */
export function disturbedPieces(type: SetupType, moves: string[]): string[] {
  return protectedStickers(type).filter(letter => stickerAfter(letter, moves) !== letter);
}

export interface SetupCheck {
  ok: boolean;
  reason: 'empty' | 'invalid' | 'unsafe' | 'not-at-spot' | 'ok';
  /** Where the target sticker ends up. */
  landedAt: string;
  unsafeMove: string;
  quarterTurns: number;
}

/** A setup works when every move is allowed and the target sticker ends up at the swap spot, whichever sticker it is. */
export function checkSetup({ type, letter, moves }: { type: SetupType; letter: string; moves: string[] }): SetupCheck {
  const rules = SETUP_RULES[type];
  const turns = moves.reduce((sum, move) => sum + quarterTurns(move), 0);
  const fail = (reason: SetupCheck['reason'], landedAt: string, unsafeMove = ''): SetupCheck =>
    ({ ok: false, reason, landedAt, unsafeMove, quarterTurns: turns });
  if (!moves.length) return fail('empty', letter);
  if (moves.some(move => !movePattern.test(move))) return fail('invalid', letter);
  const unsafe = moves.find(move => !rules.safeLayers.includes(move.replace(/['2]/g, '')));
  const landedAt = stickerAfter(letter, moves);
  if (unsafe) return fail('unsafe', landedAt, unsafe);
  if (landedAt !== rules.swapSpot) return fail('not-at-spot', landedAt);
  return { ok: true, reason: 'ok', landedAt, unsafeMove: '', quarterTurns: turns };
}

export function inverseMove(move: string): string {
  return move.endsWith('2') ? move : move.endsWith("'") ? move.slice(0, -1) : move + "'";
}

/** Reverse the order, then reverse each move. */
export function inverseMoves(moves: string): string {
  return words(moves).reverse().map(inverseMove).join(' ');
}

const applier = new MoveApplier();

/** The course's own setup and undo for a letter, straight from the engine. */
export function courseSetup(letter: string): { setup: string; undo: string } {
  const table = letter === letter.toLowerCase() ? applier.setupMoves : applier.cornerSetupMoves;
  const setup = table.get(letter) ?? '';
  return { setup, undo: setup ? inverseMoves(setup) : '' };
}

export interface SetupGuide {
  letter: string;
  doors: string[];
  turns: number;
}

/** The course setup described as a route to a door, then the turn into the swap spot. */
export function setupGuide(letter: string): SetupGuide {
  const type: SetupType = letter === letter.toLowerCase() ? 'edge' : 'corner';
  const moves = words(courseSetup(letter).setup);
  const doors = moves.length ? setupRoute(letter, moves.slice(0, -1)).slice(1) : [];
  return { letter, doors, turns: moves.reduce((sum, move) => sum + quarterTurns(move), 0) };
}

/** The other stickers of the same piece, which a setup must never turn into the swap spot. */
export function wrongStickers(letter: string): string[] {
  const type: SetupType = letter === letter.toLowerCase() ? 'edge' : 'corner';
  return pieceGroup(letter, type).filter(other => other !== letter);
}
