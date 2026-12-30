/**
 * Weekly learning markers and a private optional challenge for home and stats.
 */

import { currentOwner } from '../services/practice-activity-sync.js';
import {
  acceptChallenge,
  cancelChallenge,
  challengeFromUrl,
  editChallengeEnd,
  lapseIfNeeded,
  pauseChallenge,
  resumeChallenge,
  visibleChallenge
} from '../services/personal-challenge.js';
import { GUEST_LOCAL_PROGRESS_COPY } from '../services/return-path.js';
import {
  FIRST_LEARNING_DAY_COPY,
  GUEST_WEEKLY_DISCLOSURE,
  applyWeeklyTarget,
  consecutiveWeeks,
  ensureWeekSnapshot,
  learningDatesFromEvidence,
  summarizeWeek,
  weekLabel,
  weeklyCardVisibility,
  type WeeklyCardVisibility
} from '../services/weekly-practice.js';
import { getAuthState } from '../services/auth-service.js';
import { loadCoachInput } from '../services/coach-history.js';
import { getAllNotationSessions, getAllPracticeActivities, getAllSessions } from '../storage/storage-adapter.js';
import { readAttempts, readSkillEvidence } from '../storage/attempt-journal-local.js';
import { browserStore } from '../storage/practice-activity-local.js';
import { readHabits } from '../storage/weekly-practice-local.js';
import { localDateString, observeTimeZone } from '../utils/local-date.js';
import { syncHabits } from '../services/weekly-practice-sync.js';

type Placement = 'home' | 'stats';

function weeklyId(placement: Placement): string {
  return placement === 'home' ? 'weekly-practice' : 'weekly-practice-stats';
}

function challengeId(placement: Placement): string {
  return placement === 'home' ? 'personal-challenge' : 'personal-challenge-stats';
}

function ensureSection(id: string, placement: Placement): HTMLElement | null {
  const existing = document.getElementById(id);
  if (existing) return existing;
  const host = placement === 'home'
    ? document.querySelector('#home-dashboard-screen .mx-auto')
    : document.getElementById('stats-screen');
  if (!host) return null;
  const section = document.createElement('section');
  section.id = id;
  section.className = 'mb-6 rounded-xl border border-white/10 bg-[#161d2b] p-6 text-left';
  host.insertBefore(section, host.firstChild);
  return section;
}

function safeRead<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

async function loadEvidence() {
  const owner = currentOwner();
  const [activities, sessions, notationSessions] = await Promise.all([
    getAllPracticeActivities().catch(() => []),
    getAllSessions().catch(() => []),
    getAllNotationSessions().catch(() => [])
  ]);
  const input = await loadCoachInput().catch(() => null);
  return {
    owner,
    registered: getAuthState().isAuthenticated,
    activities: activities.length ? activities : input?.activities ?? [],
    attempts: safeRead(() => readAttempts(owner, browserStore, { includeAll: true }), []),
    skillEvidence: safeRead(() => readSkillEvidence(owner, browserStore), []),
    sessions: [...sessions, ...notationSessions],
    timeZone: observeTimeZone().timeZone
  };
}

export function resetWeeklyPracticeMarkup(): void {
  (['home', 'stats'] as Placement[]).forEach(placement => {
    const weekly = document.getElementById(weeklyId(placement));
    if (weekly) {
      weekly.classList.add('hidden');
      weekly.innerHTML = '';
      weekly.removeAttribute('data-target');
      weekly.removeAttribute('data-week-start');
      weekly.setAttribute('data-weekly-visibility', 'hidden');
    }
    const challenge = document.getElementById(challengeId(placement));
    if (challenge) {
      challenge.classList.add('hidden');
      challenge.innerHTML = '';
      challenge.removeAttribute('data-status');
    }
  });
}

function hideWeeklyCard(weekly: HTMLElement): void {
  weekly.classList.add('hidden');
  weekly.innerHTML = '';
  weekly.removeAttribute('data-target');
  weekly.removeAttribute('data-week-start');
  weekly.setAttribute('data-weekly-visibility', 'hidden');
}

function renderFirstLearningDay(weekly: HTMLElement, registered: boolean): void {
  weekly.classList.remove('hidden');
  weekly.removeAttribute('data-target');
  weekly.removeAttribute('data-week-start');
  weekly.setAttribute('data-weekly-visibility', 'first-day');
  const local = registered ? '' : `<p class="mt-2 text-sm text-white/80">${GUEST_LOCAL_PROGRESS_COPY}</p>`;
  weekly.innerHTML = `
    <h2 class="text-xl font-bold text-white">${FIRST_LEARNING_DAY_COPY}</h2>
    <p class="mt-2 text-white">You completed a learning day. Practice on another date to see the weekly calendar.</p>
    ${local}
  `;
}

