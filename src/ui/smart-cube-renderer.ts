// Screens for the smart cube drills: Algorithms, Letter Execution and Blind Sequence

import { DrillType, SessionData } from '../types.js';
import { validatePairCount } from '../utils/validators.js';
import {
  connectCube, disconnectCube, getCubeName, isSmartCubeSupported, onCubeEvent, requestFacelets, SmartCubeEvent
} from '../services/smart-cube-service.js';
import {
  ALGORITHMS, Algorithm, algorithmNames, algorithmTargets, addBlindLetter, applyLetter, CORNER_LETTERS, createExecutionTracker, EDGE_LETTERS,
  gradeSequence, PerformedLetter, pickLetters
} from '../services/execution-tracker.js';
import { calculateAverage, formatTime } from '../services/timer.js';
import { discardSession, saveSession } from '../storage/storage-adapter.js';
import { deleteFeedback } from '../storage/drill-feedback-local.js';
import { currentSaveStatus, focusResultSummary, paintResultSummary, paintSaveStatus } from './result-chrome.js';
import { continueHrefFromSearch, undoWindowOpen } from '../services/result-summary.js';
import { trackEvent, trackTrainingSessionComplete } from '../services/analytics.js';
import {
  beginJourneyAttempt,
  recordFirstAction,
  recordFirstAnswer,
  recordJourneyCancel,
  recordJourneyRetry,
  recordJourneyStart
} from '../services/journey.js';
import { noteReferredDrillCompleted, noteReferredDrillStarted } from '../services/share-referral.js';
import { getAuthState } from '../services/auth-service.js';
import { currentOwner, recordPractice, settlePractice } from '../services/practice-activity-sync.js';
import { catalogDrillLabel } from '../services/drill-catalog.js';
import { clearKeyboardCallbacks, setKeyboardCallbacks } from './keyboard-handler.js';
import { mountDrillFeedback } from './drill-feedback.js';
import { mountResultProductFeedback } from './product-feedback.js';
import { mountResultShare } from './share-dialog.js';
import { buildResultCardFromRatedSession } from '../services/result-card.js';
import { resetTrainingScroll, syncTrainingChrome } from './training-chrome.js';

type SmartCubeDrillType = DrillType.ALGORITHM_DRILL | DrillType.LETTER_EXECUTION | DrillType.BLIND_SEQUENCE;
type Phase = 'ready' | 'memo' | 'execute' | 'results';

interface Drill {
  drillType: SmartCubeDrillType;
  letterCount: number;
  onExit: () => void;
  phase: Phase;
  algorithm: Algorithm | 'All';
  showMoves: boolean;
  piece: 'edges' | 'corners';
  letters: string[];
  performed: PerformedLetter[];
  tracker: ReturnType<typeof createExecutionTracker> | null;
  expectedFacelets: string;
  memoStartedAt: number;
  startedAt: number;
  lastLetterAt: number;
  notice: string;
  resultId: string | null;
  lastSession: SessionData | null;
  saveFailed: boolean;
  savedAt: number;
}

const PRIMARY = 'rounded-lg h-12 px-6 bg-primary text-white font-bold hover:bg-blue-600 transition-colors';
const SECONDARY = 'rounded-lg h-12 px-6 bg-[#161d2b] text-white border border-white/10 hover:bg-white/5 transition-colors';

let drill: Drill | null = null;
let unsubscribe: (() => void) | null = null;
let clock: number | null = null;

const secondsSince = (start: number) => Number(((performance.now() - start) / 1000).toFixed(2));

function isScreenVisible(): boolean {
  return !document.getElementById('smart-cube-screen')!.classList.contains('hidden');
}

export function startSmartCubeDrill(options: {
  drillType: SmartCubeDrillType;
  letterCount: number;
  onExit: () => void;
}): void {
  stopSmartCubeDrill();
  drill = {
    algorithm: 'Edge swap',
    showMoves: false,
    piece: 'edges',
    ...options,
    phase: 'ready',
    letters: [],
    performed: [],
    tracker: null,
    expectedFacelets: '',
    memoStartedAt: 0,
    startedAt: 0,
    lastLetterAt: 0,
    notice: '',
    resultId: null,
    lastSession: null,
    saveFailed: false,
    savedAt: 0
  };
  unsubscribe = onCubeEvent(handleCubeEvent);
  setKeyboardCallbacks({ space: runPrimaryAction, escape: cancelDrill });
  render();
}

