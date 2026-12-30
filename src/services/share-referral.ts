/**
 * Bounded share analytics and same-tab referral credit.
 * First-touch attribution stays in attribution.ts. Query strings and secrets never enter events.
 */

import { DRILL_CONFIGS } from '../config/drill-config.js';
import { DrillType } from '../types.js';
import { isAnalyticsEnabled, trackEvent } from './analytics.js';
import { SHARE_UTM_MEDIUM, SHARE_UTM_SOURCE, parseShareCampaign, type ShareCampaign } from './native-share.js';

export const SHARE_REFERRAL_KEY = 'bld_share_referral_v1';
export const SHARE_REFERRAL_HOLD_KEY = 'bld_share_referral_hold_v1';
export const SHARE_REFERRAL_TTL_MS = 30 * 60 * 1000;

export const SHARE_EVENT_PLACEMENTS = ['footer', 'settings', 'result', 'lesson', 'history'] as const;
export const SHARE_EVENT_KINDS = ['site', 'drill', 'result'] as const;
export const SHARE_EVENT_ACTIONS = ['share', 'copy_link', 'copy_text', 'download'] as const;

export type ShareEventPlacement = (typeof SHARE_EVENT_PLACEMENTS)[number];
export type ShareEventKind = (typeof SHARE_EVENT_KINDS)[number];
export type ShareEventAction = (typeof SHARE_EVENT_ACTIONS)[number];

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ShareReferralParse {
  campaign: ShareCampaign;
  drill: DrillType | null;
}

export interface ShareReferralRecord {
  campaign: ShareCampaign;
  drill: DrillType | null;
  startedDrill: DrillType | null;
  landedAt: number;
  opened: boolean;
  started: boolean;
  completed: boolean;
}

export interface ShareEventParams {
  placement?: ShareEventPlacement;
  kind?: ShareEventKind;
  action?: ShareEventAction;
  drill?: DrillType;
  campaign?: ShareCampaign;
}

const PLACEMENTS = new Set<string>(SHARE_EVENT_PLACEMENTS);
const KINDS = new Set<string>(SHARE_EVENT_KINDS);
const ACTIONS = new Set<string>(SHARE_EVENT_ACTIONS);
const TOKEN_KEYS = ['token', 'oobCode', 'access_token', 'id_token', 'refresh_token'];

export function memoryReferralStore(initial: Record<string, string> = {}): KeyValueStore {
  const data = { ...initial };
  return {
    getItem: key => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: key => {
      delete data[key];
    }
  };
}

function browserSessionStore(): KeyValueStore {
  return {
    getItem: key => {
      try {
        return sessionStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key, value) => {
      try {
        sessionStorage.setItem(key, value);
      } catch {
        // Training continues when referral storage is unavailable.
      }
    },
    removeItem: key => {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // Training continues when referral storage is unavailable.
      }
    }
  };
}

function knownDrill(value: unknown): DrillType | null {
  if (typeof value !== 'string') return null;
  return DRILL_CONFIGS.has(value as DrillType) ? value as DrillType : null;
}

function hasToken(search: string): boolean {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (TOKEN_KEYS.some(key => params.has(key))) return true;
  const mode = params.get('mode');
  return mode === 'resetPassword' || mode === 'verifyEmail' || mode === 'recoverEmail';
}

export function parseShareReferral(search: string): ShareReferralParse | null {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (params.get('utm_source') !== SHARE_UTM_SOURCE) return null;
  if (params.get('utm_medium') !== SHARE_UTM_MEDIUM) return null;
  const campaign = parseShareCampaign(params.get('utm_campaign'));
  if (!campaign) return null;
  return {
    campaign,
    drill: campaign === 'drill' ? knownDrill(params.get('drill')) : null
  };
}

export function sanitizeShareEventParams(input: Record<string, unknown>): ShareEventParams {
  const cleaned: ShareEventParams = {};
  if (typeof input.placement === 'string' && PLACEMENTS.has(input.placement)) {
    cleaned.placement = input.placement as ShareEventPlacement;
  }
  if (typeof input.kind === 'string' && KINDS.has(input.kind)) {
    cleaned.kind = input.kind as ShareEventKind;
  }
  if (typeof input.action === 'string' && ACTIONS.has(input.action)) {
    cleaned.action = input.action as ShareEventAction;
  }
  const drill = knownDrill(input.drill);
  if (drill) cleaned.drill = drill;
  const campaign = parseShareCampaign(input.campaign);
  if (campaign) cleaned.campaign = campaign;
  return cleaned;
}

