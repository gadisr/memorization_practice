/**
 * Type definitions for BLD Memory Trainer
 */

export enum DrillType {
  FLASH_PAIRS = 'FLASH_PAIRS',
  EDGE_NOTATION_DRILL = 'EDGE_NOTATION_DRILL',
  CORNER_NOTATION_DRILL = 'CORNER_NOTATION_DRILL',
  CORNER_TRACING_DRILL = 'CORNER_TRACING_DRILL',
  EDGE_TRACING_DRILL = 'EDGE_TRACING_DRILL',
  EDGE_MEMORIZATION = 'EDGE_MEMORIZATION',
  CORNER_MEMORIZATION = 'CORNER_MEMORIZATION',
  ALGORITHM_DRILL = 'ALGORITHM_DRILL',
  LETTER_EXECUTION = 'LETTER_EXECUTION',
  BLIND_SEQUENCE = 'BLIND_SEQUENCE'
}

export enum QualityMetric {
  VIVIDNESS = 'VIVIDNESS',
  FLOW = 'FLOW'
}

export interface LetterPair {
  pair: string;
  displayOrder: number;
  timestamp?: number;
}

export interface DrillConfig {
  type: DrillType;
  defaultPairCount: number;
  qualityMetric: QualityMetric;
  description: string;
  introduction?: string;
  howItHelps?: string;
  lessonUrl: string;
}

export interface RecallValidation {
  isOrderRequired: boolean;
  correctPairs: string[];
  incorrectPairs: string[];
  missedPairs: string[];
  extraPairs: string[];
  accuracy: number;
}

export interface SessionData {
  id: string;
  date: string;
  drillType: DrillType;
  pairCount: number;
  pairs: LetterPair[];
  timings: number[];
  averageTime: number;
  totalTime?: number;
  recallAccuracy: number;
  userRecall?: string;
  recallValidation?: RecallValidation;
  vividness?: number;
  flow?: number;
  notes?: string;
  /** When the result was graded. Set once, so a retried save keeps its date. */
  gradedAt?: string;
  /** ID of the dated activity for this session, when the API gave the session its own ID */
  activityId?: string;
}

export type DrillOutcome = 'graded' | 'saved' | 'discarded';
export type SolveSource = 'lesson-9' | 'lesson-10' | 'journal';

export type ActivityDetails =
  | { kind: 'drill'; drillType: DrillType; outcome: DrillOutcome }
  /** A repeat of missed items. Never counts as a practice day. */
  | { kind: 'correction'; drillType: DrillType }
  | { kind: 'lesson'; lesson: number }
  | { kind: 'solve'; source: SolveSource; withdrawn?: boolean };

/** One dated thing a learner did. Holds no answers or scores. */
export type PracticeActivity = ActivityDetails & {
  version: 1;
  id: string;
  occurredAt: string;
  timeZone: string;
  /** The device reported no usable zone, so UTC was used */
  isTimeZoneFallback: boolean;
  /** Calendar date where the learner was. Never recalculated for another zone. */
  localDate: string;
};

export interface CubeColor {
  name: string;
  hex: string;
}

export interface EdgePiece {
  colors: [string, string];
  notation: string;
  displayOrder?: number;
}

export interface CornerPiece {
  colors: [string, string, string];
  notation: string;
  displayOrder?: number;
}

export interface NotationAttempt {
  pieceColors: string[];
  correctAnswer: string;
  userAnswer: string;
  isCorrect: boolean;
  timeSeconds: number;
}

export interface NotationSessionData {
  id: string;
  date: string;
  drillType: DrillType.EDGE_NOTATION_DRILL | DrillType.CORNER_NOTATION_DRILL;
  attempts: NotationAttempt[];
  totalPieces: number;
  correctCount: number;
  accuracy: number;
  averageTime: number;
  totalTime?: number;
  notes?: string;
  /** A repeat of missed pieces. Never saved, ranked or used for speed. */
  isCorrection?: boolean;
  /** An eight-sticker spaced review set. Untimed and kept out of speed ranks. */
  isReview?: boolean;
  gradedAt?: string;
  activityId?: string;
}

export interface ColorMemorizationSessionData {
  id: string;
  date: string;
  drillType: DrillType.EDGE_MEMORIZATION | DrillType.CORNER_MEMORIZATION;
  pieces: (EdgePiece | CornerPiece)[];
  pieceCount: number;
  letters: string[];  // The letters corresponding to the pieces (ordered)
  timings: number[];
  averageTime: number;
  totalTime?: number;
  recallAccuracy: number;
  userRecall?: string;
  recallValidation?: RecallValidation;
  vividness?: number;
  flow?: number;
  notes?: string;
  gradedAt?: string;
}