export function stopSmartCubeDrill(): void {
  unsubscribe?.();
  unsubscribe = null;
  if (clock !== null) window.clearInterval(clock);
  clock = null;
  drill = null;
  const screen = document.getElementById('smart-cube-screen');
  if (screen) delete screen.dataset.practicePhase;
  syncTrainingChrome();
}

/** The drill is abandoned if the user navigated away from its screen */
function activeDrill(): Drill | null {
  if (drill && !isScreenVisible()) {
    stopSmartCubeDrill();
    clearKeyboardCallbacks();
  }
  return drill;
}

function handleCubeEvent(event: SmartCubeEvent): void {
  const current = activeDrill();
  if (!current) return;

  switch (event.type) {
    case 'disconnect':
      current.notice = 'The cube disconnected. Connect again to continue.';
      render();
      break;
    case 'move': {
      if (current.phase !== 'execute' || !current.tracker) return;
      const letter = current.tracker.applyMove(event.move);
      if (letter) recordLetter(current, letter);
      break;
    }
    case 'facelets': {
      if (current.phase !== 'execute' || !current.tracker) return;
      const letter = current.tracker.sync(event.facelets);
      if (letter) recordLetter(current, letter);
      break;
    }
    default: {
      const unhandled: never = event;
      return unhandled;
    }
  }
}

function recordLetter(current: Drill, letter: string | null): void {
  if (current.performed.length === 0) {
    recordFirstAction();
    recordFirstAnswer();
  }
  const next = { letter, seconds: secondsSince(current.lastLetterAt) };
  current.lastLetterAt = performance.now();

  if (current.drillType !== DrillType.BLIND_SEQUENCE) {
    const target = current.letters[current.performed.length];
    current.performed.push(next);
    current.notice = letter === target ? `${target} done`
      : letter ? `You did ${letter} instead of ${target}` : `Skipped ${target}`;
    if (current.performed.length === current.letters.length) void finishDrill();
    else render();
    return;
  }

  // Blind: show nothing until the end, and finish on its own only when everything is right
  current.performed = addBlindLetter(current.performed, next);
  if (current.performed.length >= current.letters.length
    && current.tracker!.getFacelets() === current.expectedFacelets) {
    void finishDrill();
  }
}

function persistSetupFields(current: Drill): void {
  const countInput = document.getElementById('smart-cube-count') as HTMLInputElement | null;
  if (countInput) {
    const count = parseInt(countInput.value, 10);
    if (validatePairCount(count, current.drillType).valid) current.letterCount = count;
  }
  if (current.drillType === DrillType.ALGORITHM_DRILL) {
    const choice = document.querySelector<HTMLSelectElement>('#algorithm-choice');
    const guide = document.querySelector<HTMLInputElement>('#algorithm-guide');
    if (choice) current.algorithm = choice.value as Drill['algorithm'];
    if (guide) current.showMoves = guide.checked;
    return;
  }
  const pieces = document.querySelector<HTMLSelectElement>('#smart-cube-pieces');
  if (pieces) current.piece = pieces.value === 'corners' ? 'corners' : 'edges';
}

async function connect(): Promise<void> {
  const current = drill!;
  persistSetupFields(current);
  await connectCube();
  current.notice = '';
  if (current.phase === 'execute' && current.tracker) {
    const letter = current.tracker.sync(await requestFacelets());
    if (letter) {
      recordLetter(current, letter);
      return;
    }
  }
  render();
}

async function beginDrill(): Promise<void> {
  const current = drill!;
  persistSetupFields(current);
  if (!validatePairCount(current.letterCount, current.drillType).valid) {
    current.notice = current.drillType === DrillType.ALGORITHM_DRILL
      ? 'Enter a repetition count between 1 and 50.'
      : 'Enter a letter count between 1 and 50.';
    render();
    return;
  }
  if (current.drillType === DrillType.ALGORITHM_DRILL) {
    current.letters = algorithmTargets(current.algorithm, current.letterCount);
  } else {
    current.letters = pickLetters(current.piece === 'corners' ? CORNER_LETTERS : EDGE_LETTERS, current.letterCount);
  }
  current.performed = [];
  current.notice = '';
  beginJourneyAttempt(current.drillType, undefined, { selection: 'automatic' });
  recordJourneyStart();
  trackEvent('training_session_start', { drill_type: current.drillType, pair_count: current.letterCount });
  noteReferredDrillStarted(current.drillType);

  if (current.drillType === DrillType.BLIND_SEQUENCE) {
    current.phase = 'memo';
    current.memoStartedAt = performance.now();
    render();
  } else {
    await beginExecution();
  }
}

