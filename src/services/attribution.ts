/**
 * First-touch campaign capture (AN-10) and GA4 campaign mapping (AN-3).
 * Persist and forward only the UTM allowlist. Never copy email, tokens, or raw query strings.
 */

export const GUEST_ATTRIBUTION_KEY = 'bld_guest_attribution';
export const CAMPAIGN_APPLIED_KEY = 'bld_campaign_applied';
export const ACTIVATION_KEY = 'bld_activation';
export const ACTIVATION_ACCOUNT_KEY = 'bld_activation_account';
export const ANALYTICS_CLIENT_ID_KEY = 'bld_analytics_client_id';
/** Measurement uses its own browser key. This file still owns first-touch and activation. */
export const MEASUREMENT_IDENTITY_NOTE = 'bld_measurement_guest_id';
export const COURSE_START_KEY = 'bld_course_start';
export const COURSE_START_TRIGGER_KEY = 'bld_course_start_trigger';

export const UTM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term'
] as const;

export type UtmKey = (typeof UTM_KEYS)[number];
export type AllowlistedUtms = Partial<Record<UtmKey, string>>;

export type GuestAttributionStatus = 'pending' | 'claim_in_progress' | 'claimed' | 'abandoned';

export interface ActivationRecord {
  sent: boolean;
  first_visit_ts: number;
  first_complete_ts?: number;
  client_id: string;
}

export interface GuestAttributionRecord {
  status: GuestAttributionStatus;
  boundUid?: string;
  utms: AllowlistedUtms;
  first_referrer: string | null;
  first_landing_path: string;
  created_at: string;
  expires_at: string;
  activation?: ActivationRecord;
}

export interface AttributionPayload {
  first_utm_source: string | null;
  first_utm_medium: string | null;
  first_utm_campaign: string | null;
  first_utm_content: string | null;
  first_utm_term: string | null;
  first_referrer: string | null;
  first_landing_path: string;
  first_touch_at: string;
  activated_at: string | null;
  first_visit_at: string | null;
  activation_client_id: string | null;
}

const UTM_VALUE = /^[A-Za-z0-9._~-]{1,100}$/;
const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const GUEST_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const GA4_CAMPAIGN_FIELDS: Record<UtmKey, string> = {
  utm_source: 'campaign_source',
  utm_medium: 'campaign_medium',
  utm_campaign: 'campaign_name',
  utm_content: 'campaign_content',
  utm_term: 'campaign_term'
};

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function memoryStore(initial: Record<string, string> = {}): KeyValueStore {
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

function browserStore(): KeyValueStore {
  return {
    getItem: key => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key, value) => {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Attribution is optional when storage is blocked.
      }
    },
    removeItem: key => {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Attribution is optional when storage is blocked.
      }
    }
  };
}

export function isValidUtmValue(value: string): boolean {
  return UTM_VALUE.test(value);
}

export function parseAllowlistedUtms(search: string | URLSearchParams): AllowlistedUtms {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search;
  const utms: AllowlistedUtms = {};
  for (const key of UTM_KEYS) {
    const raw = params.get(key);
    if (!raw) continue;
    const stripped = raw.replace(/[\u0000-\u001F\u007F]/g, '');
    if (isValidUtmValue(stripped)) utms[key] = stripped;
  }
  return utms;
}

export function sanitizePath(path: string): string {
  if (!path) return '/';
  try {
    if (path.startsWith('http://') || path.startsWith('https://')) {
      const url = new URL(path);
      return url.pathname || '/';
    }
  } catch {
    return '/';
  }
  const cut = path.split('#')[0].split('?')[0];
  return cut || '/';
}

export function pageLocation(origin: string, pathname: string): string {
  return `${origin}${sanitizePath(pathname)}`;
}

export function looksLikeIdentifier(value: string): boolean {
  return value.includes('@') || JWT_SHAPE.test(value.trim());
}

export function sanitizeReferrer(referrer: string, siteHost: string): string | null {
  if (!referrer) return null;
  if (looksLikeIdentifier(referrer)) return null;
  try {
    const url = new URL(referrer);
    if (looksLikeIdentifier(url.pathname) || looksLikeIdentifier(url.search)) return null;
    const host = siteHost.replace(/^www\./, '');
    const refHost = url.hostname.replace(/^www\./, '');
    if (refHost === host) {
      return url.pathname || '/';
    }
    return `${url.origin}${url.pathname}`;
  } catch {
    return looksLikeIdentifier(referrer) ? null : sanitizePath(referrer);
  }
}

export function readGuestAttribution(store: KeyValueStore = browserStore()): GuestAttributionRecord | null {
  const raw = store.getItem(GUEST_ATTRIBUTION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GuestAttributionRecord;
  } catch {
    return null;
  }
}

function writeGuestAttribution(record: GuestAttributionRecord, store: KeyValueStore): void {
  store.setItem(GUEST_ATTRIBUTION_KEY, JSON.stringify(record));
}

export function discardGuestAttribution(store: KeyValueStore = browserStore()): void {
  store.removeItem(GUEST_ATTRIBUTION_KEY);
}

export function isExpired(record: GuestAttributionRecord, now: number = Date.now()): boolean {
  return Date.parse(record.expires_at) <= now;
}

