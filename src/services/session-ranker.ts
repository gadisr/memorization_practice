/**
 * Ranks a session among the learner's own sessions of the same drill, size and mode
 */

import { ColorMemorizationSessionData, NotationSessionData, SessionData } from '../types.js';
import { getAllSessions, getAllNotationSessions } from '../storage/storage-adapter.js';
import { hasComparableSpeed, sessionMode, sessionSize } from './session-mode.js';

export interface RankInfo {
  /** `baseline` has nothing comparable before it. `unranked` is correction practice. */
  kind: 'baseline' | 'ranked' | 'unranked';
  rank: number;
  totalCount: number;
  message: string;
}

export type RankableSession = SessionData | ColorMemorizationSessionData | NotationSessionData;

/** Rounded as the API stores it, so a saved score still equals the one on screen */
function accuracyOf(session: RankableSession): number {
  const accuracy = 'accuracy' in session ? session.accuracy : session.recallAccuracy;
  return Number(accuracy.toFixed(2));
}

function speedOf(session: RankableSession): number {
  return Number(session.averageTime.toFixed(3));
}

/** The API assigns its own id on save, so the start time also identifies a session */
function isSameSession(a: RankableSession, b: RankableSession): boolean {
  return a.id === b.id || Date.parse(a.date) === Date.parse(b.date);
}

function isComparable(a: RankableSession, b: RankableSession): boolean {
  return a.drillType === b.drillType && sessionSize(a) === sessionSize(b) && sessionMode(a) === sessionMode(b);
}

/** Negative when `a` is the better result, zero for a tie */
function compareResults(a: RankableSession, b: RankableSession): number {
  const byAccuracy = accuracyOf(b) - accuracyOf(a);
  if (byAccuracy !== 0) return byAccuracy;
  return hasComparableSpeed(a) && hasComparableSpeed(b) ? speedOf(a) - speedOf(b) : 0;
}

export function rankSession(session: RankableSession, history: RankableSession[]): RankInfo {
  if (sessionMode(session) === 'retry') {
    return { kind: 'unranked', rank: 0, totalCount: 0, message: 'Correction practice is not ranked.' };
  }

  const comparable = history.filter(other => isComparable(other, session) && !isSameSession(other, session));
  if (comparable.length === 0) {
    return { kind: 'baseline', rank: 1, totalCount: 1, message: 'First set of this kind. This is your baseline.' };
  }

  const results = comparable.map(other => compareResults(other, session));
  const rank = results.filter(result => result < 0).length + 1;
  const isTied = results.includes(0);
  const totalCount = comparable.length + 1;
  return { kind: 'ranked', rank, totalCount, message: rankMessage(rank, totalCount, isTied, accuracyOf(session)) };
}

export async function getSessionRank(session: SessionData | ColorMemorizationSessionData): Promise<RankInfo> {
  return rankSession(session, await getAllSessions());
}

export async function getNotationSessionRank(session: NotationSessionData): Promise<RankInfo> {
  return rankSession(session, await getAllNotationSessions());
}

function rankMessage(rank: number, totalCount: number, isTied: boolean, accuracy: number): string {
  const sets = `${totalCount} similar sets`;
  if (accuracy <= 0) return 'Your next set can build on this one.';
  if (rank > 1) return `${isTied ? 'Tied for ' : ''}${ordinalSuffix(rank)} of ${sets}.`;
  if (isTied) return `Matches your best of ${sets}.`;
  return accuracy === 100 ? `Your best clean set of ${sets}! 🎉` : `Your best of ${sets}! 🎉`;
}

/**
 * Get ordinal suffix for a number (1st, 2nd, 3rd, etc.)
 */
function ordinalSuffix(n: number): string {
  const j = n % 10;
  const k = n % 100;

  if (j === 1 && k !== 11) return `${n}st`;
  if (j === 2 && k !== 12) return `${n}nd`;
  if (j === 3 && k !== 13) return `${n}rd`;
  return `${n}th`;
}
