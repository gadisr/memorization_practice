/**
 * Full plan in its own view, compact recommendations, skill evidence in History.
 * A missing network still shows the snapshotted plan from this device.
 */

import { dailyPreviewActionLabel, PLAN_HREF, drillView, planActionLabel, recommendedPracticeStart, showCatalogRecommendation } from '../services/drill-catalog.js';
import {
  collapsedSkillChecks,
  returningMilestone,
  selectReturnPath
} from '../services/return-path.js';
import { learningDatesFromEvidence } from '../services/weekly-practice.js';
import { recordHomeExposure } from '../services/journey.js';
import {
  FIVE_STICKER_HREF,
  LEARN_METHOD_HREF,
  readHomePreview,
  resolveHomeVariant,
  type HomeVariant
} from '../services/home-variant.js';
import { getAuthState } from '../services/auth-service.js';
import { hasCourseProgress } from '../services/learning-path.js';
import { isCoachingEnabled, setCoachingEnabled } from '../services/coaching-switch.js';
import { loadCoachInput, readLocalCoachInput } from '../services/coach-history.js';
import {
  applyActivityToPlan,
  getOrCreateDailyPlan,
  hasCoachHistory,
  prioritizeLoggedFailure,
  isPlanComplete,
  previewTomorrow,
  resultsCoachCopy,
  resumeStep,
  skipPlanStep,
  twoMinutePlan,
  type DailyPlan,
  type DailyPlanInput
} from '../services/daily-plan.js';
import { evaluateSkillChecks, historySkillStatus } from '../services/skill-checks.js';
import { recordPlanMeasurement } from '../services/measurement.js';
import { currentOwner } from '../services/practice-activity-sync.js';
import { readDailyPlan, writeDailyPlan } from '../storage/daily-plan-local.js';
import { browserStore } from '../storage/practice-activity-local.js';
import { syncDailyPlans } from '../services/daily-plan-sync.js';
import type { DrillType } from '../types.js';
import { readActiveAccountId, readActiveCourseProgress } from '../storage/course-progress-local.js';
import { localDateString, observeTimeZone } from '../utils/local-date.js';

type Placement = 'home' | 'drill' | 'stats';

function fullPlanOpen(): boolean {
  return window.location.pathname.replace(/\/+$/, '') === '/drill' && drillView(window.location.search) === 'plan';
}

function rootId(placement: Placement): string {
  if (placement === 'drill' && fullPlanOpen()) return 'daily-plan-full';
  if (placement === 'home') return 'daily-plan';
  if (placement === 'drill') return 'daily-plan-drill';
  return 'daily-plan-stats';
}

function ensureRoot(placement: Placement): HTMLElement | null {
  const id = rootId(placement);
  const existing = document.getElementById(id);
  if (existing) return existing;
  const host = placement === 'home'
    ? document.querySelector('#home-dashboard-screen .mx-auto')
    : placement === 'drill'
      ? document.getElementById('drill-browser')
      : document.getElementById('stats-screen');
  if (!host) return null;
  const section = document.createElement('section');
  section.id = id;
  section.className = 'daily-plan mb-6 rounded-xl border border-white/10 bg-[#161d2b] p-6 text-left';
  if (placement === 'drill') {
    section.className = 'daily-plan mb-6 rounded-xl border border-primary/30 bg-[#1b293e] p-5 text-left';
    host.insertBefore(section, document.getElementById('drill-catalog'));
  } else if (placement === 'home') {
    const card = document.getElementById('home-practice') ?? document.getElementById('home-card');
    (card ?? host).append(section);
  } else {
    host.prepend(section);
  }
  return section;
}

function bindCoachingSwitch(): HTMLElement | null {
  const switcher = document.getElementById('coaching-switch');
  if (!switcher) return null;
  switcher.textContent = isCoachingEnabled() ? 'Turn off today’s plan' : 'Turn on today’s plan';
  switcher.onclick = () => {
    setCoachingEnabled(!isCoachingEnabled());
    bindCoachingSwitch();
    void mountDailyPlan('home');
    void mountDailyPlan('drill');
    void mountDailyPlan('stats');
  };
  return switcher;
}

