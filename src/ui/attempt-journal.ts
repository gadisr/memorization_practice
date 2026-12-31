/**
 * Ordinary-cube journal UI.
 * Home shows a compact link when earned. The dedicated activity owns new entries.
 * History shows attempts with edit/delete and no new-attempt form.
 * Guests do not load Firebase. Signed-in pages pass a sync that does.
 */

import {
  BLINDFOLD_SOLVE_HREF,
  consistencyView,
  displayAttemptComment,
  modeLabel,
  outcomeLabel,
  parseAttemptComment,
  parseAttemptSeconds,
  shouldOfferHomeSolveEntry,
  symptomLabel,
  type AttemptMode,
  type AttemptOutcome,
  type AttemptSymptom,
  type RecoveryStatus
} from '../services/attempt-journal.js';
import { recordAttemptMeasurement } from '../services/measurement.js';
import { readActiveAccountId, readActiveCourseProgress } from '../storage/course-progress-local.js';
import { findFirstSolve } from '../storage/practice-activity-local.js';
import { readDailyPlan } from '../storage/daily-plan-local.js';
import { localDateString, observeTimeZone } from '../utils/local-date.js';
import {
  deleteAttempt,
  editAttempt,
  isConsistencyOptedIn,
  readAttempts,
  recordAttempt,
  setConsistencyOptIn,
  setRecoveryStatus,
  type SolveAttempt
} from '../storage/attempt-journal-local.js';

const MODES: AttemptMode[] = ['guided', 'independent', 'eyes-open'];
const OUTCOMES: AttemptOutcome[] = ['solved', 'almost-solved', 'unsuccessful', 'stopped-memo', 'stopped-execution'];
const SYMPTOMS: AttemptSymptom[] = [
  'lost-memo', 'lost-trace', 'flipped-or-twisted', 'parity-swap', 'cube-scrambled', 'unsure'
];

type JournalPlacement = 'home' | 'activity' | 'history' | 'lesson';

interface Draft {
  id?: string;
  mode: AttemptMode;
  outcome: AttemptOutcome | null;
  symptom: AttemptSymptom | null;
  memoSeconds: string;
  executionSeconds: string;
  comment: string;
}

function ownerId(): string | null {
  return readActiveAccountId();
}

function emptyDraft(): Draft {
  return { mode: 'independent', outcome: null, symptom: null, memoSeconds: '', executionSeconds: '', comment: '' };
}

function placementFor(root: HTMLElement): JournalPlacement {
  if (root.id === 'attempt-journal-stats') return 'history';
  if (root.id === 'attempt-journal-drill' || root.id === 'blindfold-solve-activity') return 'activity';
  if (root.id === 'attempt-journal-lesson') return 'lesson';
  return 'home';
}

function journalRoots(): HTMLElement[] {
  return ['attempt-journal', 'attempt-journal-drill', 'attempt-journal-stats', 'blindfold-solve-activity', 'attempt-journal-lesson']
    .map(id => document.getElementById(id))
    .filter((node): node is HTMLElement => Boolean(node));
}

function button(id: string, label: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.id = id;
  element.className = 'button mt-2 mr-2 inline-flex min-h-12 items-center justify-center rounded-lg bg-primary px-4 text-sm font-bold text-white';
  element.textContent = label;
  return element;
}

function logFormIsOpen(root: HTMLElement): boolean {
  const form = root.querySelector<HTMLElement>('#attempt-log-form');
  return Boolean(form && !form.hidden);
}

function refreshJournal(root: HTMLElement, sync: () => Promise<boolean>): void {
  if (logFormIsOpen(root)) return;
  renderJournal(root, sync);
}

function currentPlanRecommendsActivity(owner: string | null): boolean {
  const localDate = localDateString(new Date(), observeTimeZone().timeZone);
  const plan = readDailyPlan(owner, localDate) ?? readDailyPlan(owner, localDate, undefined, 'short');
  return Boolean(plan?.steps.some(step => step.kind === 'journal' || step.href === BLINDFOLD_SOLVE_HREF));
}

