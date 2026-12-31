/**
 * Sends an account's weekly target and private challenge. Guests stay on this device.
 */

import { getAuthState, getCurrentUser, waitForAuthInit } from './auth-service.js';
import { getChallenge, getWeeklyPractice, putChallenge, putWeeklyPractice } from './api-client.js';
import { markHabitsSynced, readHabits, writeChallenge, writeHabits } from '../storage/weekly-practice-local.js';
import { localDateString, observeTimeZone } from '../utils/local-date.js';

let queue: Promise<unknown> = Promise.resolve();

export function syncHabits(): Promise<boolean> {
  const result = queue.then(() => runSync()).catch(error => {
    console.error('Weekly practice sync failed:', error);
    return false;
  });
  queue = result;
  return result;
}

async function runSync(): Promise<boolean> {
  await waitForAuthInit();
  const uid = getAuthState().user?.uid;
  if (!uid || getCurrentUser()?.uid !== uid) return false;
  const today = localDateString(new Date(), observeTimeZone().timeZone);
  const local = readHabits(uid);
  if (local.sync !== 'synced') {
    if (local.pendingTarget) await putWeeklyPractice({ today, target: local.pendingTarget }, uid);
    if (local.challenge.status !== 'none' && local.challenge.status !== 'offered') {
      await putChallenge({
        action: local.challenge.status === 'cancelled' ? 'cancel'
          : local.challenge.status === 'paused' ? 'pause'
          : local.challenge.status === 'lapsed' ? 'edit'
          : 'accept',
        today,
        endDate: local.challenge.endDate
      }, uid);
    }
    markHabitsSynced(uid);
  }
  const remoteWeekly = await getWeeklyPractice(today, uid).catch(() => null);
  if (remoteWeekly) {
    writeHabits(uid, {
      ...readHabits(uid),
      currentTarget: remoteWeekly.current_target,
      pendingTarget: remoteWeekly.pending_target,
      pendingFromWeek: remoteWeekly.pending_from_week,
      snapshots: remoteWeekly.snapshots ?? {},
      sync: 'synced'
    });
  }
  const remoteChallenge = await getChallenge(today, uid).catch(() => null);
  if (remoteChallenge && remoteChallenge.status !== 'none') {
    writeChallenge(uid, {
      status: remoteChallenge.status,
      startDate: remoteChallenge.start_date,
      endDate: remoteChallenge.end_date,
      pausedOn: remoteChallenge.paused_on
    });
    markHabitsSynced(uid);
  }
  return true;
}