function controlId(root: HTMLElement, id: string): string {
  return root.id.includes('stats') ? `${id}-stats` : id;
}

function renderChallenge(root: HTMLElement, today: string, activated: boolean, owner: string | null): void {
  lapseIfNeeded(owner, today);
  const stored = readHabits(owner).challenge;
  const fromUrl = challengeFromUrl(window.location.search, stored);
  const challenge = visibleChallenge(stored, today, activated, fromUrl.preselectOffer);
  root.setAttribute('data-status', challenge.status);
  root.innerHTML = `
    <h2 class="text-xl font-bold text-white">Personal challenge</h2>
    <p class="mt-2 text-sm text-white/70">Optional and private. This deadline stays on your account or this device.</p>
  `;
  if (challenge.status === 'none') {
    root.classList.add('hidden');
    return;
  }
  root.classList.remove('hidden');

  if (challenge.status === 'offered' || challenge.status === 'lapsed' || challenge.status === 'cancelled') {
    const note = document.createElement('p');
    note.className = 'mt-3 text-white';
    note.textContent = challenge.status === 'lapsed'
      ? 'The deadline passed. Your practice is still here. Choose a new date if you want another challenge.'
      : 'Try a private 30-day challenge if you want a deadline. You can change or leave it later.';
    const accept = document.createElement('button');
    accept.type = 'button';
    accept.id = controlId(root, 'challenge-accept');
    accept.className = 'btn btn-primary mt-3';
    accept.textContent = challenge.status === 'lapsed' ? 'Choose a new date' : 'Start a 30-day challenge';
    accept.addEventListener('click', () => {
      acceptChallenge(owner, today);
      void syncHabits();
      void mountWeeklyPractice('home');
      void mountWeeklyPractice('stats');
    });
    root.append(note, accept);
    return;
  }

  const status = document.createElement('p');
  status.className = 'mt-3 text-white';
  status.id = controlId(root, 'challenge-status');
  status.textContent = challenge.status === 'paused'
    ? `Paused. Deadline ${challenge.endDate}.`
    : `Active through ${challenge.endDate}.`;
  const date = document.createElement('input');
  date.type = 'date';
  date.id = controlId(root, 'challenge-end-date');
  date.value = challenge.endDate ?? '';
  date.className = 'mt-3 rounded-lg bg-[#0f1420] px-3 py-2 text-white';
  const save = document.createElement('button');
  save.type = 'button';
  save.id = controlId(root, 'challenge-save-date');
  save.className = 'btn btn-secondary mt-3 ml-2';
  save.textContent = 'Save date';
  save.addEventListener('click', () => {
    if (date.value) editChallengeEnd(owner, date.value);
    void syncHabits();
    void mountWeeklyPractice(root.id.includes('stats') ? 'stats' : 'home');
  });
  const pause = document.createElement('button');
  pause.type = 'button';
  pause.id = controlId(root, challenge.status === 'paused' ? 'challenge-resume' : 'challenge-pause');
  pause.className = 'btn btn-secondary mt-3 ml-2';
  pause.textContent = challenge.status === 'paused' ? 'Resume' : 'Pause';
  pause.addEventListener('click', () => {
    if (challenge.status === 'paused') resumeChallenge(owner, today);
    else pauseChallenge(owner, today);
    void syncHabits();
    void mountWeeklyPractice(root.id.includes('stats') ? 'stats' : 'home');
  });
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.id = controlId(root, 'challenge-cancel');
  cancel.className = 'btn btn-text mt-3 ml-2';
  cancel.textContent = 'Leave challenge';
  cancel.addEventListener('click', () => {
    cancelChallenge(owner);
    void syncHabits();
    void mountWeeklyPractice(root.id.includes('stats') ? 'stats' : 'home');
  });
  root.append(status, date, save, pause, cancel);
}

