// Screens for the smart cube drills: Letter Execution and Blind Sequence

import { DrillType, SessionData } from '../types.js';
import {
  connectCube, disconnectCube, getCubeName, isSmartCubeSupported, onCubeEvent, requestFacelets, SmartCubeEvent
} from '../services/smart-cube-service.js';
import {
  addBlindLetter, applyLetter, CORNER_LETTERS, createExecutionTracker, EDGE_LETTERS,
  gradeSequence, PerformedLetter, pickLetters
} from '../services/execution-tracker.js';
import { calculateAverage, formatTime } from '../services/timer.js';
import { saveSession } from '../storage/storage-adapter.js';
import { trackEvent, trackTrainingSessionComplete } from '../services/analytics.js';
import { getAuthState } from '../services/auth-service.js';
import { formatDrillName } from '../utils/drill-name-formatter.js';
import { clearKeyboardCallbacks, setKeyboardCallbacks } from './keyboard-handler.js';

type SmartCubeDrillType = DrillType.LETTER_EXECUTION | DrillType.BLIND_SEQUENCE;
type Phase = 'ready' | 'memo' | 'execute' | 'results';

interface Drill {
  drillType: SmartCubeDrillType;
  letterCount: number;
  onExit: () => void;
  phase: Phase;
  letters: string[];
  performed: PerformedLetter[];
  tracker: ReturnType<typeof createExecutionTracker> | null;
  expectedFacelets: string;
  memoStartedAt: number;
  startedAt: number;
  lastLetterAt: number;
  notice: string;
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
    ...options,
    phase: 'ready',
    letters: [],
    performed: [],
    tracker: null,
    expectedFacelets: '',
    memoStartedAt: 0,
    startedAt: 0,
    lastLetterAt: 0,
    notice: ''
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
  const next = { letter, seconds: secondsSince(current.lastLetterAt) };
  current.lastLetterAt = performance.now();

  if (current.drillType === DrillType.LETTER_EXECUTION) {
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

async function connect(): Promise<void> {
  const current = drill!;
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
  const piece = (document.getElementById('smart-cube-pieces') as HTMLSelectElement).value;
  current.letters = pickLetters(piece === 'corners' ? CORNER_LETTERS : EDGE_LETTERS, current.letterCount);
  current.performed = [];
  current.notice = '';
  trackEvent('training_session_start', { drill_type: current.drillType, pair_count: current.letterCount });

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
  current.tracker = createExecutionTracker(start);
  current.expectedFacelets = current.letters.reduce(applyLetter, start);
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

  const grade = gradeSequence(current.letters, current.performed);
  const memoSeconds = current.drillType === DrillType.BLIND_SEQUENCE
    ? Number(((current.startedAt - current.memoStartedAt) / 1000).toFixed(2))
    : 0;
  const session = buildSession(current, grade, memoSeconds, executionSeconds);

  trackTrainingSessionComplete(current.drillType, {
    pair_count: session.pairCount,
    accuracy: session.recallAccuracy,
    session_id: session.id
  }, getAuthState().isAuthenticated);
  try {
    await saveSession(session);
  } catch (error) {
    console.error('Error saving smart cube session:', error);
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
    notes: isBlind ? `Memo ${formatTime(memoSeconds)}. ${grade.summary}` : grade.summary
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
  const help = current.drillType === DrillType.BLIND_SEQUENCE
    ? 'Memorize the letters, then execute them without seeing them. Press Done when you finish.'
    : 'Do each letter as it appears: setup, swap, undo. No need to fix mistakes or re-scramble.';
  return {
    html: `
      <p class="text-gray-400">${help}</p>
      <p class="text-gray-400">Hold the cube white up, green front. Edge buffer b, corner buffer A.</p>
      <label class="text-gray-300" for="smart-cube-pieces">Pieces
        <select id="smart-cube-pieces" class="ml-2 rounded-lg bg-surface-dark border border-white/10 text-white">
          <option value="edges">Edges</option>
          <option value="corners">Corners</option>
        </select>
      </label>`,
    buttons: isConnected
      ? [button(`Start ${current.letterCount} letters`, beginDrill, true), button('Disconnect', async () => {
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
  const grade = gradeSequence(current.letters, current.performed);
  const rows = grade.rows.map(row => `
    <tr class="${row.isCorrect ? 'text-green-400' : 'text-red-400'}">
      <td class="px-4">${row.target}</td>
      <td class="px-4">${row.done ?? '-'}</td>
      <td class="px-4">${row.seconds !== null && row.done ? formatTime(row.seconds) : '-'}</td>
    </tr>`).join('');
  return {
    html: `
      <p class="text-3xl font-black text-white">${grade.correctCount} / ${current.letters.length}</p>
      <p class="text-gray-300">${grade.summary}</p>
      <table class="text-lg text-center">
        <thead class="text-gray-400"><tr><th class="px-4">Letter</th><th class="px-4">You did</th><th class="px-4">Time</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`,
    buttons: [button('Again (Space)', () => {
      startSmartCubeDrill(current);
    }, true)]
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

  document.getElementById('smart-cube-title')!.textContent = formatDrillName(current.drillType);
  document.getElementById('smart-cube-status')!.textContent = isConnected
    ? 'Cube connected'
    : isSmartCubeSupported()
      ? 'Cube not connected'
      : 'This browser has no Web Bluetooth. Use Chrome or Edge on localhost or HTTPS.';
  document.getElementById('smart-cube-notice')!.textContent = current.notice;
  document.getElementById('smart-cube-body')!.innerHTML = view.html;

  const buttons = [...view.buttons];
  if (!isConnected && current.phase !== 'ready') buttons.push(button('Reconnect', connect));
  document.getElementById('smart-cube-actions')!.replaceChildren(...buttons);
  document.getElementById('smart-cube-cancel')!.onclick = cancelDrill;

  if (clock === null) clock = window.setInterval(updateTimer, 100);
  updateTimer();
}