function renderChecks(container: HTMLElement, checks: ReturnType<typeof evaluateSkillChecks>): void {
  const list = document.createElement('div');
  list.dataset.skillChecks = 'true';
  for (const check of collapsedSkillChecks(checks)) {
    const row = document.createElement('details');
    row.dataset.skill = check.id;
    row.dataset.status = check.status;
    const summary = document.createElement('summary');
    const name = document.createElement('strong');
    name.textContent = check.id === 'letters' ? 'Letter recognition' : check.label;
    const status = document.createElement('span');
    status.className = 'skill-status';
    status.textContent = historySkillStatus(check);
    const progress = document.createElement('span');
    progress.className = 'skill-progress';
    progress.textContent = check.started ? check.progress : '—';
    summary.append(name, status, progress);
    const detail = document.createElement('div');
    const evidence = document.createElement('p');
    evidence.textContent = check.evidence;
    const goal = document.createElement('p');
    goal.textContent = check.id === 'letters'
      ? 'Aim for 95% accuracy on the last 48 answers for each kind, covering at least 20 distinct stickers per kind.'
      : check.missing.replace(/^Missing (coverage|evidence): (need )?/, '');
    if (goal.textContent && check.id !== 'letters') {
      goal.textContent = 'Goal: ' + goal.textContent;
    }
    const link = document.createElement('a');
    link.href = check.href;
    link.textContent = check.id === 'letters' ? 'Practice edge letters' : check.nextStep;
    detail.append(evidence);
    if (goal.textContent) detail.append(goal);
    detail.append(link);
    if (check.id === 'letters') {
      const corners = document.createElement('a');
      corners.href = '/drill?drill=CORNER_NOTATION_DRILL';
      corners.textContent = 'Practice corner letters';
      detail.append(corners);
    }
    row.append(summary, detail);
    list.append(row);
  }
  container.append(list);
}

function button(id: string | null, label: string): HTMLButtonElement {
  const control = document.createElement('button');
  control.type = 'button';
  if (id) control.id = id;
  control.className = 'mt-3 mr-3 inline-flex h-12 items-center justify-center rounded-lg bg-primary px-4 text-base font-bold text-white';
  control.textContent = label;
  return control;
}

function screenIdFor(placement: Placement): string {
  switch (placement) {
    case 'home':
      return 'home-dashboard-screen';
    case 'drill':
      return 'setup-screen';
    case 'stats':
      return 'stats-screen';
    default: {
      const exhaustive: never = placement;
      return exhaustive;
    }
  }
}

function visiblePlacement(): Placement | null {
  const placements: Placement[] = ['drill', 'stats', 'home'];
  return placements.find(placement => {
    const screen = document.getElementById(screenIdFor(placement));
    return Boolean(screen && !screen.classList.contains('hidden'));
  }) ?? null;
}

function activePlacement(): Placement | null {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/drill') return 'drill';
  if (path === '/stats') return 'stats';
  if (path === '/' || path.endsWith('/index.html')) return 'home';
  return visiblePlacement();
}

function placementOwnsActionIds(placement: Placement): boolean {
  const active = activePlacement();
  return active === null || active === placement;
}

async function persist(plan: DailyPlan): Promise<void> {
  writeDailyPlan(plan.owner, plan);
  void syncDailyPlans();
}

function claimActionIds(): void {
  const active = activePlacement();
  const keep = active ? rootId(active) : null;
  for (const id of ['daily-plan', 'daily-plan-drill', 'daily-plan-full', 'daily-plan-stats']) {
    if (id === keep) continue;
    const other = document.getElementById(id);
    other?.querySelectorAll('[id^="daily-plan-"]').forEach(node => {
      node.removeAttribute('id');
    });
    other?.querySelectorAll('[data-skill-checks]').forEach(node => node.remove());
    other?.querySelector('#choose-another-drill')?.removeAttribute('id');
  }
}