export async function mountWeeklyPractice(placement: Placement): Promise<void> {
  const weekly = ensureSection(weeklyId(placement), placement) ?? document.getElementById(weeklyId(placement));
  const challengeRoot = placement === 'stats'
    ? (ensureSection(challengeId(placement), placement) ?? document.getElementById(challengeId(placement)))
    : null;
  if (!weekly) return;

  const zone = observeTimeZone();
  const today = localDateString(new Date(), zone.timeZone);
  const evidence = await loadEvidence();
  const owner = evidence.owner;
  const habits = ensureWeekSnapshot(owner, today);
  const learningDates = learningDatesFromEvidence(evidence);
  const visibility: WeeklyCardVisibility = weeklyCardVisibility({
    registered: evidence.registered,
    distinctLearningDates: learningDates.length
  });

  switch (visibility) {
    case 'hidden':
      hideWeeklyCard(weekly);
      break;
    case 'first-day':
      renderFirstLearningDay(weekly, evidence.registered);
      break;
    case 'calendar': {
      const week = summarizeWeek({
        today,
        learningDates,
        target: habits.currentTarget,
        firstLearningDate: learningDates[0] ?? null,
        snapshots: habits.snapshots,
        pendingTarget: habits.pendingTarget,
        pendingFromWeek: habits.pendingFromWeek
      });
      const run = consecutiveWeeks({
        today,
        learningDates,
        snapshots: habits.snapshots,
        defaultTarget: habits.currentTarget,
        firstLearningDate: learningDates[0] ?? null,
        pendingTarget: habits.pendingTarget,
        pendingFromWeek: habits.pendingFromWeek
      });

      weekly.classList.remove('hidden');
      weekly.setAttribute('data-weekly-visibility', 'calendar');
      weekly.setAttribute('data-target', String(week.target));
      weekly.setAttribute('data-week-start', week.weekStart);
      const markers = week.markers.map((marker, index) => `
        <span role="listitem" data-week-day="${marker.date}" data-learned="${marker.learned}"
          aria-label="${marker.date}, ${marker.learned ? 'learned' : 'open'}"
          class="inline-flex flex-col items-center rounded-lg border border-white/10 text-white">
          <span>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index]}</span>
          <span aria-hidden="true">${marker.learned ? '✓' : '–'}</span>
        </span>
      `).join('');
      const disclosure = evidence.registered
        ? ''
        : `<p class="mt-3 text-sm text-white/80">${GUEST_WEEKLY_DISCLOSURE}</p>`;
      weekly.innerHTML = `
        <h2 class="text-xl font-bold text-white">This week</h2>
        <p id="${placement === 'stats' ? 'weekly-practice-summary-stats' : 'weekly-practice-summary'}" class="mt-2 text-white">${weekLabel(week)}</p>
        <p class="${placement === 'home' ? 'sr-only' : 'mt-1 text-sm text-white/70'}">${week.totalDays} learning ${week.totalDays === 1 ? 'day' : 'days'} in total · ${run} consecutive ${run === 1 ? 'week' : 'weeks'} meeting the goal</p>
        <div class="mt-4 flex flex-wrap gap-2" role="list">${markers}</div>
        <label class="mt-4 block text-sm text-white/80" for="${placement === 'stats' ? 'weekly-target-stats' : 'weekly-target'}">${placement === 'home' ? 'Next week’s goal' : 'Weekly goal, applied next week'}</label>
        <select id="${placement === 'stats' ? 'weekly-target-stats' : 'weekly-target'}" class="mt-2 rounded-lg bg-[#0f1420] px-3 py-2 text-white">
          ${[1, 2, 3, 4, 5, 6, 7].map(value => `<option value="${value}" ${value === (habits.pendingTarget ?? week.target) ? 'selected' : ''}>${value} ${value === 1 ? 'day' : 'days'}</option>`).join('')}
        </select>
        ${disclosure}
      `;
      weekly.querySelector('select')?.addEventListener('change', event => {
        const value = Number((event.target as HTMLSelectElement).value);
        applyWeeklyTarget(owner, value, today);
        void syncHabits();
        void mountWeeklyPractice(placement);
      });
      break;
    }
    default: {
      const neverVisibility: never = visibility;
      throw new Error(String(neverVisibility));
    }
  }

  if (placement === 'home') {
    const link = document.querySelector<HTMLAnchorElement>('#home-challenge-link');
    if (link) {
      const offer = new URLSearchParams(window.location.search).get('challenge') === 'offer';
      link.href = offer ? '/stats?challenge=offer' : '/stats';
    }
  }
  if (challengeRoot) {
    const activated = evidence.activities.some(activity => activity.kind === 'drill' && activity.outcome !== 'discarded');
    renderChallenge(challengeRoot, today, activated, owner);
  }
}
