/**
 * A voluntary private deadline. A campaign URL may offer it and cannot enroll anyone.
 */

import { addCalendarDays } from '../utils/local-date.js';
import type { KeyValueStore } from './learning-path.js';
import {
  readHabits,
  writeChallenge,
  type PersonalChallenge
} from '../storage/weekly-practice-local.js';

export const CHALLENGE_DEFAULT_DAYS = 30;

export function defaultChallengeEnd(startDate: string): string {
  return addCalendarDays(startDate, CHALLENGE_DEFAULT_DAYS - 1);
}

export function challengeFromUrl(search: string, stored: PersonalChallenge | null): {
  enrolled: boolean;
  preselectOffer: boolean;
} {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const offered = params.get('challenge') === 'offer' || params.get('offer') === 'challenge';
  return {
    enrolled: stored?.status === 'active' || stored?.status === 'paused',
    preselectOffer: offered && stored?.status !== 'active' && stored?.status !== 'paused'
  };
}

export function visibleChallenge(
  stored: PersonalChallenge,
  today: string,
  activated: boolean,
  preselectOffer: boolean
): PersonalChallenge {
  if (stored.status === 'active' && stored.endDate && today > stored.endDate) {
    return { ...stored, status: 'lapsed' };
  }
  if (stored.status === 'none' && (activated || preselectOffer)) {
    return { ...stored, status: 'offered' };
  }
  return stored;
}

export function acceptChallenge(
  owner: string | null,
  today: string,
  store?: KeyValueStore,
  options: { endDate?: string } = {}
): PersonalChallenge {
  const challenge: PersonalChallenge = {
    status: 'active',
    startDate: today,
    endDate: options.endDate ?? defaultChallengeEnd(today),
    pausedOn: null
  };
  writeChallenge(owner, challenge, store);
  return challenge;
}

export function editChallengeEnd(owner: string | null, endDate: string, store?: KeyValueStore): PersonalChallenge {
  const current = readHabits(owner, store).challenge;
  const challenge = { ...current, endDate, status: current.status === 'lapsed' ? 'active' : current.status };
  writeChallenge(owner, challenge, store);
  return challenge;
}

export function pauseChallenge(owner: string | null, today: string, store?: KeyValueStore): PersonalChallenge {
  const challenge = { ...readHabits(owner, store).challenge, status: 'paused' as const, pausedOn: today };
  writeChallenge(owner, challenge, store);
  return challenge;
}

export function resumeChallenge(owner: string | null, today: string, store?: KeyValueStore): PersonalChallenge {
  const current = readHabits(owner, store).challenge;
  const challenge = { ...current, status: 'active' as const, pausedOn: null };
  writeChallenge(owner, challenge, store);
  return challenge;
}

export function lapseIfNeeded(owner: string | null, today: string, store?: KeyValueStore): PersonalChallenge {
  const current = readHabits(owner, store).challenge;
  if ((current.status === 'active' || current.status === 'paused') && current.endDate && today > current.endDate) {
    const challenge = { ...current, status: 'lapsed' as const };
    writeChallenge(owner, challenge, store);
    return challenge;
  }
  return current;
}

export function cancelChallenge(owner: string | null, store?: KeyValueStore): PersonalChallenge {
  const challenge = { ...readHabits(owner, store).challenge, status: 'cancelled' as const, pausedOn: null };
  writeChallenge(owner, challenge, store);
  return challenge;
}