function drawCatalogRecommendation(root: HTMLElement, plan: DailyPlan): void {
  claimActionIds();
  root.replaceChildren();
  root.dataset.planId = plan.planId;
  root.hidden = false;
  root.classList.remove('hidden');
  const next = resumeStep(plan);
  const eyebrow = document.createElement('p');
  eyebrow.className = 'mb-2 text-sm font-medium text-blue-300';
  eyebrow.textContent = next ? 'Recommended for you' : 'Today’s practice';
  const heading = document.createElement('h2');
  heading.className = 'text-xl font-bold text-white';
  const description = document.createElement('p');
  description.className = 'mt-2 text-sm leading-relaxed text-gray-300';
  const planLink = document.createElement('a');
  planLink.href = PLAN_HREF;
  planLink.className = 'mt-3 inline-flex min-h-11 items-center text-sm text-blue-300 hover:underline';
  planLink.textContent = 'View full daily plan';
  if (!next) {
    heading.textContent = isPlanComplete(plan) ? 'Today’s plan is complete' : 'Choose your next practice';
    description.textContent = isPlanComplete(plan) ? 'Keep practicing if you like.' : 'You can browse all drills below.';
    root.append(eyebrow, heading, description, planLink);
    return;
  }
  heading.textContent = next.href === '/intro.html' ? 'Solving the cube piece by piece' : next.label;
  description.textContent = next.reason ? `${next.reason} · ${next.minutes} min` : `About ${next.minutes} min`;
  const start = button('daily-plan-start', planActionLabel(next));
  start.className = 'mt-4 flex min-h-12 w-full items-center justify-center rounded-lg bg-primary px-4 text-base font-bold text-white hover:bg-blue-600';
  start.addEventListener('click', () => {
    recordPlanMeasurement('started', plan.planId, currentOwner());
    if (next.href) window.location.href = next.href;
  });
  root.append(eyebrow, heading, description, start, planLink);
}

function placeCourseAction(returning: boolean): void {
  const button = document.getElementById('home-start-cta');
  const host = document.getElementById(returning ? 'course-map' : 'home-actions');
  if (button && host && button.parentElement !== host) host.prepend(button);
}

function storageUnavailable(): boolean {
  try {
    localStorage.getItem('bld_storage_probe');
    return false;
  } catch {
    return true;
  }
}

function homeExperimentVisible(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path !== '/' && !path.endsWith('/index.html')) return false;
  if (getAuthState().isLoading) return false;
  if (readHomePreview(window.location.search)) return false;
  const home = document.getElementById('home-dashboard-screen');
  const card = document.getElementById('home-card');
  return Boolean(home && home.dataset.mode === 'new' && card && !card.hidden);
}

function paintFreshHomeVariant(variant: HomeVariant): void {
  const home = document.getElementById('home-dashboard-screen');
  const intro = document.querySelector('#home-introduction p');
  const cta = document.getElementById('home-start-cta') as HTMLAnchorElement | null;
  const label = document.getElementById('home-start-cta-label');
  const learn = document.getElementById('home-learn-method') as HTMLAnchorElement | null;
  if (home) home.dataset.variant = variant;
  if (variant === 'treatment') {
    if (intro) intro.textContent = 'Try five stickers in about 30 seconds. No account or smart cube required.';
    if (label) label.textContent = 'Try five stickers';
    if (cta) cta.href = FIVE_STICKER_HREF;
    if (learn) {
      learn.href = LEARN_METHOD_HREF;
      learn.hidden = false;
    }
    return;
  }
  if (intro) intro.textContent = 'Start the free course with Lesson 1 and learn how a blind solve works. No account needed.';
  if (label) label.textContent = 'Start the course';
  if (cta) cta.href = '/intro.html';
  if (learn) learn.hidden = true;
}