export function analyticsClientId(store: KeyValueStore = browserStore()): string {
  const existing = store.getItem(ANALYTICS_CLIENT_ID_KEY);
  if (existing) return existing;
  const id = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `cid_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  store.setItem(ANALYTICS_CLIENT_ID_KEY, id);
  return id;
}

export function readActivation(store: KeyValueStore = browserStore()): ActivationRecord | null {
  const raw = store.getItem(ACTIVATION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ActivationRecord;
  } catch {
    return null;
  }
}

export function writeActivation(record: ActivationRecord, store: KeyValueStore = browserStore()): void {
  store.setItem(ACTIVATION_KEY, JSON.stringify(record));
}

export function ensureActivation(store: KeyValueStore = browserStore(), now: number = Date.now()): ActivationRecord {
  const existing = readActivation(store);
  if (existing) return existing;
  const record: ActivationRecord = {
    sent: false,
    first_visit_ts: now,
    client_id: analyticsClientId(store)
  };
  writeActivation(record, store);
  return record;
}

export function captureGuestAttribution(input: {
  search: string;
  pathname: string;
  referrer: string;
  host: string;
  now?: number;
  isSignedIn?: boolean;
}, store: KeyValueStore = browserStore()): GuestAttributionRecord | null {
  if (input.isSignedIn) return readGuestAttribution(store);
  const now = input.now ?? Date.now();
  const existing = readGuestAttribution(store);
  if (existing) {
    if (existing.status === 'pending' && isExpired(existing, now)) {
      discardGuestAttribution(store);
    } else if (existing.status === 'pending' || existing.status === 'claim_in_progress') {
      return existing;
    } else {
      discardGuestAttribution(store);
    }
  }
  ensureActivation(store, now);
  const record: GuestAttributionRecord = {
    status: 'pending',
    utms: parseAllowlistedUtms(input.search),
    first_referrer: sanitizeReferrer(input.referrer, input.host),
    first_landing_path: sanitizePath(input.pathname),
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + GUEST_TTL_MS).toISOString(),
    activation: readActivation(store) ?? undefined
  };
  writeGuestAttribution(record, store);
  return record;
}

export function landingCampaignFields(search: string): Record<string, string> {
  const utms = parseAllowlistedUtms(search);
  const fields: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const value = utms[key];
    if (value) fields[GA4_CAMPAIGN_FIELDS[key]] = value;
  }
  return fields;
}

export function applyLandingCampaignToGtag(
  measurementId: string,
  search: string,
  gtag: (...args: unknown[]) => void,
  sessionStore: KeyValueStore
): void {
  if (sessionStore.getItem(CAMPAIGN_APPLIED_KEY) === '1') return;
  const fields = landingCampaignFields(search);
  gtag('config', measurementId, { send_page_view: false, ...fields });
  sessionStore.setItem(CAMPAIGN_APPLIED_KEY, '1');
}

export function firstTouchEventParams(store: KeyValueStore = browserStore()): {
  first_utm_source?: string;
  first_utm_campaign?: string;
} {
  const record = readGuestAttribution(store);
  if (!record) return {};
  return {
    ...(record.utms.utm_source ? { first_utm_source: record.utms.utm_source } : {}),
    ...(record.utms.utm_campaign ? { first_utm_campaign: record.utms.utm_campaign } : {})
  };
}

export function markClaimInProgress(uid: string, store: KeyValueStore = browserStore()): GuestAttributionRecord | null {
  const record = readGuestAttribution(store);
  if (!record || record.status === 'claimed' || record.status === 'abandoned') return null;
  if (record.status === 'claim_in_progress' && record.boundUid && record.boundUid !== uid) {
    abandonGuestAttribution(store);
    return null;
  }
  const next: GuestAttributionRecord = {
    ...record,
    status: 'claim_in_progress',
    boundUid: uid,
    activation: readActivation(store) ?? record.activation
  };
  writeGuestAttribution(next, store);
  return next;
}

export function abandonGuestAttribution(store: KeyValueStore = browserStore()): void {
  const record = readGuestAttribution(store);
  if (!record) return;
  writeGuestAttribution({ ...record, status: 'abandoned' }, store);
  discardGuestAttribution(store);
}

export function toAttributionPayload(
  record: GuestAttributionRecord,
  activation: ActivationRecord | null = record.activation ?? null
): AttributionPayload {
  return {
    first_utm_source: record.utms.utm_source ?? null,
    first_utm_medium: record.utms.utm_medium ?? null,
    first_utm_campaign: record.utms.utm_campaign ?? null,
    first_utm_content: record.utms.utm_content ?? null,
    first_utm_term: record.utms.utm_term ?? null,
    first_referrer: record.first_referrer,
    first_landing_path: record.first_landing_path,
    first_touch_at: record.created_at,
    activated_at: activation?.sent && activation.first_complete_ts
      ? new Date(activation.first_complete_ts).toISOString()
      : null,
    first_visit_at: activation ? new Date(activation.first_visit_ts).toISOString() : record.created_at,
    activation_client_id: activation?.client_id ?? null
  };
}

export function captureFromWindow(isSignedIn: boolean = false): GuestAttributionRecord | null {
  return captureGuestAttribution({
    search: window.location.search,
    pathname: window.location.pathname,
    referrer: document.referrer,
    host: window.location.hostname.replace(/^www\./, ''),
    isSignedIn
  });
}

export function markAccountActivated(store: KeyValueStore = browserStore()): void {
  store.setItem(ACTIVATION_ACCOUNT_KEY, '1');
}

export function isAccountActivated(store: KeyValueStore = browserStore()): boolean {
  return store.getItem(ACTIVATION_ACCOUNT_KEY) === '1';
}

export function clearAccountActivated(store: KeyValueStore = browserStore()): void {
  store.removeItem(ACTIVATION_ACCOUNT_KEY);
}