async function beginExecution(): Promise<void> {
  const current = drill!;
  const start = await requestFacelets();
  if (drill !== current) return;
  current.tracker = createExecutionTracker(start, current.drillType === DrillType.ALGORITHM_DRILL ? 'algorithms' : 'letters');
  if (current.drillType === DrillType.BLIND_SEQUENCE) {
    current.expectedFacelets = current.letters.reduce(applyLetter, start);
  }
  current.startedAt = current.lastLetterAt = performance.now();
  current.phase = 'execute';
  render();
}

function skipLetter(): void {
  drill!.tracker!.resync();
  recordLetter(drill!, null);
}

async function finishDrill(): Promise<void> {
  const current = drill!;
  if (current.phase !== 'execute') return;
  current.phase = 'results';
  const executionSeconds = secondsSince(current.startedAt);
  const warnings: string[] = [];

  // Read the real state once more in case Bluetooth dropped some turns
  try {
    const actual = await requestFacelets();
    if (actual !== current.tracker!.getFacelets()) {
      warnings.push('Some turns were missed over Bluetooth.');
      const letter = current.tracker!.sync(actual);
      if (letter) current.performed.push({ letter, seconds: secondsSince(current.lastLetterAt) });
    }
    if (current.drillType === DrillType.BLIND_SEQUENCE && actual === current.expectedFacelets) {
      current.performed = current.letters.map((letter, i) => ({
        letter, seconds: current.performed[i]?.seconds ?? 0
      }));
    }
  } catch {
    warnings.push('The final cube state could not be read.');
  }
  if (current.drillType === DrillType.BLIND_SEQUENCE && !current.tracker!.isAtCheckpoint()) {
    warnings.push('The cube holds turns that do not complete any letter.');
  }

  const grade = gradeSequence(current.letters, current.performed, current.drillType === DrillType.ALGORITHM_DRILL);
  const memoSeconds = current.drillType === DrillType.BLIND_SEQUENCE
    ? Number(((current.startedAt - current.memoStartedAt) / 1000).toFixed(2))
    : 0;
  const session = buildSession(current, grade, memoSeconds, executionSeconds);
  current.resultId = session.id;
  current.lastSession = session;

  session.gradedAt = recordPractice(
    { kind: 'drill', drillType: current.drillType, outcome: 'graded' }, { id: session.id }
  ).occurredAt;
  trackTrainingSessionComplete(current.drillType, {
    pair_count: session.pairCount,
    accuracy: session.recallAccuracy,
    session_id: session.id
  }, getAuthState().isAuthenticated);
  noteReferredDrillCompleted(current.drillType);
  try {
    await saveSession(session);
    settlePractice(session.id, 'saved');
    current.saveFailed = false;
    current.savedAt = Date.now();
  } catch (error) {
    console.error('Error saving smart cube session:', error);
    current.saveFailed = true;
    warnings.push('The session could not be saved. Your result is still on screen.');
  }

  if (drill !== current) return;
  current.notice = warnings.join(' ');
  render();
}

function buildSession(
  current: Drill,
  grade: ReturnType<typeof gradeSequence>,
  memoSeconds: number,
  executionSeconds: number
): SessionData {
  const timings = current.performed.filter(p => p.letter !== null).map(p => p.seconds);
  const isBlind = current.drillType === DrillType.BLIND_SEQUENCE;
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
    date: new Date().toISOString(),
    drillType: current.drillType,
    pairCount: current.letters.length,
    pairs: current.letters.map((pair, displayOrder) => ({ pair, displayOrder })),
    timings,
    averageTime: calculateAverage(timings),
    totalTime: Number((memoSeconds + executionSeconds).toFixed(2)),
    recallAccuracy: Number(grade.accuracy.toFixed(2)),
    userRecall: current.performed.map(p => p.letter ?? '-').join(' '),
    recallValidation: {
      isOrderRequired: true,
      correctPairs: grade.rows.filter(row => row.isCorrect).map(row => row.target),
      incorrectPairs: grade.rows.flatMap(row => (row.done && !row.isCorrect ? [row.done] : [])),
      missedPairs: grade.rows.filter(row => !row.done).map(row => row.target),
      extraPairs: current.performed.slice(current.letters.length).flatMap(p => (p.letter ? [p.letter] : [])),
      accuracy: grade.accuracy
    },
    notes: current.drillType === DrillType.ALGORITHM_DRILL ? undefined : isBlind ? `Memo ${formatTime(memoSeconds)}. ${grade.summary}` : grade.summary
  };
}