export function resetHomePractice(): void {
  document.documentElement.classList.add('home-boot');
  placeCourseAction(false);
  document.getElementById('home-dashboard-screen')?.removeAttribute('data-mode');
  document.getElementById('home-dashboard-screen')?.removeAttribute('data-variant');
  const heading = document.getElementById('home-heading');
  if (heading) heading.textContent = 'Learn to solve a Rubik’s Cube blindfolded';
  document.getElementById('home-drill-title')?.replaceChildren();
  document.getElementById('home-daily-action')?.setAttribute('href', '/drill?activity=daily-drill');
  document.getElementById('home-milestone')?.remove();
  paintFreshHomeVariant('control');
}

function paintHomeMilestone(returning: boolean, input: DailyPlanInput | null): void {
  const existing = document.getElementById('home-milestone');
  if (!returning || !input) {
    existing?.remove();
    return;
  }
  const firstSolve = input.activities.some(activity => activity.kind === 'solve' && !activity.withdrawn);
  const copy = returningMilestone({
    completedLessons: input.progress.completedLessons,
    firstSolve,
    learningDays: learningDatesFromEvidence({
      activities: input.activities,
      attempts: input.attempts,
      skillEvidence: input.skillEvidence.map(row => ({
        kind: row.kind,
        confirmed: row.confirmed,
        localDate: 'localDate' in row && typeof row.localDate === 'string' ? row.localDate : input.localDate
      })),
      sessions: [...input.sessions, ...input.notationSessions]
    }).length
  });
  if (!copy) {
    existing?.remove();
    return;
  }
  const host = document.getElementById('home-practice') ?? document.getElementById('home-card');
  const node = existing ?? document.createElement('p');
  node.id = 'home-milestone';
  node.className = 'mt-2 text-sm text-white/80';
  node.textContent = copy;
  if (!existing && host) host.append(node);
}

function renderHomePractice(returning: boolean, plan: DailyPlan | null, input: DailyPlanInput | null = null): void {
  const home = document.getElementById('home-dashboard-screen');
  const course = document.querySelector<HTMLDetailsElement>('#home-course');
  const title = document.getElementById('home-drill-title');
  const action = document.querySelector<HTMLAnchorElement>('#home-daily-action');
  const heading = document.getElementById('home-heading');
  if (!home || !course || !title || !action || !heading) return;
  const mode = returning ? 'returning' : 'new';
  if (home.dataset.mode !== mode) course.open = false;
  placeCourseAction(returning);
  home.dataset.mode = mode;
  if (returning) {
    home.removeAttribute('data-variant');
    const learn = document.getElementById('home-learn-method');
    if (learn) learn.hidden = true;
  } else {
    const variant = resolveHomeVariant({
      returning: false,
      search: window.location.search,
      owner: currentOwner(),
      storageBlocked: storageUnavailable()
    }) ?? 'control';
    paintFreshHomeVariant(variant);
    if (homeExperimentVisible()) recordHomeExposure(variant, undefined, currentOwner());
  }
  heading.textContent = returning ? 'Today’s practice' : 'Learn to solve a Rubik’s Cube blindfolded';
  const coachInput = input ?? readLocalCoachInput();
  const choice = selectReturnPath({
    coachingEnabled: isCoachingEnabled(),
    input: coachInput,
    plan
  });
  title.textContent = choice.label + ' · ' + choice.minutes + ' min';
  action.href = choice.href;
  action.textContent = choice.actionLabel || 'Start daily drill';
  paintHomeMilestone(returning, returning ? coachInput : null);
}

