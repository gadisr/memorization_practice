/// <reference types="web-bluetooth" />
// Connection to a GAN smart cube: one shared connection that drills can listen to

import { connectGanCube, GanCubeConnection, GanCubeEvent, MacAddressProvider } from 'gan-web-bluetooth';
import { isLegalCubeState } from './gan-protocol.js';

export type SmartCubeEvent =
  | { type: 'move'; move: string }
  | { type: 'disconnect' };

const MAC_PATTERN = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i;
const STATE_TIMEOUT_MS = 5000;

let connection: GanCubeConnection | null = null;
const listeners = new Set<(event: SmartCubeEvent) => void>();
const stateWaiters = new Set<(event: Extract<GanCubeEvent, { type: 'FACELETS' }>) => void>();

/** The library needs the cube's MAC address for decryption and cannot always read it itself */
export function createMacProvider() {
  let device: BluetoothDevice | null = null;
  let typedMac: string | null = null;
  const storageKey = () => `gan-mac:${device?.name}`;

  const provide: MacAddressProvider = async (cube, isFallbackCall) => {
    device = cube;
    if (!isFallbackCall) return localStorage.getItem(storageKey());
    const answer = window.prompt(
      'Enter the cube MAC address (AA:BB:CC:DD:EE:FF).\n' +
      'Find it in chrome://bluetooth-internals > Devices while the cube is awake.'
    )?.trim() ?? '';
    typedMac = MAC_PATTERN.test(answer) ? answer.toUpperCase() : null;
    return typedMac;
  };

  return {
    provide,
    getDevice: () => device,
    /** Call once the cube state decrypted correctly */
    remember: () => { if (typedMac) localStorage.setItem(storageKey(), typedMac); },
    forget: () => localStorage.removeItem(storageKey())
  };
}

export function isSmartCubeSupported(): boolean {
  return Boolean(navigator.bluetooth);
}

export function getCubeName(): string | null {
  return connection?.deviceName ?? null;
}

export function onCubeEvent(listener: (event: SmartCubeEvent) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function emit(event: SmartCubeEvent): void {
  listeners.forEach(listener => listener(event));
}

function handleEvent(event: GanCubeEvent): void {
  if (event.type === 'MOVE') emit({ type: 'move', move: event.move });
  if (event.type === 'FACELETS') stateWaiters.forEach(waiter => waiter(event));
  if (event.type === 'DISCONNECT') {
    connection = null;
    emit({ type: 'disconnect' });
  }
}

/** Reads the full cube state as a Kociemba facelet string */
export function requestFacelets(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!connection) {
      reject(new Error('The cube is not connected'));
      return;
    }
    const waiter = (event: Extract<GanCubeEvent, { type: 'FACELETS' }>) => {
      clearTimeout(timeout);
      stateWaiters.delete(waiter);
      if (isLegalCubeState(event.state)) resolve(event.facelets);
      else reject(new Error('The cube state is not legal (wrong MAC address?)'));
    };
    const timeout = setTimeout(() => {
      stateWaiters.delete(waiter);
      reject(new Error('The cube did not answer (asleep cube or wrong MAC address)'));
    }, STATE_TIMEOUT_MS);
    stateWaiters.add(waiter);
    connection.sendCubeCommand({ type: 'REQUEST_FACELETS' }).catch(reject);
  });
}

export async function connectCube(): Promise<void> {
  if (!isSmartCubeSupported()) {
    throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on localhost or HTTPS.');
  }
  const mac = createMacProvider();
  connection = await connectGanCube(mac.provide);
  connection.events$.subscribe(handleEvent);
  try {
    // The library ignores turns until it has received one full state
    await requestFacelets();
    mac.remember();
  } catch (error) {
    mac.forget();
    await disconnectCube();
    throw error;
  }
}

export async function disconnectCube(): Promise<void> {
  await connection?.disconnect();
  connection = null;
}
