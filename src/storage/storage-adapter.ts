/**
 * Unified storage adapter that uses API when authenticated, localStorage when not
 */

import { SessionData, NotationSessionData, PracticeActivity } from '../types.js';
import { getAuthState, getIdentityVersion, waitForAuthInit } from '../services/auth-service.js';
import { keepUnmigrated } from '../services/learning-path.js';
import { currentOwner, syncPracticeActivities } from '../services/practice-activity-sync.js';
import { collectPagedRecords } from '../services/session-paging.js';
import * as apiClient from '../services/api-client.js';
import * as localSessionStorage from './session-storage.js';
import * as localNotationStorage from './notation-storage.js';
import { claimGuestActivities, readStoredActivities } from './practice-activity-local.js';
import { claimGuestReviewEvents } from './sticker-review-local.js';
import { claimGuestJournal } from './attempt-journal-local.js';
import { claimGuestPlan } from './daily-plan-local.js';
import { claimGuestTracingResults } from './tracing-evidence-local.js';
import { claimGuestFeedback } from './drill-feedback-local.js';
import { isDiscardedResult, rememberDiscardedResult, type DiscardKind } from './discarded-results-local.js';
import {
  deleteAccountSession,
  markAccountSessionSynced,
  mergeOwnerSessions,
  pendingAccountSessions,
  readAccountSessions,
  writeAccountSession
} from './account-session-local.js';
import { deleteTracingResult } from './tracing-evidence-local.js';
import { syncDailyPlans } from '../services/daily-plan-sync.js';
import { syncTracingResults } from '../services/tracing-evidence-sync.js';
import { syncDrillFeedback } from '../services/drill-feedback-sync.js';
import { syncStickerReviews } from '../services/sticker-review-sync.js';
import { syncAttemptJournal } from '../services/attempt-journal-sync.js';
import { bindConfirmedGuestImport, measurementGuestKey, rotateMeasurementGuestKey } from '../services/measurement.js';

export async function saveSession(session: SessionData): Promise<void> {
  const { isAuthenticated, user } = getAuthState();
  const owner = isAuthenticated ? user?.uid ?? currentOwner() : null;
  if (isDiscardedResult(owner, 'session', session.id)) return;
  
  if (isAuthenticated && owner) {
    writeAccountSession(owner, 'session', session, 'pending');
    await apiClient.createSession(session, user?.uid);
    markAccountSessionSynced(owner, 'session', session.id);
  } else {
    localSessionStorage.saveSession(session);
  }
}

export async function getAllSessions(): Promise<SessionData[]> {
  const { isAuthenticated, user } = await waitForAuthInit();
  console.log('getAllSessions - isAuthenticated:', isAuthenticated);
  
  if (isAuthenticated) {
    console.log('Loading sessions from API...');
    const uid = user?.uid ?? currentOwner();
    try {
      const remote = await collectPagedRecords((skip, limit) => apiClient.getUserSessions(skip, limit));
      return mergeOwnerSessions(remote, readAccountSessions(uid, 'session'), 'session')
        .filter(session => !isDiscardedResult(uid, 'session', session.activityId || session.id));
    } catch (error) {
      console.error('Sessions could not be loaded:', error);
      const local = mergeOwnerSessions([], readAccountSessions(uid, 'session'), 'session');
      if (local.length) return local;
      throw error;
    }
  } else {
    console.log('Loading sessions from localStorage...');
    return localSessionStorage.getAllSessions();
  }
}

export async function saveNotationSession(session: NotationSessionData): Promise<void> {
  const { isAuthenticated, user } = getAuthState();
  const owner = isAuthenticated ? user?.uid ?? currentOwner() : null;
  if (isDiscardedResult(owner, 'notation', session.id)) return;
  
  if (isAuthenticated && owner) {
    writeAccountSession(owner, 'notation', session, 'pending');
    await apiClient.createNotationSession(session, user?.uid);
    markAccountSessionSynced(owner, 'notation', session.id);
  } else {
    localNotationStorage.saveNotationSession(session);
  }
}