function drawPlan(root: HTMLElement, plan: DailyPlan, tomorrow: string, placement: Placement): void {
  if (placement === 'home') {
    claimActionIds();
    const next = resumeStep(plan);
    const link = document.createElement('a');
    link.href = PLAN_HREF;
    link.className = 'flex min-h-11 items-center text-sm text-blue-300 hover:underline';
    link.textContent = isPlanComplete(plan) ? 'Daily plan complete' : 'View daily plan';
    if (next) link.title = 'Next in your plan: ' + next.label;
    root.className = 'mt-2';
    root.dataset.planId = plan.planId;
    root.replaceChildren(link);
    return;
  }
  if (placement === 'drill' && !fullPlanOpen()) {
    drawCatalogRecommendation(root, plan);
    return;
  }
  const ownsIds = placementOwnsActionIds(placement);
  claimActionIds();
  root.replaceChildren();
  root.dataset.planId = plan.planId;
  root.hidden = false;
  root.classList.remove('hidden');
  const heading = document.createElement('h1');
  heading.className = 'mb-3 text-2xl font-bold text-white';
  heading.textContent = plan.budget === 'short'
    ? 'Today’s practice · about 2 minutes'
    : `Today’s practice · about ${plan.minutes} minutes`;
  const reason = document.createElement('p');
  reason.className = 'mt-2 text-white/80';
  reason.textContent = plan.reason;
  const list = document.createElement('ol');
  list.className = 'mt-3 list-decimal pl-5 text-white';
  (plan.steps ?? []).forEach(step => {
    const item = document.createElement('li');
    item.textContent = `${step.label} · ${step.minutes} min${step.status === 'pending' ? '' : ` · ${step.status}`}`;
    list.append(item);
  });
  const status = document.createElement('p');
  if (ownsIds) status.id = 'daily-plan-status';
  status.setAttribute('role', 'status');
  if (isPlanComplete(plan)) status.textContent = 'Plan complete.';
  else if (plan.skippedAll) status.textContent = 'Every step was skipped. A skipped plan is not complete.';
  else if (plan.steps.some(step => step.status === 'skipped')) status.textContent = 'Skipped. A skip earns no completion.';
  const tomorrowLine = document.createElement('p');
  tomorrowLine.className = 'mt-2 text-sm text-white/70';
  tomorrowLine.textContent = tomorrow;
  root.append(heading, reason, list, status, tomorrowLine);

  const secondaryClass = 'mt-3 mr-3 inline-flex h-12 items-center justify-center rounded-lg border border-white/20 px-4 text-base font-bold text-white';
  const pending = resumeStep(plan);
  if (pending) {
    const start = button(ownsIds ? 'daily-plan-start' : null, planActionLabel(pending));
    start.addEventListener('click', () => {
      const next = pending;
      recordPlanMeasurement('started', plan.planId, currentOwner());
      if (next?.href) window.location.href = next.href;
    });
    const skip = button(ownsIds ? 'daily-plan-skip' : null, 'Skip');
    skip.className = secondaryClass;
    skip.addEventListener('click', () => {
      const next = resumeStep(plan);
      if (!next) return;
      const updated = skipPlanStep(plan, next.id);
      void persist(updated).then(() => mountDailyPlan(placement));
    });
    root.append(start, skip);
  }
  const short = button(ownsIds ? 'daily-plan-short' : null, 'Two-minute option');
  short.className = secondaryClass;
  short.addEventListener('click', () => {
    void loadCoachInput().then(input => {
      const created = twoMinutePlan(input);
      writeDailyPlan(created.owner, created);
      void persist(created).then(() => mountDailyPlan(placement));
    });
  });
  if (plan.budget !== 'short') root.append(short);
}

let dailyRequest = 0;

function paintDailyDrillChoice(root: HTMLElement, plan: DailyPlan | null, input: DailyPlanInput | null = null): void {
  const choice = selectReturnPath({
    coachingEnabled: isCoachingEnabled(),
    input: input ?? readLocalCoachInput(),
    plan
  });
  const heading = document.createElement('h2');
  heading.className = 'mt-4 text-lg font-medium text-white';
  heading.textContent = choice.label + ' · ' + choice.minutes + ' min';
  const action = document.createElement('button');
  action.type = 'button';
  action.id = 'daily-drill-start';
  action.dataset.href = choice.href;
  action.className = 'mt-4 flex min-h-12 w-full items-center justify-center rounded-lg bg-primary px-4 text-base font-bold text-white hover:bg-blue-600';
  const start = recommendedPracticeStart(choice.href);
  action.textContent = start.kind === 'setup'
    ? 'Set up drill'
    : dailyPreviewActionLabel({ kind: choice.kind === 'review' ? 'review' : 'drill' });
  if (start.kind === 'setup') {
    const note = document.createElement('p');
    note.className = 'mt-3 text-sm text-gray-300';
    note.textContent = 'This practice needs a Bluetooth smart cube in Chrome or Edge. Connect it on the next screen.';
    root.replaceChildren(heading, note, action);
    return;
  }
  root.replaceChildren(heading, action);
}