function runPrimaryAction(): void {
  const current = activeDrill();
  if (!current) return;
  document.querySelector<HTMLButtonElement>('#smart-cube-screen [data-primary]')?.click();
}

function cancelDrill(): void {
  const current = activeDrill();
  if (!current) return;
  const isRunning = current.phase === 'memo' || current.phase === 'execute';
  if (isRunning && !window.confirm('Are you sure you want to cancel this session?')) return;
  if (isRunning) recordJourneyCancel();
  stopSmartCubeDrill();
  clearKeyboardCallbacks();
  current.onExit();
}

function button(label: string, run: () => void | Promise<void>, isPrimary = false): HTMLButtonElement {
  const node = document.createElement('button');
  node.textContent = label;
  node.className = isPrimary ? PRIMARY : SECONDARY;
  if (isPrimary) node.dataset.primary = '';
  node.addEventListener('click', async () => {
    node.disabled = true;
    try {
      await run();
    } catch (error) {
      if (drill) {
        drill.notice = error instanceof Error ? error.message : String(error);
        render();
      }
    }
    node.disabled = false;
  });
  return node;
}

function readyView(current: Drill): { html: string; buttons: HTMLButtonElement[] } {
  const isConnected = getCubeName() !== null;
  const algorithms = current.drillType === DrillType.ALGORITHM_DRILL;
  const help = current.drillType === DrillType.BLIND_SEQUENCE
    ? 'Memorize the letters, then execute them without seeing them. Press Done when you finish.'
    : 'Do each letter as it appears: setup, swap, undo. No need to fix mistakes or re-scramble.';
  const countLabel = algorithms ? 'Repetitions' : 'Letters';
  const support = isSmartCubeSupported()
    ? ''
    : '<p class="text-gray-300">This browser cannot use Web Bluetooth. Open this page in Chrome or Edge on localhost or HTTPS, keep the cube awake, and try Connect cube again.</p>';
  return {
    html: `
      ${algorithms ? `
        <label for="algorithm-choice" class="text-gray-300">Algorithm</label>
        <select id="algorithm-choice" class="rounded-lg bg-surface-dark border border-white/10 text-white p-3">
          ${[...algorithmNames, 'All'].map(name =>
            `<option value="${name}" ${current.algorithm === name ? 'selected' : ''}>${name === 'All' ? 'All three in order' : name}</option>`).join('')}
        </select>
        <label class="text-gray-300" for="smart-cube-count">${countLabel}</label>
        <input id="smart-cube-count" type="number" min="1" max="50" value="${current.letterCount}" class="rounded-lg bg-surface-dark border border-white/10 text-white p-3">
        <label class="text-gray-300"><input type="checkbox" id="algorithm-guide" ${current.showMoves ? 'checked' : ''}> Show moves during practice</label>
        <p id="algorithm-preview" class="font-mono text-blue-300 leading-relaxed" hidden></p>
        <p class="text-gray-400">White up, green front. Start from any state. Do the algorithm without setup moves. Each recognized algorithm advances one rep.</p>
      ` : `
      <p class="text-gray-400">${help}</p>
      <p class="text-gray-400">Hold the cube white up, green front. Edge buffer b, corner buffer A.</p>
      <label class="text-gray-300" for="smart-cube-pieces">Pieces
        <select id="smart-cube-pieces" class="ml-2 rounded-lg bg-surface-dark border border-white/10 text-white">
          <option value="edges" ${current.piece === 'edges' ? 'selected' : ''}>Edges</option>
          <option value="corners" ${current.piece === 'corners' ? 'selected' : ''}>Corners</option>
        </select>
      </label>
      <label class="text-gray-300" for="smart-cube-count">${countLabel}</label>
      <input id="smart-cube-count" type="number" min="1" max="50" value="${current.letterCount}" class="rounded-lg bg-surface-dark border border-white/10 text-white p-3">`}
      ${support}`,
    buttons: isConnected
      ? [button('Start practice', beginDrill, true), button('Disconnect', async () => {
          persistSetupFields(current);
          await disconnectCube();
          render();
        })]
      : isSmartCubeSupported() ? [button('Connect cube', connect, true)] : []
  };
}