function activeRoots(): HTMLElement[] {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const activity = new URLSearchParams(window.location.search).get('activity') === 'blindfold-solve';
  const ids = path === '/stats'
    ? ['attempt-journal-stats']
    : path === '/drill' && activity
      ? ['blindfold-solve-activity', 'attempt-journal-drill']
      : path === '/' || path.endsWith('/index.html')
        ? ['attempt-journal']
        : path.includes('/guides/')
          ? ['attempt-journal-lesson']
          : [];
  return ids
    .map(id => document.getElementById(id))
    .filter((node): node is HTMLElement => Boolean(node));
}

function clearInactiveRoots(active: HTMLElement[]): void {
  journalRoots().forEach(root => {
    if (active.includes(root)) return;
    root.replaceChildren();
    root.hidden = true;
    delete root.dataset.mounted;
  });
}

export function mountAttemptJournal(sync: () => Promise<boolean> = async () => true): void {
  const roots = activeRoots();
  clearInactiveRoots(roots);
  roots.forEach(root => {
    if (root.dataset.mounted === '1' && logFormIsOpen(root)) return;
    root.dataset.mounted = '1';
    renderJournal(root, sync);
  });
  void sync().then(() => {
    activeRoots().forEach(root => refreshJournal(root, sync));
  }, () => undefined);
}

function renderJournal(root: HTMLElement, sync: () => Promise<boolean>): void {
  const placement = placementFor(root);
  switch (placement) {
    case 'home':
      renderHome(root);
      return;
    case 'lesson':
      renderLessonLink(root);
      return;
    case 'history':
    case 'activity':
      renderActivity(root, sync, placement);
      return;
    default: {
      const unexpected: never = placement;
      return unexpected;
    }
  }
}

function renderHome(root: HTMLElement): void {
  const owner = ownerId();
  const progress = readActiveCourseProgress();
  const history = readAttempts(owner, undefined, { includeAll: true });
  const offer = shouldOfferHomeSolveEntry({
    lastVisitedLesson: progress.lastVisitedLesson,
    completedLessons: progress.completedLessons,
    hasSolveHistory: history.length > 0,
    planRecommendsActivity: currentPlanRecommendsActivity(owner)
  });
  root.replaceChildren();
  root.hidden = !offer;
  if (!offer) return;
  root.hidden = false;
  const heading = document.createElement('h2');
  heading.id = 'attempt-journal-heading';
  heading.textContent = 'Blindfold Solve Practice';
  const summary = document.createElement('p');
  summary.id = 'home-solve-summary';
  const open = history.find(attempt =>
    attempt.recovery && attempt.recoveryStatus && attempt.recoveryStatus !== 'resolved');
  summary.textContent = open?.recovery
    ? `${open.recovery.hypothesis} ${open.recovery.nextAction}`
    : 'A normal cube is enough. Log the next attempt from Blindfold Solve Practice.';
  const link = document.createElement('a');
  link.href = BLINDFOLD_SOLVE_HREF;
  link.id = 'home-blindfold-solve-link';
  link.className = 'mt-3 inline-flex min-h-12 items-center justify-center rounded-lg bg-primary px-4 text-sm font-bold text-white';
  link.textContent = 'Open Blindfold Solve Practice';
  root.append(heading, summary, link);
}

function renderLessonLink(root: HTMLElement): void {
  root.hidden = false;
  root.replaceChildren();
  const link = document.createElement('a');
  link.href = BLINDFOLD_SOLVE_HREF;
  link.className = 'button';
  link.textContent = 'Blindfold Solve Practice';
  root.append(link);
}

