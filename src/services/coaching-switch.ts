/**
 * Reversible coaching switch. Independent of mail consent and of the existing course path.
 * Missing storage keeps coaching on so a first load still works, and turning it off hides only the plan.
 */

import type { KeyValueStore } from './learning-path.js';

export const COACHING_SWITCH_KEY = 'bld_coaching_enabled';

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

export function isCoachingEnabled(store: KeyValueStore = browserStore()): boolean {
  return store.getItem(COACHING_SWITCH_KEY) !== '0';
}

export function setCoachingEnabled(enabled: boolean, store: KeyValueStore = browserStore()): void {
  store.setItem(COACHING_SWITCH_KEY, enabled ? '1' : '0');
}

export function applyCoachingQuery(search: string, store: KeyValueStore = browserStore()): void {
  const value = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('coach');
  if (value === '0' || value === 'off') setCoachingEnabled(false, store);
  if (value === '1' || value === 'on') setCoachingEnabled(true, store);
}