function readRecord(store: KeyValueStore): ShareReferralRecord | null {
  try {
    const raw = store.getItem(SHARE_REFERRAL_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ShareReferralRecord;
  } catch {
    return null;
  }
}

function normalizeSearch(search: string): string {
  return search.startsWith('?') ? search : search ? `?${search}` : '';
}

function readHold(store: KeyValueStore): string | null {
  try {
    return store.getItem(SHARE_REFERRAL_HOLD_KEY);
  } catch {
    return null;
  }
}

function writeHold(value: string | null, store: KeyValueStore): void {
  try {
    if (value === null) store.removeItem(SHARE_REFERRAL_HOLD_KEY);
    else store.setItem(SHARE_REFERRAL_HOLD_KEY, value);
  } catch {
    // Training continues when referral storage is unavailable.
  }
}

function writeRecord(record: ShareReferralRecord, store: KeyValueStore): void {
  try {
    store.setItem(SHARE_REFERRAL_KEY, JSON.stringify(record));
  } catch {
    // Training continues when referral storage is unavailable.
  }
}

function isExpired(record: ShareReferralRecord, now: number): boolean {
  return now - record.landedAt > SHARE_REFERRAL_TTL_MS;
}

function emit(name: string, params: ShareEventParams): void {
  if (!isAnalyticsEnabled()) return;
  const cleaned = sanitizeShareEventParams(params as Record<string, unknown>);
  trackEvent(name, cleaned as Record<string, unknown>);
}

export function clearShareReferral(
  store: KeyValueStore = browserSessionStore(),
  holdSearch: string | null = null
): void {
  try {
    store.removeItem(SHARE_REFERRAL_KEY);
  } catch {
    // Training continues when referral storage is unavailable.
  }
  if (holdSearch !== null) writeHold(normalizeSearch(holdSearch), store);
}

export function observeShareReferral(input: {
  search: string;
  pathname: string;
  now?: number;
}, store: KeyValueStore = browserSessionStore()): ShareReferralRecord | null {
  if (hasToken(input.search)) return readRecord(store);
  const parsed = parseShareReferral(input.search);
  const now = input.now ?? Date.now();
  const existing = readRecord(store);
  if (existing && !isExpired(existing, now)) return existing;
  const held = readHold(store);
  if (held !== null) {
    if (parsed && normalizeSearch(input.search) === held) return null;
    writeHold(null, store);
  }
  if (!parsed) {
    if (existing && isExpired(existing, now)) clearShareReferral(store);
    return existing && !isExpired(existing, now) ? existing : null;
  }
  const record: ShareReferralRecord = {
    campaign: parsed.campaign,
    drill: parsed.drill,
    startedDrill: null,
    landedAt: now,
    opened: true,
    started: false,
    completed: false
  };
  writeRecord(record, store);
  emit('shared_link_opened', {
    campaign: record.campaign,
    ...(record.drill ? { drill: record.drill } : {})
  });
  return record;
}

export function observeShareReferralFromWindow(): ShareReferralRecord | null {
  return observeShareReferral({
    search: window.location.search,
    pathname: window.location.pathname
  });
}

export function noteReferredDrillStarted(
  drill: DrillType,
  store: KeyValueStore = browserSessionStore(),
  now: number = Date.now()
): void {
  const record = readRecord(store);
  if (!record || isExpired(record, now) || record.started) return;
  if (record.drill && record.drill !== drill) return;
  if (!knownDrill(drill)) return;
  const next: ShareReferralRecord = { ...record, started: true, startedDrill: drill };
  writeRecord(next, store);
  emit('referred_drill_started', { drill, campaign: record.campaign });
}

export function noteReferredDrillCompleted(
  drill: DrillType,
  store: KeyValueStore = browserSessionStore(),
  now: number = Date.now()
): void {
  const record = readRecord(store);
  if (!record || isExpired(record, now) || !record.started || record.completed) return;
  if (record.startedDrill && record.startedDrill !== drill) return;
  if (record.drill && record.drill !== drill) return;
  if (!knownDrill(drill)) return;
  writeRecord({ ...record, completed: true }, store);
  emit('referred_drill_completed', { drill, campaign: record.campaign });
}

export function trackProductFeedbackOpened(placement: ShareEventPlacement): void {
  emit('product_feedback_opened', { placement });
}

export function trackShareOpened(input: ShareEventParams): void {
  emit('share_opened', input);
}

export function trackShareAction(input: ShareEventParams): void {
  emit('share_action', input);
}