function renderActivity(
  root: HTMLElement,
  sync: () => Promise<boolean>,
  placement: 'activity' | 'history'
): void {
  const owner = ownerId();
  const history = readAttempts(owner);
  const all = readAttempts(owner, undefined, { includeAll: true });
  const openRecovery = all.find(attempt =>
    attempt.recovery && attempt.recoveryStatus && attempt.recoveryStatus !== 'resolved');
  const optedIn = isConsistencyOptedIn(owner);
  const consistency = consistencyView(all, optedIn);
  const hasSolve = Boolean(findFirstSolve(owner));

  root.replaceChildren();
  root.hidden = placement === 'history' && history.length === 0;
  const heading = document.createElement('h2');
  heading.id = placement === 'activity' ? 'attempt-journal-heading' : 'attempt-history-heading';
  heading.textContent = placement === 'activity' ? 'Blindfold Solve Practice' : 'Physical solve attempts';
  const intro = document.createElement('p');
  intro.textContent = 'A normal cube is enough. Record a miss as easily as a success. Guided examples stay separate from independent blind attempts.';
  const status = document.createElement('p');
  status.id = 'attempt-journal-status';
  status.setAttribute('role', 'status');
  const form = document.createElement('div');
  form.id = 'attempt-log-form';
  form.hidden = true;
  const recovery = document.createElement('div');
  recovery.id = 'attempt-recovery';
  const historyBox = document.createElement('div');
  historyBox.id = 'attempt-history';
  const consistencyBox = document.createElement('div');
  consistencyBox.id = 'attempt-consistency';

  const draft = emptyDraft();
  root.append(heading);
  if (placement === 'activity') root.append(intro);
  if (placement === 'activity') {
    const logButton = button('log-attempt-btn', 'Log a solve attempt');
    logButton.addEventListener('click', () => {
      Object.assign(draft, emptyDraft());
      drawForm(form, draft, status, sync, root);
    });
    root.append(logButton);
  }
  root.append(status, form, recovery, historyBox, consistencyBox);
  drawHistory(historyBox, history, form, draft, status, sync, root);
  drawRecovery(recovery, openRecovery ?? null, status, sync, root);
  drawConsistency(consistencyBox, hasSolve, optedIn, consistency, root, sync);
}

function field(id: string, label: string, type: 'number' | 'text'): HTMLLabelElement {
  const wrap = document.createElement('label');
  wrap.className = 'mt-3 block text-sm text-white';
  wrap.textContent = label;
  const input = document.createElement(type === 'number' ? 'input' : 'textarea') as HTMLInputElement | HTMLTextAreaElement;
  input.id = id;
  if (type === 'number') {
    (input as HTMLInputElement).type = 'number';
    (input as HTMLInputElement).min = '0';
    (input as HTMLInputElement).max = '86400';
    (input as HTMLInputElement).step = 'any';
    (input as HTMLInputElement).inputMode = 'decimal';
  }
  input.className = 'mt-1 w-full rounded-lg bg-surface-dark border border-white/10 text-white min-h-12 px-3';
  wrap.append(input);
  return wrap;
}

