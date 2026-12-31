/**
 * One invitation policy for every registration container.
 * A first set never earns the prompt. Prior dismissals stay dismissed.
 */

export const REGISTRATION_DISMISSED_KEY = 'registration-prompt-dismissed';

export interface RegistrationEvidence {
  isAuthenticated: boolean;
  dismissed: boolean;
  inSet: boolean;
  independentGradedSets: number;
  learningDays: number;
  improvedOverBaseline: boolean;
}

export function isRegistrationDismissed(store: { getItem(key: string): string | null } = localStorage): boolean {
  try {
    return store.getItem(REGISTRATION_DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function dismissRegistration(store: { setItem(key: string, value: string): void } = localStorage): void {
  try {
    store.setItem(REGISTRATION_DISMISSED_KEY, 'true');
  } catch {
    // A blocked store still hides the prompt for this view.
  }
}

export function shouldOfferRegistration(evidence: RegistrationEvidence): boolean {
  if (evidence.isAuthenticated || evidence.dismissed || evidence.inSet) return false;
  return evidence.independentGradedSets >= 3
    || evidence.learningDays >= 2
    || evidence.improvedOverBaseline;
}

export function invitationCopy(evidence: Pick<RegistrationEvidence, 'independentGradedSets' | 'learningDays' | 'improvedOverBaseline'>): string {
  if (evidence.learningDays >= 2) {
    return 'You practiced on two days. Sign in to back up your progress. Practice already saved stays on this device until you import it.';
  }
  if (evidence.independentGradedSets >= 3) {
    return 'You finished three practice sets. Sign in to back up your progress. Practice already saved stays on this device until you import it.';
  }
  return 'You improved on a comparable set. Sign in to back up your progress. Practice already saved stays on this device until you import it.';
}

export function collectRegistrationCounts(input: {
  activities: Array<{ id?: string; kind: string; outcome?: string }>;
  sessions?: Array<{ id?: string; isCorrection?: boolean }>;
  learningDays: number;
  improvedOverBaseline: boolean;
}): Pick<RegistrationEvidence, 'independentGradedSets' | 'learningDays' | 'improvedOverBaseline'> {
  const recorded = new Set(
    input.activities.filter(activity => activity.kind === 'drill' && activity.outcome !== 'discarded').map(activity => activity.id)
  );
  const extraSessions = (input.sessions ?? []).filter(session => !session.isCorrection && !recorded.has(session.id)).length;
  const independentGradedSets = recorded.size + extraSessions;
  return {
    independentGradedSets,
    learningDays: input.learningDays,
    improvedOverBaseline: input.improvedOverBaseline
  };
}
