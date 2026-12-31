/**
 * Validated drill counts from a URL or plan. Unsupported values fall back to the drill default.
 */

import { DrillType } from '../types.js';
import { getDrillConfig, isSmartCubeDrill } from '../config/drill-config.js';
import { validatePairCount } from '../utils/validators.js';

export function defaultDrillCount(drillType: DrillType): number {
  return getDrillConfig(drillType)?.defaultPairCount ?? 8;
}

/** Notation accepts 1–23 as a short set, or 24 for the full untimed set. Pair drills accept 1–50. */
export function validatedDrillCount(drillType: DrillType, raw: string | number | null | undefined): number {
  const fallback = defaultDrillCount(drillType);
  const count = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(count)) return fallback;

  if (drillType === DrillType.EDGE_NOTATION_DRILL || drillType === DrillType.CORNER_NOTATION_DRILL) {
    return count > 0 && count <= 24 ? count : fallback;
  }

  if (isSmartCubeDrill(drillType) || drillType === DrillType.EDGE_TRACING_DRILL || drillType === DrillType.CORNER_TRACING_DRILL) {
    return count === fallback ? count : (validatePairCount(count, drillType).valid ? count : fallback);
  }

  return validatePairCount(count, drillType).valid ? count : fallback;
}

export function drillCountFromSearch(search: string, drillType: DrillType): number {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return validatedDrillCount(drillType, params.get('count'));
}