function drawForm(
  form: HTMLElement,
  draft: Draft,
  status: HTMLElement,
  sync: () => Promise<boolean>,
  root: HTMLElement
): void {
  form.hidden = false;
  form.replaceChildren();
  const modeRow = document.createElement('div');
  MODES.forEach(mode => {
    const choice = button(`attempt-mode-${mode}`, modeLabel(mode));
    choice.addEventListener('click', () => { draft.mode = mode; });
    modeRow.append(choice);
  });
  const outcomeRow = document.createElement('div');
  OUTCOMES.forEach(outcome => {
    const choice = button(`attempt-outcome-${outcome}`, outcomeLabel(outcome));
    choice.addEventListener('click', () => { draft.outcome = outcome; });
    outcomeRow.append(choice);
  });
  const symptomRow = document.createElement('div');
  SYMPTOMS.forEach(symptom => {
    const choice = button(`attempt-symptom-${symptom}`, symptomLabel(symptom));
    choice.addEventListener('click', () => { draft.symptom = symptom; });
    symptomRow.append(choice);
  });
  const memo = field('attempt-memo-seconds', 'Memo seconds (optional)', 'number');
  const execution = field('attempt-execution-seconds', 'Execution seconds (optional)', 'number');
  const comment = field('attempt-comment', 'Private comment (optional)', 'text');
  (memo.querySelector('input') as HTMLInputElement).value = draft.memoSeconds;
  (execution.querySelector('input') as HTMLInputElement).value = draft.executionSeconds;
  (comment.querySelector('textarea') as HTMLTextAreaElement).value = draft.comment;
  const save = button('attempt-save-btn', 'Save attempt');
  let saveInFlight = false;
  save.addEventListener('click', () => {
    if (saveInFlight) return;
    if (!draft.outcome) {
      status.textContent = 'Choose how the attempt ended.';
      return;
    }
    draft.memoSeconds = (memo.querySelector('input') as HTMLInputElement).value;
    draft.executionSeconds = (execution.querySelector('input') as HTMLInputElement).value;
    draft.comment = (comment.querySelector('textarea') as HTMLTextAreaElement).value;
    const memoParsed = parseAttemptSeconds(draft.memoSeconds);
    const executionParsed = parseAttemptSeconds(draft.executionSeconds);
    const commentParsed = parseAttemptComment(draft.comment);
    if (!memoParsed.ok || !executionParsed.ok || !commentParsed.ok) {
      status.textContent = memoParsed.error || executionParsed.error || commentParsed.error || 'Check the optional fields.';
      return;
    }
    saveInFlight = true;
    const owner = ownerId();
    const previous = draft.id ? readAttempts(owner, undefined, { includeAll: true }).find(row => row.id === draft.id) : null;
    if (draft.id) {
      editAttempt(owner, draft.id, {
        mode: draft.mode,
        outcome: draft.outcome,
        symptom: draft.outcome === 'solved' ? null : draft.symptom,
        memoSeconds: memoParsed.value,
        executionSeconds: executionParsed.value,
        comment: commentParsed.value
      });
    } else {
      const recorded = recordAttempt(owner, {
        mode: draft.mode,
        outcome: draft.outcome,
        symptom: draft.outcome === 'solved' ? null : draft.symptom,
        memoSeconds: memoParsed.value,
        executionSeconds: executionParsed.value,
        comment: commentParsed.value
      });
      const independent = recorded.attempt.mode === 'independent';
      const priorIndependent = readAttempts(owner, undefined, { includeAll: true })
        .filter(attempt => attempt.mode === 'independent' && attempt.id !== recorded.attempt.id);
      recordAttemptMeasurement(recorded.attempt, owner, undefined, {
        firstAttempt: independent && priorIndependent.length === 0,
        recovery: independent && priorIndependent.some(attempt => attempt.outcome !== 'solved')
      });
    }
    if (previous?.outcome === 'solved' && draft.outcome !== 'solved') {
      recordAttemptMeasurement({
        id: draft.id!,
        mode: draft.mode,
        outcome: draft.outcome,
        occurredAt: previous.occurredAt,
        timeZone: previous.timeZone,
        isTimeZoneFallback: previous.isTimeZoneFallback,
        localDate: previous.localDate
      }, owner, undefined, { correctedSuccess: true });
    }
    form.hidden = true;
    renderJournal(root, sync);
    const live = document.getElementById('attempt-journal-status');
    if (live) live.textContent = owner ? 'Saved on this device. Waiting to sync to your account.' : 'Saved on this device.';
    window.dispatchEvent(new CustomEvent('attempt-journal-changed'));
    void sync();
  });
  form.append(modeRow, outcomeRow, symptomRow, memo, execution, comment, save);
}

