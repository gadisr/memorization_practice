// Pure helpers for validating a GAN smart cube's protocol

export type GanProtocol = 'Gen2' | 'Gen3' | 'Gen4';

const PROTOCOL_BY_SERVICE: Record<string, GanProtocol> = {
  '6e400001-b5a3-f393-e0a9-e50e24dc4179': 'Gen2',
  '8653000a-43e6-47b7-9cb0-5fc21d4ae340': 'Gen3',
  '00000010-0000-fff7-fff6-fff5fff4fff0': 'Gen4'
};

export function identifyProtocol(serviceUuids: string[]): { protocol: GanProtocol; serviceUuid: string } | null {
  for (const uuid of serviceUuids) {
    const serviceUuid = uuid.toLowerCase();
    const protocol = PROTOCOL_BY_SERVICE[serviceUuid];
    if (protocol) return { protocol, serviceUuid };
  }
  return null;
}

/** GAN device names can end with part of the MAC address */
export function redactDeviceName(name: string): string {
  return name.replace(/[-_ ]?[0-9A-F]{4}$/i, '');
}

export interface CubieState {
  CP: number[];
  CO: number[];
  EP: number[];
  EO: number[];
}

function isPermutation(values: number[], size: number): boolean {
  return values.length === size && new Set(values).size === size && values.every(v => v >= 0 && v < size);
}

function parity(permutation: number[]): number {
  let inversions = 0;
  permutation.forEach((value, i) => {
    inversions += permutation.slice(i + 1).filter(later => later < value).length;
  });
  return inversions % 2;
}

/** A wrong MAC address decrypts to garbage, which fails these checks */
export function isLegalCubeState({ CP, CO, EP, EO }: CubieState): boolean {
  const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
  return isPermutation(CP, 8)
    && isPermutation(EP, 12)
    && CO.length === 8 && CO.every(v => v >= 0 && v < 3) && sum(CO) % 3 === 0
    && EO.length === 12 && EO.every(v => v === 0 || v === 1) && sum(EO) % 2 === 0
    && parity(CP) === parity(EP);
}

/** One thing the user is asked to do, with every move list the cube may report for it */
export interface TurnRequest {
  label: string;
  accepted: string[][];
}

export const SINGLE_TURNS: TurnRequest[] = ['U', 'R', 'F', 'D', 'L', 'B', "U'", "R'", "F'", "D'", "L'", "B'"]
  .map(move => ({ label: move, accepted: [[move]] }));

// GAN cubes report turns relative to the centers, so wide and slice moves arrive as face turns.
// Each wide/slice move is undone right after, which puts the centers back.
export const SPECIAL_TURNS: TurnRequest[] = [
  { label: 'R2', accepted: [['R', 'R'], ["R'", "R'"]] },
  { label: 'Lw (two left layers)', accepted: [['R']] },
  { label: "Lw' (undo)", accepted: [["R'"]] },
  { label: 'M (middle slice, same direction as L)', accepted: [['R', "L'"], ["L'", 'R']] },
  { label: "M' (undo)", accepted: [["R'", 'L'], ['L', "R'"]] }
];

export interface TurnProgress {
  completed: number;
  isDone: boolean;
  error: string | null;
}

export function checkTurns(requests: TurnRequest[], moves: string[]): TurnProgress {
  let position = 0;
  for (let completed = 0; completed < requests.length; completed++) {
    const { label, accepted } = requests[completed];
    const rest = moves.slice(position);
    const match = accepted.find(option => option.every((move, i) => rest[i] === move));
    if (match) {
      position += match.length;
      continue;
    }
    const isStillPossible = accepted.some(option => rest.every((move, i) => option[i] === move));
    return {
      completed,
      isDone: false,
      error: isStillPossible ? null : `Asked for ${label}, the cube reported ${rest.join(' ')}`
    };
  }
  return { completed: requests.length, isDone: true, error: null };
}

/** Number of places where move serial numbers (0-255, wrapping) are not consecutive */
export function countSerialGaps(serials: number[]): number {
  return serials.filter((serial, i) => i > 0 && ((serial - serials[i - 1]) & 0xff) !== 1).length;
}
