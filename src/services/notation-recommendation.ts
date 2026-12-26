/**
 * Next-step advice after a notation set.
 * Thresholds are a teaching hypothesis: below 60% review, 60-79% retry, 80% and above continue.
 */

import { DrillType } from '../types.js';

export type RecommendationAction = 'review' | 'retry' | 'continue';

export interface NotationRecommendation {
  action: RecommendationAction;
  accuracy: number;
  label: string;
  detail: string;
}

export function notationAccuracy(correctCount: number, totalPieces: number): number {
  if (totalPieces <= 0) return 0;
  return (correctCount / totalPieces) * 100;
}

/** Edge sets below 60% get a guided review. Corner sets use the same cutoffs, but a weak result leads to retry. */
export function recommendNextAction(
  correctCount: number,
  totalPieces: number,
  drillType: DrillType.EDGE_NOTATION_DRILL | DrillType.CORNER_NOTATION_DRILL
): NotationRecommendation {
  const accuracy = notationAccuracy(correctCount, totalPieces);
  if (accuracy >= 80) {
    return {
      action: 'continue',
      accuracy,
      label: drillType === DrillType.EDGE_NOTATION_DRILL ? 'Continue to corner notation' : 'Continue',
      detail: 'This set is strong enough to move on. You can still review any mistake.'
    };
  }
  if (accuracy >= 60) {
    return {
      action: 'retry',
      accuracy,
      label: 'Retry mistakes',
      detail: 'Retry the missed stickers. The example stays available if you want to review first.'
    };
  }
  if (drillType === DrillType.CORNER_NOTATION_DRILL) {
    return {
      action: 'retry',
      accuracy,
      label: 'Retry mistakes',
      detail: 'This corner set needs another pass. Guided review is available for edges only.'
    };
  }
  return {
    action: 'review',
    accuracy,
    label: 'Review one missed edge',
    detail: 'Review one missed edge with both stickers highlighted before trying corners.'
  };
}

export function pickTransferEdge<T extends { colors: [string, string] }>(
  edges: T[],
  reviewed: [string, string]
): T | undefined {
  return edges.find(edge => edge.colors[0] !== reviewed[0] || edge.colors[1] !== reviewed[1]);
}