export async function discardSession(kind: DiscardKind, resultId: string): Promise<void> {
  const { isAuthenticated, user } = getAuthState();
  const owner = isAuthenticated ? user?.uid ?? currentOwner() : null;
  rememberDiscardedResult(owner, kind, resultId);
  if (kind === 'session') localSessionStorage.deleteSession(resultId);
  if (kind === 'notation') localNotationStorage.deleteNotationSession(resultId);
  if (kind === 'tracing') deleteTracingResult(owner, resultId);
  if (owner && (kind === 'session' || kind === 'notation')) deleteAccountSession(owner, kind, resultId);
  if (!isAuthenticated) return;
  if (kind === 'session') await apiClient.deleteSession(resultId, user?.uid);
  else if (kind === 'notation') await apiClient.deleteNotationSession(resultId, user?.uid);
  else await apiClient.deleteTracingResult(resultId, user?.uid);
}

export async function getAllNotationSessions(): Promise<NotationSessionData[]> {
  const { isAuthenticated, user } = await waitForAuthInit();
  console.log('getAllNotationSessions - isAuthenticated:', isAuthenticated);
  
  if (isAuthenticated) {
    console.log('Loading notation sessions from API...');
    const uid = user?.uid ?? currentOwner();
    try {
      const remote = await collectPagedRecords((skip, limit) => apiClient.getUserNotationSessions(skip, limit));
      return mergeOwnerSessions(remote, readAccountSessions(uid, 'notation'), 'notation')
        .filter(session => !isDiscardedResult(uid, 'notation', session.activityId || session.id));
    } catch (error) {
      console.error('Notation sessions could not be loaded:', error);
      const local = mergeOwnerSessions([], readAccountSessions(uid, 'notation'), 'notation');
      if (local.length) return local;
      throw error;
    }
  } else {
    console.log('Loading notation sessions from localStorage...');
    return localNotationStorage.getAllNotationSessions();
  }
}

/** Retry signed-in results that stayed on this device after a failed save. */
export async function retryPendingAccountSaves(): Promise<boolean> {
  const { isAuthenticated, user } = getAuthState();
  const owner = isAuthenticated ? user?.uid ?? currentOwner() : null;
  if (!owner) return true;
  let ok = true;
  for (const entry of pendingAccountSessions(owner)) {
    try {
      if (entry.kind === 'session') await apiClient.createSession(entry.session as SessionData, owner);
      else await apiClient.createNotationSession(entry.session as NotationSessionData, owner);
      markAccountSessionSynced(owner, entry.kind, entry.id);
    } catch (error) {
      ok = false;
      console.error('Pending result could not be saved:', error);
    }
  }
  return ok;
}

/** Dated practice for this learner. Uses what this device still holds when the API cannot be read. */
export async function getAllPracticeActivities(): Promise<PracticeActivity[]> {
  const { isAuthenticated, user } = await waitForAuthInit();
  const uid = isAuthenticated ? user?.uid ?? null : null;
  let remote: PracticeActivity[] = [];
  if (uid) {
    try {
      remote = await collectPagedRecords((skip, limit) =>
        apiClient.getPracticeActivities(skip, limit, { expectedUid: uid }));
    } catch (error) {
      console.error('Practice activities could not be loaded:', error);
    }
  }
  const byId = new Map(remote.map(activity => [activity.id, activity]));
  readStoredActivities(uid).forEach(({ activity, sync }) => {
    if (sync !== 'synced' || !byId.has(activity.id)) byId.set(activity.id, activity);
  });
  return [...byId.values()];
}

const TRANSFER_KEY = 'bld_guest_session_transfers';