function memoView(current: Drill): { html: string; buttons: HTMLButtonElement[] } {
  const pairs = current.letters.join('').match(/.{1,2}/g)!;
  return {
    html: `
      <div class="text-5xl font-black text-primary flex flex-wrap justify-center gap-6">
        ${pairs.map(pair => `<span>${pair}</span>`).join('')}
      </div>
      <p class="text-gray-400">Memorize, then start. The letters will be hidden.</p>`,
    buttons: [button('Hide letters and execute (Space)', beginExecution, true)]
  };
}

function executeView(current: Drill): { html: string; buttons: HTMLButtonElement[] } {
  const timer = '<p class="text-gray-400 text-xl" id="smart-cube-timer"></p>';
  if (current.drillType === DrillType.ALGORITHM_DRILL) {
    const name = current.letters[current.performed.length] as Algorithm;
    return {
      html: `<p class="text-gray-400">Rep ${current.performed.length + 1} of ${current.letterCount}</p>
        <h2 class="text-3xl font-black text-white" aria-live="polite">${name}</h2>
        ${current.showMoves ? `<p class="text-xl text-blue-300 font-mono leading-relaxed">${ALGORITHMS[name]}</p>` : ''}
        ${timer}`,
      buttons: [button('Skip rep', skipLetter)]
    };
  }
  if (current.drillType === DrillType.BLIND_SEQUENCE) {
    return {
      html: `<p class="text-2xl text-white">Execute your ${current.letters.length} letters</p>${timer}`,
      buttons: [button('Done (Space)', finishDrill, true)]
    };
  }
  return {
    html: `
      <div class="text-9xl font-black text-primary">${current.letters[current.performed.length]}</div>
      <p class="text-gray-400">Letter ${current.performed.length + 1} of ${current.letters.length}</p>
      ${timer}`,
    buttons: [button('Skip letter (Space)', skipLetter, true)]
  };
}

function resultsView(current: Drill): { html: string; buttons: HTMLButtonElement[] } {
  const grade = gradeSequence(current.letters, current.performed, current.drillType === DrillType.ALGORITHM_DRILL);
  const algorithms = current.drillType === DrillType.ALGORITHM_DRILL;
  const rows = grade.rows.map(row => `
    <tr class="${row.isCorrect ? 'text-green-400' : 'text-red-400'}">
      <td class="px-4">${row.target}</td>
      <td class="px-4">${row.done ?? '-'}</td>
      <td class="px-4">${row.seconds !== null && row.done ? formatTime(row.seconds) : '-'}</td>
    </tr>`).join('');
  const buttons = [
    button('Continue', () => {
      window.location.href = continueHrefFromSearch(window.location.search);
    }, true),
    button('Practice again', () => {
      recordJourneyRetry();
      startSmartCubeDrill(current);
    })
  ];
  if (current.saveFailed) {
    buttons.push(button('Retry save', async () => {
      if (!current.lastSession) return;
      await saveSession(current.lastSession);
      settlePractice(current.lastSession.id, 'saved');
      current.saveFailed = false;
      current.savedAt = Date.now();
      current.notice = '';
      render();
    }));
  } else if (current.resultId) {
    buttons.push(button('Undo save', async () => {
      if (!current.resultId) return;
      if (!undoWindowOpen(current.savedAt)) {
        current.notice = 'Undo is only available for 15 minutes after the save.';
        render();
        return;
      }
      if (!window.confirm('Undo save? Only this result will be removed.')) return;
      await discardSession('session', current.resultId);
      settlePractice(current.resultId, 'discarded');
      deleteFeedback(currentOwner(), 'session', current.resultId);
      window.location.href = '/stats';
    }));
  }
  return {
    html: `
      <div id="smart-cube-result-summary" tabindex="-1"></div>
      <p id="smart-cube-save-status" data-save-status role="status"></p>
      <details>
        <summary>Review answers</summary>
        <div class="max-w-full overflow-x-auto"><table class="text-sm sm:text-lg text-center">
          <thead class="text-gray-400"><tr><th class="px-4">${algorithms ? 'Target' : 'Letter'}</th><th class="px-4">You did</th><th class="px-4">Time</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
      </details>`,
    buttons
  };
}

function viewFor(current: Drill): { html: string; buttons: HTMLButtonElement[] } {
  switch (current.phase) {
    case 'ready': return readyView(current);
    case 'memo': return memoView(current);
    case 'execute': return executeView(current);
    case 'results': return resultsView(current);
    default: {
      const unhandled: never = current.phase;
      return unhandled;
    }
  }
}

