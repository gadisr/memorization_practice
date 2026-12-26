/**
 * Unified storage adapter that uses API when authenticated, localStorage when not
 */

import { SessionData, NotationSessionData } from '../types.js';
import { getAuthState, getIdentityVersion, waitForAuthInit } from '../services/auth-service.js';
import { keepUnmigrated } from '../services/learning-path.js';
import { collectPagedRecords } from '../services/session-paging.js';
import * as apiClient from '../services/api-client.js';
import * as localSessionStorage from './session-storage.js';
import * as localNotationStorage from './notation-storage.js';

export async function saveSession(session: SessionData): Promise<void> {
  const { isAuthenticated } = getAuthState();
  
  if (isAuthenticated) {
    await apiClient.createSession(session);
  } else {
    localSessionStorage.saveSession(session);
  }
}

export async function getAllSessions(): Promise<SessionData[]> {
  const { isAuthenticated } = await waitForAuthInit();
  console.log('getAllSessions - isAuthenticated:', isAuthenticated);
  
  if (isAuthenticated) {
    console.log('Loading sessions from API...');
    return await collectPagedRecords((skip, limit) => apiClient.getUserSessions(skip, limit));
  } else {
    console.log('Loading sessions from localStorage...');
    return localSessionStorage.getAllSessions();
  }
}

export async function saveNotationSession(session: NotationSessionData): Promise<void> {
  const { isAuthenticated } = getAuthState();
  
  if (isAuthenticated) {
    await apiClient.createNotationSession(session);
  } else {
    localNotationStorage.saveNotationSession(session);
  }
}

export async function getAllNotationSessions(): Promise<NotationSessionData[]> {
  const { isAuthenticated } = await waitForAuthInit();
  console.log('getAllNotationSessions - isAuthenticated:', isAuthenticated);
  
  if (isAuthenticated) {
    console.log('Loading notation sessions from API...');
    return await collectPagedRecords((skip, limit) => apiClient.getUserNotationSessions(skip, limit));
  } else {
    console.log('Loading notation sessions from localStorage...');
    return localNotationStorage.getAllNotationSessions();
  }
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
  const localSessions = localSessionStorage.getAllSessions();
  const localNotationSessions = localNotationStorage.getAllNotationSessions();

  if (localSessions.length === 0 && localNotationSessions.length === 0) {
    return { uploaded: 0, failed: 0, stopped: false };
  }

  if (!identityStillCurrent(version, uid)) {
    return { uploaded: 0, failed: 0, stopped: true };
  }

  console.log(`Migrating ${localSessions.length} sessions and ${localNotationSessions.length} notation sessions...`);

  const uploadedSessionIds: string[] = [];
  let failed = 0;
  for (const session of localSessions) {
    if (!identityStillCurrent(version, uid)) {
      localSessionStorage.saveAllSessions(keepUnmigrated(localSessions, uploadedSessionIds));
      return { uploaded: uploadedSessionIds.length, failed, stopped: true };
    }
    try {
      await apiClient.createSession(session);
      uploadedSessionIds.push(session.id);
    } catch (error) {
      failed += 1;
      console.error('Failed to migrate session:', session.id, error);
    }
  }

  const uploadedNotationIds: string[] = [];
  for (const session of localNotationSessions) {
    if (!identityStillCurrent(version, uid)) {
      localSessionStorage.saveAllSessions(keepUnmigrated(localSessions, uploadedSessionIds));
      localNotationStorage.saveAllNotationSessions(keepUnmigrated(localNotationSessions, uploadedNotationIds));
      return { uploaded: uploadedSessionIds.length + uploadedNotationIds.length, failed, stopped: true };
    }
    try {
      await apiClient.createNotationSession(session);
      uploadedNotationIds.push(session.id);
    } catch (error) {
      failed += 1;
      console.error('Failed to migrate notation session:', session.id, error);
    }
  }

  if (!identityStillCurrent(version, uid)) {
    return { uploaded: uploadedSessionIds.length + uploadedNotationIds.length, failed, stopped: true };
  }

  localSessionStorage.saveAllSessions(keepUnmigrated(localSessions, uploadedSessionIds));
  localNotationStorage.saveAllNotationSessions(keepUnmigrated(localNotationSessions, uploadedNotationIds));

  const uploaded = uploadedSessionIds.length + uploadedNotationIds.length;
  console.log('Migration complete!');
  return { uploaded, failed, stopped: false };
}

