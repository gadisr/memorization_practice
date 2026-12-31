/**
 * Weekly targets, snapshots and a private challenge, one store per owner.
 * Guests stay on this device. Import is explicit.
 */

import type { KeyValueStore } from '../services/learning-path.js';
import { browserStore } from './practice-activity-local.js';

const STORE_KEY = 'bld_weekly_practice_v1';
const STORE_VERSION = 1;

export type ChallengeStatus = 'none' | 'offered' | 'active' | 'paused' | 'lapsed' | 'cancelled';
export type WeeklySnapshotMap = Record<string, number>;

export interface PersonalChallenge {
  status: ChallengeStatus;
  startDate: string | null;
  endDate: string | null;
  pausedOn: string | null;
}

export interface HabitsState {
  version: number;
  currentTarget: number;
  pendingTarget: number | null;
  pendingFromWeek: string | null;
  snapshots: WeeklySnapshotMap;
  challenge: PersonalChallenge;
  guestKey?: string;
  importedBy?: string;
  sync?: 'local' | 'pending' | 'synced';
}

const EMPTY_CHALLENGE: PersonalChallenge = {
  status: 'none',
  startDate: null,
  endDate: null,
  pausedOn: null
};

export function emptyHabits(): HabitsState {
  return {
    version: STORE_VERSION,
    currentTarget: 4,
    pendingTarget: null,
    pendingFromWeek: null,
    snapshots: {},
    challenge: { ...EMPTY_CHALLENGE },
    sync: 'local'
  };
}

function ownerKey(owner: string | null): string {
  return owner ? `${STORE_KEY}:${owner}` : STORE_KEY;
}

function createGuestKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function readHabits(owner: string | null, store: KeyValueStore = browserStore): HabitsState {
  try {
    const parsed = JSON.parse(store.getItem(ownerKey(owner)) ?? 'null') as HabitsState | null;
    if (!parsed || parsed.version !== STORE_VERSION) return emptyHabits();
    return {
      ...emptyHabits(),
      ...parsed,
      snapshots: parsed.snapshots ?? {},
      challenge: { ...EMPTY_CHALLENGE, ...parsed.challenge }
    };
  } catch {
    return emptyHabits();
  }
}

export function writeHabits(owner: string | null, state: HabitsState, store: KeyValueStore = browserStore): boolean {
  if (state.version !== STORE_VERSION) return false;
  try {
    const guestKey = owner ? state.guestKey : state.guestKey ?? createGuestKey();
    store.setItem(ownerKey(owner), JSON.stringify({
      ...state,
      guestKey,
      sync: owner ? state.sync ?? 'pending' : 'local'
    }));
    return true;
  } catch {
    return false;
  }
}

export function writeWeeklyTarget(
  owner: string | null,
  target: number,
  today: string,
  store: KeyValueStore = browserStore
): HabitsState {
  const state = readHabits(owner, store);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const monday = new Date(Date.parse(`${today}T00:00:00Z`) - ((weekday + 6) % 7) * 86400000)
    .toISOString()
    .slice(0, 10);
  const snapshots = { ...state.snapshots, [monday]: state.snapshots[monday] ?? target };
  const next = { ...state, currentTarget: snapshots[monday], snapshots, sync: owner ? 'pending' as const : 'local' as const };
  writeHabits(owner, next, store);
  return next;
}

export function writeChallenge(
  owner: string | null,
  challenge: PersonalChallenge,
  store: KeyValueStore = browserStore
): HabitsState {
  const next = { ...readHabits(owner, store), challenge, sync: owner ? 'pending' as const : 'local' as const };
  writeHabits(owner, next, store);
  return next;
}

export function markHabitsSynced(owner: string, store: KeyValueStore = browserStore): void {
  writeHabits(owner, { ...readHabits(owner, store), sync: 'synced' }, store);
}

/** Give a guest weekly history to one account. Keep separate never calls this. */
export function claimGuestHabits(uid: string, store: KeyValueStore = browserStore): number {
  const guest = readHabits(null, store);
  const hasGuest = guest.challenge.status !== 'none'
    || guest.currentTarget !== 4
    || guest.pendingTarget != null
    || Object.keys(guest.snapshots).length > 0
    || Boolean(guest.guestKey);
  if (!hasGuest || guest.importedBy) return 0;
  const account = readHabits(uid, store);
  const merged: HabitsState = {
    ...account,
    currentTarget: account.currentTarget !== 4 ? account.currentTarget : guest.currentTarget,
    pendingTarget: account.pendingTarget ?? guest.pendingTarget,
    pendingFromWeek: account.pendingFromWeek ?? guest.pendingFromWeek,
    snapshots: { ...guest.snapshots, ...account.snapshots },
    challenge: account.challenge.status !== 'none' ? account.challenge : guest.challenge,
    guestKey: guest.guestKey,
    sync: 'pending'
  };
  if (!writeHabits(uid, merged, store)) return 0;
  writeHabits(null, { ...emptyHabits(), guestKey: createGuestKey(), importedBy: uid }, store);
  return 1;
}
