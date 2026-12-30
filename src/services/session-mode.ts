/**
 * How a session was practiced. Only sessions of the same drill, size and mode are comparable.
 */

import { getDrillConfig } from '../config/drill-config.js';
import { DrillType } from '../types.js';

/** A notation set covers every sticker of its kind. Smaller sets run without a visible clock. */
export const FULL_NOTATION_SIZE = 24;

export type SessionMode = 'full' | 'short' | 'untimed' | 'retry';

/** The fields shared by pair, color memorization and notation sessions */
export interface PracticedSession {
  drillType: DrillType;
  averageTime: number;
  pairCount?: number;
  pieceCount?: number;
  totalPieces?: number;
  isCorrection?: boolean;
  isReview?: boolean;
}

export function sessionSize(session: PracticedSession): number {
  return session.totalPieces ?? session.pieceCount ?? session.pairCount ?? 0;
}

function isNotationDrill(drillType: DrillType): boolean {
  return drillType === DrillType.EDGE_NOTATION_DRILL || drillType === DrillType.CORNER_NOTATION_DRILL;
}

export function sessionMode(session: PracticedSession): SessionMode {
  if (session.isCorrection) return 'retry';
  if (session.isReview) return 'untimed';
  const fullSize = isNotationDrill(session.drillType)
    ? FULL_NOTATION_SIZE
    : getDrillConfig(session.drillType)?.defaultPairCount ?? 0;
  if (sessionSize(session) < fullSize) return 'short';
  return session.averageTime > 0 ? 'full' : 'untimed';
}

/** Corrections, untimed sets and short notation sets say nothing about speed. */
export function hasComparableSpeed(session: PracticedSession): boolean {
  const mode = sessionMode(session);
  switch (mode) {
    case 'full':
      return true;
    case 'short':
      return !isNotationDrill(session.drillType) && session.averageTime > 0;
    case 'untimed':
    case 'retry':
      return false;
    default: {
      const unexpected: never = mode;
      throw new Error(`Unknown session mode: ${unexpected}`);
    }
  }
}