export async function mountDailyDrill(): Promise<void> {
  const request = ++dailyRequest;
  const root = document.getElementById('daily-drill-choice');
  if (!root) return;
  const link = document.getElementById('daily-drill-plan');
  if (link) {
    const hidePlan = !isCoachingEnabled();
    link.hidden = hidePlan;
    link.classList.toggle('hidden', hidePlan);
  }
  let plan: DailyPlan | null = isCoachingEnabled() ? storedPlanForToday() : null;
  let input: DailyPlanInput | null = null;
  try { input = readLocalCoachInput(); } catch { input = null; }
  paintDailyDrillChoice(root, plan, input);
  if (isCoachingEnabled()) {
    try {
      input = await loadCoachInput();
      if (request !== dailyRequest || input.owner !== (currentOwner() ?? readActiveAccountId())) return;
      if (isCoachingEnabled()) {
        const short = readDailyPlan(input.owner, input.localDate, browserStore, 'short');
        plan = short ? prioritizeLoggedFailure(short, input.attempts) : getOrCreateDailyPlan(input);
      }
    } catch {
      plan = storedPlanForToday();
    }
  }
  if (request !== dailyRequest || drillView(window.location.search) !== 'daily') return;
  paintDailyDrillChoice(root, plan, input);
}

export async function mountDailyPlan(placement: Placement): Promise<void> {
  // A selected drill, review or physical attempt owns its screen.
  if (placement === 'drill' && fullPlanOpen()) {
    const disabled = document.getElementById('plan-disabled');
    if (disabled) disabled.hidden = isCoachingEnabled();
    const full = document.getElementById('daily-plan-full');
    if (full) full.hidden = !isCoachingEnabled();
    if (!isCoachingEnabled()) return;
  } else if (placement === 'drill' && !showCatalogRecommendation(window.location.pathname, window.location.search)) return;
  // History explains skill evidence.
  if (placement === 'stats') {
    const old = document.getElementById(rootId(placement));
    if (!isCoachingEnabled()) {
      old?.replaceChildren();
      return;
    }
    const input = await loadCoachInput();
    if (window.location.pathname.replace(/\/+$/, '') !== '/stats' || input.owner !== currentOwner() || !isCoachingEnabled()) return;
    const root = ensureRoot(placement);
    if (!root) return;
    claimActionIds();
    root.replaceChildren();
    const checks = collapsedSkillChecks(evaluateSkillChecks(input));
    if (!checks.length) return;
    const heading = document.createElement('h2');
    heading.className = 'mb-3 text-xl font-bold text-white';
    heading.textContent = 'Skills';
    root.append(heading);
    renderChecks(root, checks);
    return;
  }
  bindCoachingSwitch();

  const stored = storedPlanForToday();
  if (placement !== 'home' && isCoachingEnabled() && stored) {
    const previewRoot = ensureRoot(placement);
    if (previewRoot) {
      try {
        paintPlanFromInput(placement, readLocalCoachInput());
      } catch {
        drawPlan(previewRoot, stored, previewTomorrow(readLocalCoachInput()), placement);
      }
    }
  } else if (placement === 'drill' && fullPlanOpen() && isCoachingEnabled()) {
    try {
      paintPlanFromInput(placement, readLocalCoachInput());
    } catch {
      /* the async history load still fills the full plan */
    }
  } else if (placement === 'drill' && isCoachingEnabled()) {
    try {
      paintPlanFromInput(placement, readLocalCoachInput());
    } catch {
      /* the async history load still fills the catalog recommendation */
    }
  }

  let input: Awaited<ReturnType<typeof loadCoachInput>>;
  try {
    input = await loadCoachInput();
  } catch {
    if (placement === 'home') renderHomePractice(false, null, null);
    else if (placement === 'drill' && fullPlanOpen() && isCoachingEnabled()) {
      try { paintPlanFromInput(placement, readLocalCoachInput()); } catch { /* keep any earlier paint */ }
    }
    return;
  }
  if (placement === 'drill' && !fullPlanOpen() && !showCatalogRecommendation(window.location.pathname, window.location.search)) return;
  if (placement === 'drill' && input.owner !== activePlanOwner()) input = readLocalCoachInput();
  if (placement === 'home' && input.owner !== activePlanOwner()) return;
  const returning = placement === 'home' && (hasCourseProgress(input.progress) || hasCoachHistory({
    ...input, activities: input.activities.filter(activity => activity.kind !== 'drill' || activity.outcome !== 'discarded')
  }));
  const showPlan = isCoachingEnabled() && (placement !== 'home' || returning);
  const existing = document.getElementById(rootId(placement));
  if (!showPlan) {
    if (placement === 'home') renderHomePractice(returning, null, input);
    existing?.remove();
    if (!isCoachingEnabled()) {
      document.querySelectorAll('[data-skill-checks]').forEach(node => node.remove());
    }
    return;
  }

  const root = ensureRoot(placement);
  if (!root) return;

  const short = readDailyPlan(input.owner, input.localDate, browserStore, 'short');
  const plan = short
    ? prioritizeLoggedFailure(short, input.attempts)
    : getOrCreateDailyPlan(input);
  if (placement === 'home') renderHomePractice(returning, plan, input);
  recordPlanMeasurement('shown', plan.planId, currentOwner());
  if (isPlanComplete(plan)) recordPlanMeasurement('finished', plan.planId, currentOwner());
  drawPlan(root, plan, previewTomorrow(input), placement);
  void persist(plan);
}

