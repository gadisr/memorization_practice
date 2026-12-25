/// <reference types="web-bluetooth" />
// Guided page that validates a GAN smart cube's Bluetooth protocol (public/gan-check.html)

import { connectGanCube, GanCubeConnection, GanCubeEvent } from 'gan-web-bluetooth';
import { applyMovesToFacelets, SOLVED_FACELETS } from '../services/cube-facelets.js';
import { createMacProvider, isSmartCubeSupported } from '../services/gan-cube-service.js';
import {
  checkTurns, countSerialGaps, identifyProtocol, isLegalCubeState, redactDeviceName,
  SINGLE_TURNS, SPECIAL_TURNS, TurnRequest
} from '../services/gan-protocol.js';

type FaceletsEvent = Extract<GanCubeEvent, { type: 'FACELETS' }>;
type MoveEvent = Extract<GanCubeEvent, { type: 'MOVE' }>;
type Status = 'pending' | 'pass' | 'fail' | 'skipped';

interface Action {
  label: string;
  run: () => Promise<void>;
}

interface Step {
  id: string;
  title: string;
  instruction: string;
  actions: Action[];
  enter?: () => Promise<void>;
  onMove?: () => void;
}

const HOLD = 'Hold the cube with the white center up and the green center facing you.';
const EDGE_SWAP = "R U R' U' R' F R2 U' R' U' R U R' F'";

const mac = createMacProvider();
let connection: GanCubeConnection | null = null;
let currentStep = 0;
let stepMoves: MoveEvent[] = [];
let baseline: string | null = null;
let onFacelets: ((event: FaceletsEvent) => void) | null = null;
let onHardware: (() => void) | null = null;

const capture = {
  createdAt: new Date().toISOString(),
  userAgent: navigator.userAgent,
  deviceName: '',
  protocol: '',
  serviceUuid: '',
  gyroEvents: 0,
  results: {} as Record<string, { status: Status; detail: string }>,
  events: [] as Array<Record<string, unknown>>
};

function setResult(status: Status, detail: string): void {
  capture.results[steps[currentStep].id] = { status, detail };
  render();
}

async function goToStep(index: number): Promise<void> {
  currentStep = index;
  stepMoves = [];
  baseline = null;
  render();
  try {
    await steps[currentStep]?.enter?.();
  } catch (error) {
    setResult('fail', String(error));
  }
}

async function pass(detail: string): Promise<void> {
  setResult('pass', detail);
  await goToStep(currentStep + 1);
}

function handleEvent(event: GanCubeEvent): void {
  if (event.type === 'GYRO') {
    capture.gyroEvents++;
    return;
  }
  capture.events.push({ step: steps[currentStep]?.id, ...event });
  if (event.type === 'FACELETS') onFacelets?.(event);
  if (event.type === 'HARDWARE') onHardware?.();
  if (event.type === 'MOVE') {
    stepMoves.push(event);
    renderMoves();
    steps[currentStep]?.onMove?.();
  }
  if (event.type === 'DISCONNECT') {
    connection = null;
    renderStatus();
  }
}

async function connect(): Promise<void> {
  if (!isSmartCubeSupported()) {
    throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on localhost or HTTPS.');
  }
  connection = await connectGanCube(mac.provide);
  connection.events$.subscribe(handleEvent);
  renderStatus();
}

function requestState(): Promise<FaceletsEvent> {
  return new Promise((resolve, reject) => {
    if (!connection) {
      reject(new Error('The cube is not connected'));
      return;
    }
    const timeout = setTimeout(() => {
      onFacelets = null;
      reject(new Error('No state received within 5 seconds (asleep cube or wrong MAC address)'));
    }, 5000);
    onFacelets = event => {
      clearTimeout(timeout);
      onFacelets = null;
      resolve(event);
    };
    connection.sendCubeCommand({ type: 'REQUEST_FACELETS' }).catch(reject);
  });
}

// Web Bluetooth only reveals services it was told about, so unknown ones must be read in Chrome itself
const UNKNOWN_CUBE =
  'No known GAN service found. Open chrome://bluetooth-internals > Devices > Inspect and send me the service IDs.';