function updateTimer(): void {
  const timer = document.getElementById('smart-cube-timer');
  if (timer && drill?.phase === 'execute') timer.textContent = `${secondsSince(drill.startedAt).toFixed(1)}s`;
}

function render(): void {
  const current = drill;
  if (!current) return;
  const view = viewFor(current);
  const isConnected = getCubeName() !== null;

  document.getElementById('smart-cube-title')!.textContent = catalogDrillLabel(current.drillType);
  document.getElementById('smart-cube-status')!.textContent = isConnected
    ? 'Cube connected'
    : isSmartCubeSupported()
      ? 'Cube not connected'
      : 'This browser has no Web Bluetooth. Use Chrome or Edge on localhost or HTTPS.';
  document.getElementById('smart-cube-notice')!.textContent = current.notice;
  document.getElementById('smart-cube-body')!.innerHTML = view.html;
  if (current.phase === 'ready' && current.drillType === DrillType.ALGORITHM_DRILL) {
    const choice = document.querySelector<HTMLSelectElement>('#algorithm-choice')!;
    const guide = document.querySelector<HTMLInputElement>('#algorithm-guide')!;
    const preview = document.querySelector<HTMLElement>('#algorithm-preview')!;
    const updateChoice = () => {
      current.algorithm = choice.value as Drill['algorithm'];
      current.showMoves = guide.checked;
      preview.hidden = !current.showMoves;
      preview.textContent = current.algorithm === 'All'
        ? algorithmNames.join(' → ') : ALGORITHMS[current.algorithm];
    };
    choice.onchange = guide.onchange = updateChoice;
    updateChoice();
  }
  if (current.phase === 'ready') {
    const countInput = document.getElementById('smart-cube-count') as HTMLInputElement | null;
    if (countInput) {
      countInput.onchange = () => persistSetupFields(current);
    }
    const pieces = document.querySelector<HTMLSelectElement>('#smart-cube-pieces');
    if (pieces) pieces.onchange = () => persistSetupFields(current);
  }
  if (current.phase === 'results' && current.lastSession) {
    const summary = paintResultSummary('smart-cube-result-summary', {
      correctCount: Math.round(((current.lastSession.recallAccuracy ?? 0) / 100) * current.lastSession.pairCount),
      totalCount: current.lastSession.pairCount,
      accuracy: current.lastSession.recallAccuracy ?? 0,
      drillType: current.lastSession.drillType,
      pairCount: current.lastSession.pairCount,
      averageTimeSeconds: current.lastSession.averageTime,
      totalTimeSeconds: current.lastSession.totalTime
    });
    focusResultSummary(summary);
    paintSaveStatus(
      'smart-cube-save-status',
      current.saveFailed ? 'failed' : currentSaveStatus(getAuthState().isAuthenticated, false, false)
    );
  }
  if (current.phase === 'results' && current.resultId) {
    const details = document.createElement('details');
    details.id = 'smart-cube-note-details';
    const summary = document.createElement('summary');
    summary.textContent = 'Add a private note';
    const host = document.createElement('div');
    host.id = 'smart-cube-drill-feedback';
    details.append(summary, host);
    document.getElementById('smart-cube-body')!.append(details);
    mountDrillFeedback(host, {
      sourceKind: 'session',
      sourceId: current.resultId,
      drillType: current.drillType
    });
    const productHost = document.createElement('div');
    productHost.id = 'smart-cube-product-feedback';
    document.getElementById('smart-cube-body')!.append(productHost);
    mountResultProductFeedback(productHost, current.drillType);
    const shareHost = document.createElement('div');
    shareHost.id = 'smart-cube-native-share';
    document.getElementById('smart-cube-body')!.append(shareHost);
    mountResultShare(
      shareHost,
      { drill: current.drillType, count: current.letterCount },
      current.lastSession ? buildResultCardFromRatedSession(current.lastSession) : null
    );
  }

  const buttons = [...view.buttons];
  if (!isConnected && current.phase !== 'ready') buttons.push(button('Reconnect', connect));
  document.getElementById('smart-cube-actions')!.replaceChildren(...buttons);
  document.getElementById('smart-cube-cancel')!.onclick = cancelDrill;
  document.getElementById('smart-cube-screen')!.dataset.practicePhase = current.phase;
  if (current.phase === 'results') resetTrainingScroll();
  syncTrainingChrome('smart-cube-screen');

  if (clock === null) clock = window.setInterval(updateTimer, 100);
  updateTimer();
}