function readActivePlan(owner: string | null, localDate: string): DailyPlan | null {
  return readDailyPlan(owner, localDate, browserStore, 'short')
    ?? readDailyPlan(owner, localDate);
}

function storedPlanForToday(): DailyPlan | null {
  const owner = currentOwner() ?? readActiveAccountId();
  const localDate = localDateString(new Date(), observeTimeZone().timeZone);
  return readActivePlan(owner, localDate);
}

function activePlanOwner(): string | null {
  return currentOwner() ?? readActiveAccountId();
}

function paintPlanFromInput(placement: Placement, input: ReturnType<typeof readLocalCoachInput>): void {
  const root = ensureRoot(placement);
  if (!root) return;
  const short = readDailyPlan(input.owner, input.localDate, browserStore, 'short');
  const plan = short
    ? prioritizeLoggedFailure(short, input.attempts)
    : getOrCreateDailyPlan(input);
  drawPlan(root, plan, previewTomorrow(input), placement);
}

export async function notePlanActivity(activity: { id: string; drillType?: DrillType; kind?: string }): Promise<void> {
  const input = await loadCoachInput();
  const refreshed = getOrCreateDailyPlan(input);
  const existing = readActivePlan(input.owner, input.localDate) ?? refreshed;
  const updated = applyActivityToPlan(existing, input, activity);
  if (updated === existing) return;
  writeDailyPlan(updated.owner, updated);
  if (isPlanComplete(updated)) recordPlanMeasurement('finished', updated.planId, currentOwner());
  void syncDailyPlans();
}

export function renderResultsCoach(containerId: string, options: {
  hasBaseline: boolean;
  improvedLetters?: string[];
  nextDueDate?: string | null;
  pendingSync?: boolean;
}): void {
  let box = document.getElementById(containerId);
  if (!box) {
    box = document.createElement('div');
    box.id = containerId;
    box.className = 'card';
    box.setAttribute('role', 'status');
    const host = containerId.includes('rating')
      ? document.getElementById('rating-screen')
      : document.getElementById('notation-results-screen');
    host?.append(box);
  }
  const copy = resultsCoachCopy(options);
  box.replaceChildren();
  const lines = [copy.gain, copy.next].filter(Boolean);
  if (!lines.length) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  for (const line of lines) {
    const row = document.createElement('p');
    row.textContent = line;
    box.append(row);
  }
}