/** Accounts that guest sessions are already on their way to, by session ID. */
function readTransfers(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(TRANSFER_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function writeTransfers(transfers: Record<string, string>): void {
  try {
    localStorage.setItem(TRANSFER_KEY, JSON.stringify(transfers));
  } catch (error) {
    // A full browser must still be able to move its sessions to the account
    console.error('Session transfer could not be reserved:', error);
  }
}

/** Reserve guest sessions for this account. Sessions that failed to reach another account stay with that one. */
function claimGuestSessions<T extends { id: string }>(uid: string, sessions: T[]): T[] {
  const transfers = readTransfers();
  const claimed = sessions.filter(({ id }) => (transfers[id] ?? uid) === uid);
  claimed.forEach(({ id }) => { transfers[id] = uid; });
  writeTransfers(transfers);
  return claimed;
}

/** Remove sessions that reached the account, keeping any that were added meanwhile. */
function removeTransferred(sessionIds: string[], notationIds: string[]): void {
  if (sessionIds.length) {
    localSessionStorage.saveAllSessions(keepUnmigrated(localSessionStorage.getAllSessions(), sessionIds));
  }
  if (notationIds.length) {
    localNotationStorage.saveAllNotationSessions(
      keepUnmigrated(localNotationStorage.getAllNotationSessions(), notationIds)
    );
  }
  const done = new Set([...sessionIds, ...notationIds]);
  const waiting = Object.entries(readTransfers()).filter(([id]) => !done.has(id));
  writeTransfers(Object.fromEntries(waiting));
}

/**
 * Migrate localStorage data to API when user authenticates
 */
export interface MigrationResult {
  uploaded: number;
  failed: number;
  stopped: boolean;
}

function identityStillCurrent(version: number, uid: string | null): boolean {
  return getIdentityVersion() === version && (getAuthState().user?.uid ?? null) === uid && getAuthState().isAuthenticated;
}

let migrationInFlight: Promise<MigrationResult> | null = null;
let migrationKey = '';

export async function migrateLocalDataToAPI(): Promise<MigrationResult> {
  const version = getIdentityVersion();
  const uid = getAuthState().user?.uid ?? null;
  const key = `${version}:${uid ?? ''}`;
  if (migrationInFlight && migrationKey === key) return migrationInFlight;

  migrationKey = key;
  migrationInFlight = runLocalMigration(version, uid).finally(() => {
    if (migrationKey === key) migrationInFlight = null;
  });
  return migrationInFlight;
}

async function runLocalMigration(version: number, uid: string | null): Promise<MigrationResult> {
  const guestSessions = localSessionStorage.getAllSessions();
  const guestNotationSessions = localNotationStorage.getAllNotationSessions();
  const hasSessions = guestSessions.length > 0 || guestNotationSessions.length > 0;

  if (!uid || !identityStillCurrent(version, uid)) {
    return { uploaded: 0, failed: 0, stopped: hasSessions };
  }

  // Dates follow the practice they belong to. Lessons and the first solve wait for the Import button.
  claimGuestActivities(uid, ['drill', 'correction']);
  claimGuestReviewEvents(uid);
  claimGuestJournal(uid);
  claimGuestPlan(uid);
  claimGuestTracingResults(uid);
  claimGuestFeedback(uid);
  void bindConfirmedGuestImport(measurementGuestKey()).then(bound => {
    if (bound) rotateMeasurementGuestKey();
  }).catch(() => undefined);
  void syncPracticeActivities();
  void syncStickerReviews();
  void syncAttemptJournal();
  void syncDailyPlans();
  void syncTracingResults();
  void syncDrillFeedback();
  if (!hasSessions) return { uploaded: 0, failed: 0, stopped: false };

  const localSessions = claimGuestSessions(uid, guestSessions);
  const localNotationSessions = claimGuestSessions(uid, guestNotationSessions);
  console.log(`Migrating ${localSessions.length} sessions and ${localNotationSessions.length} notation sessions...`);

  const uploadedSessionIds: string[] = [];
  const uploadedNotationIds: string[] = [];
  let failed = 0;
  const finish = (stopped: boolean): MigrationResult => {
    removeTransferred(uploadedSessionIds, uploadedNotationIds);
    return { uploaded: uploadedSessionIds.length + uploadedNotationIds.length, failed, stopped };
  };

  for (const session of localSessions) {
    if (!identityStillCurrent(version, uid)) return finish(true);
    try {
      await apiClient.createSession(session, uid);
      uploadedSessionIds.push(session.id);
    } catch (error) {
      failed += 1;
      console.error('Failed to migrate session:', session.id, error);
    }
  }

  for (const session of localNotationSessions) {
    if (!identityStillCurrent(version, uid)) return finish(true);
    try {
      await apiClient.createNotationSession(session, uid);
      uploadedNotationIds.push(session.id);
    } catch (error) {
      failed += 1;
      console.error('Failed to migrate notation session:', session.id, error);
    }
  }

  return finish(!identityStillCurrent(version, uid));
}