async function identify(): Promise<void> {
  try {
    await connect();
  } catch (error) {
    throw String(error).includes("Can't find target BLE services") ? new Error(UNKNOWN_CUBE) : error;
  }
  const services = await mac.getDevice()!.gatt!.getPrimaryServices();
  const match = identifyProtocol(services.map(service => service.uuid));
  if (!match) throw new Error(UNKNOWN_CUBE);
  Object.assign(capture, match, { deviceName: redactDeviceName(connection!.deviceName) });

  const hardwareReceived = new Promise<void>(resolve => {
    onHardware = resolve;
    setTimeout(resolve, 3000);
  });
  await connection!.sendCubeCommand({ type: 'REQUEST_HARDWARE' });
  await hardwareReceived;
  await pass(`${connection!.deviceName}, protocol ${match.protocol}`);
}

async function readState(): Promise<void> {
  try {
    const { state } = await requestState();
    if (!isLegalCubeState(state)) throw new Error('The state is not a legal cube (wrong MAC address?)');
  } catch (error) {
    mac.forget();
    throw new Error(`${error instanceof Error ? error.message : error}. Reload the page and try again.`);
  }
  mac.remember();
  await pass('The cube state decrypts to a legal cube');
}

async function checkSolved(): Promise<void> {
  const { facelets } = await requestState();
  if (facelets === SOLVED_FACELETS) await pass('The solved cube reads as solved');
  else setResult('fail', `The cube reports ${facelets}. If it is physically solved, press Reset.`);
}

async function resetState(): Promise<void> {
  if (!window.confirm('Reset only if the cube in your hand is solved. Is it solved?')) return;
  await connection!.sendCubeCommand({ type: 'REQUEST_RESET' });
  await checkSolved();
}

function followTurns(requests: TurnRequest[]): void {
  const { completed, isDone, error } = checkTurns(requests, stepMoves.map(m => m.move));
  if (error) setResult('fail', `${error}. Press "Start over".`);
  else if (isDone) pass('All turns matched');
  else setPrompt(`Now do: ${requests[completed].label}   (${completed} of ${requests.length} done)`);
}

async function saveBaseline(): Promise<void> {
  baseline = (await requestState()).facelets;
  stepMoves = [];
  renderMoves();
}

async function compareWithModel(): Promise<{ isMatch: boolean; detail: string }> {
  if (!baseline) throw new Error('No starting state. Press "Start over".');
  const { facelets } = await requestState();
  const expected = applyMovesToFacelets(baseline, stepMoves.map(m => m.move));
  return {
    isMatch: facelets === expected,
    detail: facelets === expected ? `${stepMoves.length} turns` : `expected ${expected}, cube reports ${facelets}`
  };
}

async function checkAgreement(): Promise<void> {
  const facesUsed = new Set(stepMoves.map(m => m.move[0])).size;
  if (stepMoves.length < 15 || facesUsed < 6) {
    setPrompt(`Keep turning: ${stepMoves.length} turns on ${facesUsed} faces (need 15 turns on all 6).`);
    return;
  }
  const { isMatch, detail } = await compareWithModel();
  if (isMatch) await pass(`The app model matches the cube after ${detail}`);
  else setResult('fail', `Mismatch: ${detail}`);
}

async function checkSpeed(): Promise<void> {
  if (stepMoves.length < 30) {
    setPrompt(`Only ${stepMoves.length} of 30 quarter turns seen. Finish both rounds.`);
    return;
  }
  const { isMatch, detail } = await compareWithModel();
  const gaps = countSerialGaps(stepMoves.map(m => m.serial));
  const recovered = stepMoves.filter(m => m.localTimestamp === null).length;
  const isBack = applyMovesToFacelets(baseline!, stepMoves.map(m => m.move)) === baseline;
  if (isMatch && isBack && gaps === 0) await pass(`${detail}, no gaps, ${recovered} recovered`);
  else setResult('fail', `${detail}; serial gaps: ${gaps}; returned to start: ${isBack}; recovered: ${recovered}`);
}

async function disconnectForTest(): Promise<void> {
  baseline = (await requestState()).facelets;
  await connection!.disconnect();
  connection = null;
  renderStatus();
  setPrompt('Disconnected. Do R, then U on the cube. Then press "Reconnect and check".');
}

async function reconnectAndCheck(): Promise<void> {
  if (!baseline) throw new Error('Press Disconnect first');
  if (connection) throw new Error('Still connected. Press Disconnect first.');
  await connect();
  const { facelets } = await requestState();
  if (facelets === applyMovesToFacelets(baseline, ['R', 'U'])) {
    await pass('The turns made while disconnected were picked up');
  } else {
    setResult('fail', `After reconnecting the cube reports ${facelets}. Were the turns exactly R then U?`);
  }
}

