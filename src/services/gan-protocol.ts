// Sanity check for the cube state a smart cube reports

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