function drawHistory(
  box: HTMLElement,
  history: SolveAttempt[],
  form: HTMLElement,
  draft: Draft,
  status: HTMLElement,
  sync: () => Promise<boolean>,
  root: HTMLElement
): void {
  box.replaceChildren();
  const heading = document.createElement('h3');
  heading.textContent = 'Recent attempts';
  box.append(heading);
  if (history.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = 'No attempts logged yet.';
    box.append(empty);
    return;
  }
  const list = document.createElement('ol');
  history.forEach(attempt => {
    const item = document.createElement('li');
    const line = document.createElement('span');
    const times = [
      attempt.memoSeconds !== null ? `memo ${attempt.memoSeconds}s` : '',
      attempt.executionSeconds !== null ? `execution ${attempt.executionSeconds}s` : ''
    ].filter(Boolean).join(', ');
    line.textContent = `${attempt.localDate}: ${modeLabel(attempt.mode)} · ${outcomeLabel(attempt.outcome)}`
      + (attempt.symptom ? ` · ${symptomLabel(attempt.symptom)}` : '')
      + (times ? ` · ${times}` : '');
    item.append(line);
    const comment = displayAttemptComment(attempt.comment);
    if (comment) {
      const note = document.createElement('p');
      note.textContent = comment;
      item.append(note);
    }
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.dataset.editAttempt = attempt.id;
    edit.className = 'button';
    edit.textContent = 'Edit';
    edit.addEventListener('click', () => {
      draft.id = attempt.id;
      draft.mode = attempt.mode;
      draft.outcome = attempt.outcome;
      draft.symptom = attempt.symptom;
      draft.memoSeconds = attempt.memoSeconds === null ? '' : String(attempt.memoSeconds);
      draft.executionSeconds = attempt.executionSeconds === null ? '' : String(attempt.executionSeconds);
      draft.comment = attempt.comment ?? '';
      drawForm(form, draft, status, sync, root);
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.dataset.deleteAttempt = attempt.id;
    remove.className = 'button';
    remove.textContent = 'Delete';
    remove.addEventListener('click', () => {
      if (!window.confirm('Delete this attempt?')) return;
      deleteAttempt(ownerId(), attempt.id);
      renderJournal(root, sync);
      void sync();
    });
    item.append(edit, remove);
    list.append(item);
  });
  box.append(list);
}

function drawRecovery(
  box: HTMLElement,
  attempt: SolveAttempt | null,
  status: HTMLElement,
  sync: () => Promise<boolean>,
  root: HTMLElement
): void {
  box.replaceChildren();
  if (!attempt?.recovery) return;
  const hypothesis = document.createElement('p');
  hypothesis.textContent = `${attempt.recovery.hypothesis} ${attempt.recovery.nextAction}`;
  box.append(hypothesis);
  attempt.recovery.links.forEach(link => {
    const anchor = document.createElement('a');
    anchor.href = link.href;
    anchor.textContent = link.label;
    box.append(anchor);
  });
  const statusLine = document.createElement('p');
  statusLine.id = 'attempt-recovery-status';
  statusLine.setAttribute('role', 'status');
  const actions: { id: string; label: string; value: RecoveryStatus }[] = [
    { id: 'attempt-recovery-try-now', label: 'Try now', value: 'try-now' },
    { id: 'attempt-recovery-save', label: 'Save for tomorrow', value: 'saved-for-tomorrow' },
    { id: 'attempt-recovery-resolved', label: 'Resolved', value: 'resolved' }
  ];
  actions.forEach(action => {
    const control = button(action.id, action.label);
    control.addEventListener('click', () => {
      setRecoveryStatus(ownerId(), attempt.id, action.value);
      if (action.value === 'try-now') {
        recordAttemptMeasurement(attempt, ownerId(), undefined, { recovery: true });
      }
      renderJournal(root, sync);
      const live = document.getElementById('attempt-recovery-status');
      if (live) live.textContent = action.label;
      window.dispatchEvent(new CustomEvent('attempt-journal-changed'));
      void sync();
    });
    box.append(control);
  });
  box.append(statusLine);
  if (attempt.recoveryStatus && attempt.recoveryStatus !== 'open') {
    statusLine.textContent = attempt.recoveryStatus === 'try-now' ? 'Try now'
      : attempt.recoveryStatus === 'saved-for-tomorrow' ? 'Save for tomorrow' : 'Resolved';
  }
}

function drawConsistency(
  box: HTMLElement,
  hasSolve: boolean,
  optedIn: boolean,
  consistency: ReturnType<typeof consistencyView>,
  root: HTMLElement,
  sync: () => Promise<boolean>
): void {
  box.replaceChildren();
  if (!hasSolve) return;
  const opt = document.createElement('label');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'attempt-consistency-opt-in';
  checkbox.checked = optedIn;
  checkbox.addEventListener('change', () => {
    setConsistencyOptIn(ownerId(), checkbox.checked);
    renderJournal(root, sync);
  });
  opt.append(checkbox, document.createTextNode(' Show consistency after the first solve'));
  box.append(opt);
  if (!consistency) return;
  const summary = document.createElement('p');
  summary.id = 'attempt-consistency-summary';
  const symptoms = consistency.commonSymptoms.map(row => symptomLabel(row.symptom)).join(', ') || 'none yet';
  summary.textContent = `${consistency.successes} successes among the last ${consistency.sampleSize} independent attempts. Common symptoms: ${symptoms}. Optional goal: ${consistency.goal}.`;
  const timed = document.createElement('p');
  timed.id = 'attempt-timed-summary';
  box.append(summary);
}
