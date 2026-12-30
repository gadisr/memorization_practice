/**
 * Reversible fresh-home variants. Default stays course-first.
 * Preview never persists assignment. Split assignment is owner-scoped.
 */

import { ACTIVE_ACCOUNT_KEY, type KeyValueStore } from './learning-path.js';
import { DrillType } from '../types.js';

export type HomeVariant = 'control' | 'treatment';
export type HomeVariantConfig = HomeVariant | 'split';

export const HOME_VARIANT_CONFIG_KEY = 'bld_home_variant_config_v1';
export const HOME_VARIANT_ASSIGNMENT_PREFIX = 'bld_home_variant_assignment_v1:';
export const HOME_VARIANT_SEED_PREFIX = 'bld_home_variant_seed_v1:';
export const HOME_EXPOSURE_PREFIX = 'bld_home_exposure_v1:';
export const FIVE_STICKER_INTRO_KEY = 'bld_five_sticker_intro';
export const FIVE_STICKER_COUNT = 5;
export const FIVE_STICKER_HREF = '/drill?drill=' + DrillType.EDGE_NOTATION_DRILL + '&count=5';
export const LEARN_METHOD_HREF = '/intro.html';

function browserStore(): KeyValueStore {
  return {
    getItem: key => {
      try { return localStorage.getItem(key); } catch { return null; }
    },
    setItem: (key, value) => {
      try { localStorage.setItem(key, value); } catch { /* the course path still works */ }
    }
  };
}

function ownerKey(owner: string | null | undefined, store: KeyValueStore): string {
  if (owner) return owner;
  try {
    return store.getItem(ACTIVE_ACCOUNT_KEY) || 'guest';
  } catch {
    return 'guest';
  }
}

function paramsFrom(search: string): URLSearchParams {
  return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
}

function isVariant(value: string | null): value is HomeVariant {
  return value === 'control' || value === 'treatment';
}

function isConfig(value: string | null): value is HomeVariantConfig {
  return isVariant(value) || value === 'split';
}

export function readHomePreview(search: string): HomeVariant | null {
  const value = paramsFrom(search).get('home_preview');
  return isVariant(value) ? value : null;
}

export function configuredHomeVariant(store: KeyValueStore = browserStore()): HomeVariantConfig {
  try {
    const value = store.getItem(HOME_VARIANT_CONFIG_KEY);
    return isConfig(value) ? value : 'control';
  } catch {
    return 'control';
  }
}

export function setHomeVariantConfig(config: HomeVariantConfig, store: KeyValueStore = browserStore()): void {
  try { store.setItem(HOME_VARIANT_CONFIG_KEY, config); } catch { /* keep the in-memory default */ }
}

export function applyHomeVariantQuery(search: string, store: KeyValueStore = browserStore()): void {
  const value = paramsFrom(search).get('home_config');
  if (isConfig(value)) setHomeVariantConfig(value, store);
}

export function isEligibleHomeVisitor(input: { returning: boolean; storageBlocked: boolean }): boolean {
  return !input.returning && !input.storageBlocked;
}

export function storedHomeAssignment(owner: string | null, store: KeyValueStore = browserStore()): HomeVariant | null {
  try {
    const value = store.getItem(HOME_VARIANT_ASSIGNMENT_PREFIX + ownerKey(owner, store));
    return isVariant(value) ? value : null;
  } catch {
    return null;
  }
}

function splitSeed(owner: string | null, store: KeyValueStore): string {
  const key = HOME_VARIANT_SEED_PREFIX + ownerKey(owner, store);
  try {
    const existing = store.getItem(key);
    if (existing) return existing;
    const seed = ownerKey(owner, store) + ':' + Math.random().toString(36).slice(2, 10);
    store.setItem(key, seed);
    return seed;
  } catch {
    return ownerKey(owner, store);
  }
}

export function assignSplitVariant(seed: string): HomeVariant {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 2 === 0 ? 'control' : 'treatment';
}

function persistAssignment(owner: string | null, variant: HomeVariant, store: KeyValueStore): void {
  try { store.setItem(HOME_VARIANT_ASSIGNMENT_PREFIX + ownerKey(owner, store), variant); } catch { /* practice continues */ }
}

export function resolveHomeVariant(
  input: { returning: boolean; search: string; owner: string | null; storageBlocked: boolean },
  store: KeyValueStore = browserStore()
): HomeVariant | null {
  if (input.returning) return null;
  if (input.storageBlocked) return 'control';
  const preview = readHomePreview(input.search);
  if (preview) return preview;
  const config = configuredHomeVariant(store);
  switch (config) {
    case 'control':
      return 'control';
    case 'treatment':
      return 'treatment';
    case 'split': {
      const existing = storedHomeAssignment(input.owner, store);
      if (existing) return existing;
      const assigned = assignSplitVariant(splitSeed(input.owner, store));
      persistAssignment(input.owner, assigned, store);
      return assigned;
    }
    default: {
      const unexpected: never = config;
      return unexpected;
    }
  }
}

export function firstHomeExposure(owner: string | null, store: KeyValueStore = browserStore()): HomeVariant | null {
  try {
    const value = store.getItem(HOME_EXPOSURE_PREFIX + ownerKey(owner, store));
    return isVariant(value) ? value : null;
  } catch {
    return null;
  }
}

export function rememberFirstHomeExposure(
  variant: HomeVariant,
  owner: string | null,
  store: KeyValueStore = browserStore()
): HomeVariant {
  const existing = firstHomeExposure(owner, store);
  if (existing) return existing;
  try { store.setItem(HOME_EXPOSURE_PREFIX + ownerKey(owner, store), variant); } catch { /* keep going */ }
  return variant;
}

export const SPEFFZ_HINT_RULE =
  'Each sticker has a letter. On an edge, the two colors are two different letters: the highlighted color is the sticker you are naming. Edges use lowercase letters (A–X as a–x). Corners use uppercase letters.';

export function fiveStickerIntroCopy(example: {
  colors: [string, string] | string[];
  letter: string;
  highlighted: string;
}): { orientation: string; example: string; hint: string } {
  const other = example.colors.find(color => color !== example.highlighted) ?? example.colors[1] ?? '';
  return {
    orientation: 'Keep the same cube orientation and name only the highlighted sticker.',
    example: `Example: a ${example.highlighted}–${other} edge with ${example.highlighted} highlighted is ${example.letter}.`,
    hint: SPEFFZ_HINT_RULE
  };
}

export function markFiveStickerIntro(active: boolean): void {
  try {
    if (active) sessionStorage.setItem(FIVE_STICKER_INTRO_KEY, '1');
    else sessionStorage.removeItem(FIVE_STICKER_INTRO_KEY);
  } catch {
    // Session storage is optional
  }
}

export function fiveStickerIntroActive(): boolean {
  try { return sessionStorage.getItem(FIVE_STICKER_INTRO_KEY) === '1'; } catch { return false; }
}

export function shouldKeepFiveStickerIntro(input: {
  startingRecommendedPractice: boolean;
  introActive: boolean;
  landingStart: string | null;
}): boolean {
  if (input.landingStart === FIVE_STICKER_HREF) return true;
  return input.startingRecommendedPractice && input.introActive;
}
