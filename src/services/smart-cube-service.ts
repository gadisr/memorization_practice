/// <reference types="web-bluetooth" />
// Shared smart cube connection: GAN through the existing library, GoCube through our driver

import { connectGanCube, GanCubeConnection, GanCubeEvent, MacAddressProvider } from 'gan-web-bluetooth';
import { isLegalCubeState } from './gan-protocol.js';
import {
  GOCUBE_READ, GOCUBE_REQUEST_STATE, GOCUBE_SERVICE, GOCUBE_WRITE, isGoCubeName,
  isLegalFacelets, moveFromGoCube, oppositeMove, parseGoCubeFrame, GoCubeMoveMeta
} from './gocube-protocol.js';

export type SmartCubeEvent =
  | { type: 'move'; move: string }
  | { type: 'facelets'; facelets: string }
  | { type: 'disconnect' };

const MAC_PATTERN = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i;
const STATE_TIMEOUT_MS = 5000;
const GOCUBE_REFRESH_MOVES = 20;
const GAN_CIC_LIST = Array.from({ length: 256 }, (_, i) => (i << 8) | 0x01);
const GAN_SERVICES = [
  '6e400001-b5a3-f393-e0a9-e50e24dc4179',
  '8653000a-43e6-47b7-9cb0-5fc21d4ae340',
  '00000010-0000-fff7-fff6-fff5fff4fff0'
];

type CubeLink = {
  deviceName: string;
  requestFacelets: () => Promise<string>;
  disconnect: () => Promise<void>;
};

let connection: CubeLink | null = null;
const listeners = new Set<(event: SmartCubeEvent) => void>();

/** The GAN library needs the cube's MAC address for decryption and cannot always read it itself */
function createMacProvider() {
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

async function pickCube(): Promise<BluetoothDevice> {
  return navigator.bluetooth.requestDevice({
    filters: [
      { namePrefix: 'GAN' }, { namePrefix: 'gan' }, { namePrefix: 'Gan' },
      { namePrefix: 'MG' }, { namePrefix: 'AiCube' },
      { namePrefix: 'GoCube' }, { namePrefix: 'GoCube_' }, { namePrefix: 'Rubiks' }
    ],
    optionalServices: [...GAN_SERVICES, GOCUBE_SERVICE],
    optionalManufacturerData: GAN_CIC_LIST
  });
}

async function withChosenDevice<T>(device: BluetoothDevice, run: () => Promise<T>): Promise<T> {
  const bluetooth = navigator.bluetooth;
  const original = bluetooth.requestDevice.bind(bluetooth);
  bluetooth.requestDevice = async () => device;
  try {
    return await run();
  } finally {
    bluetooth.requestDevice = original;
  }
}

async function connectGan(device: BluetoothDevice): Promise<void> {
  const mac = createMacProvider();
  const gan: GanCubeConnection = await withChosenDevice(device, () => connectGanCube(mac.provide));
  const stateWaiters = new Set<(event: Extract<GanCubeEvent, { type: 'FACELETS' }>) => void>();

  const handleEvent = (event: GanCubeEvent) => {
    if (event.type === 'MOVE') emit({ type: 'move', move: event.move });
    if (event.type === 'FACELETS') stateWaiters.forEach(waiter => waiter(event));
    if (event.type === 'DISCONNECT') {
      connection = null;
      emit({ type: 'disconnect' });
    }
  };
  gan.events$.subscribe(handleEvent);

  connection = {
    deviceName: gan.deviceName,
    requestFacelets: () => new Promise((resolve, reject) => {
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
      gan.sendCubeCommand({ type: 'REQUEST_FACELETS' }).catch(reject);
    }),
    disconnect: async () => { await gan.disconnect(); }
  };

  try {
    await connection.requestFacelets();
    mac.remember();
  } catch (error) {
    mac.forget();
    await disconnectCube();
    throw error;
  }
}

async function connectGoCube(device: BluetoothDevice): Promise<void> {
  const gatt = await device.gatt!.connect();
  const service = await gatt.getPrimaryService(GOCUBE_SERVICE);
  const writeChrct = await service.getCharacteristic(GOCUBE_WRITE);
  const readChrct = await service.getCharacteristic(GOCUBE_READ);
  await readChrct.startNotifications();

  let lastMove: GoCubeMoveMeta | null = null;
  let movesSinceState = 0;
  let closed = false;
  const stateWaiters = new Set<(facelets: string) => void>();

  const write = (command: number) => writeChrct.writeValue(Uint8Array.of(command));

  const acceptState = (facelets: string) => {
    if (stateWaiters.size > 0) {
      stateWaiters.forEach(waiter => waiter(facelets));
      return;
    }
    if (isLegalFacelets(facelets)) emit({ type: 'facelets', facelets });
  };

  const onNotify = (event: Event) => {
    const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
    if (!value) return;
    const frame = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    for (const message of parseGoCubeFrame(frame)) {
      if (message.type === 'move') {
        lastMove = message.meta;
        emit({ type: 'move', move: message.move });
        if (++movesSinceState >= GOCUBE_REFRESH_MOVES) {
          movesSinceState = 0;
          write(GOCUBE_REQUEST_STATE).catch(() => {});
        }
      } else if (message.type === 'truncated' && lastMove) {
        lastMove = oppositeMove(lastMove);
        emit({ type: 'move', move: moveFromGoCube(lastMove.axis, lastMove.dirBit) });
      } else if (message.type === 'state') {
        movesSinceState = 0;
        acceptState(message.facelets);
      }
    }
  };

  const onDisconnect = () => {
    if (closed) return;
    closed = true;
    device.removeEventListener('gattserverdisconnected', onDisconnect);
    readChrct.removeEventListener('characteristicvaluechanged', onNotify);
    connection = null;
    emit({ type: 'disconnect' });
  };

  readChrct.addEventListener('characteristicvaluechanged', onNotify);
  device.addEventListener('gattserverdisconnected', onDisconnect);

  connection = {
    deviceName: device.name || 'Smart cube',
    requestFacelets: () => new Promise((resolve, reject) => {
      const waiter = (facelets: string) => {
        clearTimeout(timeout);
        stateWaiters.delete(waiter);
        if (isLegalFacelets(facelets)) resolve(facelets);
        else reject(new Error('The cube state is not legal'));
      };
      const timeout = setTimeout(() => {
        stateWaiters.delete(waiter);
        reject(new Error('The cube did not answer (asleep cube)'));
      }, STATE_TIMEOUT_MS);
      stateWaiters.add(waiter);
      write(GOCUBE_REQUEST_STATE).catch(reject);
    }),
    disconnect: async () => {
      closed = true;
      device.removeEventListener('gattserverdisconnected', onDisconnect);
      readChrct.removeEventListener('characteristicvaluechanged', onNotify);
      await readChrct.stopNotifications().catch(() => {});
      if (device.gatt?.connected) device.gatt.disconnect();
    }
  };

  try {
    await connection.requestFacelets();
  } catch (error) {
    await disconnectCube();
    throw error;
  }
}

/** Reads the full cube state as a Kociemba facelet string */
export function requestFacelets(): Promise<string> {
  if (!connection) return Promise.reject(new Error('The cube is not connected'));
  return connection.requestFacelets();
}

export async function connectCube(): Promise<void> {
  if (!isSmartCubeSupported()) {
    throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on localhost or HTTPS.');
  }
  if (connection) await disconnectCube();
  const device = await pickCube();
  if (isGoCubeName(device.name)) await connectGoCube(device);
  else await connectGan(device);
}

export async function disconnectCube(): Promise<void> {
  const current = connection;
  connection = null;
  await current?.disconnect();
}