const steps: Step[] = [
  {
    id: 'identify',
    title: 'Identify the cube',
    instruction: 'Wake the cube by turning it, then connect.',
    actions: [{ label: 'Connect cube', run: identify }]
  },
  {
    id: 'decrypt',
    title: 'Decryption',
    instruction: 'Read the full state from the cube.',
    actions: [{ label: 'Read state', run: readState }]
  },
  {
    id: 'solved',
    title: 'Solved state',
    instruction: `Solve the cube. ${HOLD}`,
    actions: [{ label: 'Check solved', run: checkSolved }, { label: 'Reset cube state', run: resetState }]
  },
  {
    id: 'single-turns',
    title: 'Single turns',
    instruction: `${HOLD} Do each turn as it is asked.`,
    actions: [],
    enter: async () => followTurns(SINGLE_TURNS),
    onMove: () => followTurns(SINGLE_TURNS)
  },
  {
    id: 'special-turns',
    title: 'Special turns',
    instruction: `${HOLD} Do each turn as it is asked.`,
    actions: [],
    enter: async () => followTurns(SPECIAL_TURNS),
    onMove: () => followTurns(SPECIAL_TURNS)
  },
  {
    id: 'agreement',
    title: 'State agreement',
    instruction: 'Make about 20 random turns using all six faces, then press Check.',
    actions: [{ label: 'Check', run: checkAgreement }],
    enter: saveBaseline
  },
  {
    id: 'speed',
    title: 'Speed',
    instruction: `${HOLD} Do this twice, as fast as you can, then press Check: ${EDGE_SWAP}`,
    actions: [{ label: 'Check', run: checkSpeed }],
    enter: saveBaseline
  },
  {
    id: 'reconnect',
    title: 'Reconnect',
    instruction: `${HOLD} Press Disconnect and follow the message.`,
    actions: [{ label: 'Disconnect', run: disconnectForTest }, { label: 'Reconnect and check', run: reconnectAndCheck }]
  }
];

function element(id: string): HTMLElement {
  return document.getElementById(id)!;
}

function button(label: string, run: () => Promise<void>): HTMLButtonElement {
  const node = document.createElement('button');
  node.textContent = label;
  node.addEventListener('click', async () => {
    node.disabled = true;
    try {
      await run();
    } catch (error) {
      setResult('fail', error instanceof Error ? error.message : String(error));
    }
    node.disabled = false;
  });
  return node;
}

function setPrompt(text: string): void {
  element('prompt').textContent = text;
}

function renderStatus(): void {
  element('status').textContent = connection ? `Connected to ${connection.deviceName}` : 'Not connected';
}

function renderMoves(): void {
  element('moves').textContent = stepMoves.map(m => m.move).join(' ');
}

function render(): void {
  const step = steps[currentStep];
  element('steps').replaceChildren(...steps.map(({ id, title }, i) => {
    const result = capture.results[id];
    const item = document.createElement('li');
    item.className = result?.status ?? (i === currentStep ? 'current' : 'pending');
    item.textContent = `${title}: ${result ? `${result.status.toUpperCase()} - ${result.detail}` : 'not done'}`;
    return item;
  }));
  element('instruction').textContent = step ? step.instruction : 'Finished. Download the capture.';
  setPrompt('');
  renderMoves();
  renderStatus();

  if (!step) {
    element('actions').replaceChildren();
    return;
  }
  const buttons = step.actions.map(({ label, run }) => button(label, run));
  if (!step.actions.some(a => a.label === 'Connect cube') && !connection && step.id !== 'reconnect') {
    buttons.push(button('Reconnect', async () => { await connect(); await goToStep(currentStep); }));
  }
  buttons.push(button('Start over', async () => {
    delete capture.results[step.id];
    await goToStep(currentStep);
  }));
  buttons.push(button('Skip step', async () => {
    capture.results[step.id] = { status: 'skipped', detail: capture.results[step.id]?.detail ?? '' };
    await goToStep(currentStep + 1);
  }));
  element('actions').replaceChildren(...buttons);
}

function downloadCapture(): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(capture, null, 2)], { type: 'application/json' }));
  link.download = `gan-capture-${capture.createdAt.slice(0, 19).replace(/:/g, '-')}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

element('download').addEventListener('click', downloadCapture);
render();
