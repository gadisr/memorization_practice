/**
 * Default-deny gate for real telemetry. Production HTTPS apex and www may send
 * when existing preferences allow it. Local, IP, preview, staging, test,
 * opt-out and internal QA stay blocked before script load or dispatch.
 */

export const INTERNAL_TRAFFIC_KEY = 'bld_internal_traffic';
export const ANALYTICS_OPT_OUT_KEY = 'bld_measurement_opt_out';
export const PRODUCTION_TELEMETRY_HOSTS = ['blindfoldcubing.com', 'www.blindfoldcubing.com'] as const;

export interface TelemetryLocation {
  protocol: string;
  hostname: string;
}

export interface FirstPartyFlushContext extends TelemetryLocation {
  apiBaseUrl: string;
}

function browserLocation(): TelemetryLocation {
  if (typeof window === 'undefined') return { protocol: '', hostname: '' };
  return { protocol: window.location.protocol, hostname: window.location.hostname };
}

function readStored(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Practice continues when storage is blocked.
  }
}

export function isLocalAnalyticsHost(hostname: string = browserLocation().hostname): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

export function isIpHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true;
  return host.includes(':');
}

export function isBlockedTelemetryHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return true;
  if (isLocalAnalyticsHost(host) || host === '::1' || host === '[::1]' || host === '0.0.0.0') return true;
  if (host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (isIpHostname(host)) return true;
  if (/(^|\.)(preview|staging|test)(\.|$)/.test(host)) return true;
  return !(PRODUCTION_TELEMETRY_HOSTS as readonly string[]).includes(host);
}

export function isProductionHttpsHost(location: TelemetryLocation = browserLocation()): boolean {
  return location.protocol === 'https:' && !isBlockedTelemetryHostname(location.hostname);
}

export function isAnalyticsOptedOut(): boolean {
  return readStored(ANALYTICS_OPT_OUT_KEY) === '1';
}

export function isInternalTraffic(): boolean {
  return readStored(INTERNAL_TRAFFIC_KEY) === '1';
}

export function setInternalTraffic(enabled: boolean): void {
  writeStored(INTERNAL_TRAFFIC_KEY, enabled ? '1' : null);
}

/** Inbound campaign or QA-looking query values must not become a persistent opt-out. */
export function applyInternalTrafficSearch(_search: string): void {
  return;
}

export function canLoadRealTelemetryScript(location: TelemetryLocation = browserLocation()): boolean {
  if (!isProductionHttpsHost(location)) return false;
  if (isAnalyticsOptedOut() || isInternalTraffic()) return false;
  return true;
}

export function canDispatchRealTelemetry(location: TelemetryLocation = browserLocation()): boolean {
  return canLoadRealTelemetryScript(location);
}

function isAbsoluteProductionApi(apiBaseUrl: string): boolean {
  try {
    const url = new URL(apiBaseUrl);
    return url.hostname === 'blindfoldcubing.com' || url.hostname === 'www.blindfoldcubing.com';
  } catch {
    return false;
  }
}

export function canReachFirstPartyApi(context: FirstPartyFlushContext): boolean {
  if (isAbsoluteProductionApi(context.apiBaseUrl) && !isProductionHttpsHost(context)) return false;
  return true;
}

export function canFlushFirstPartyTelemetry(context: FirstPartyFlushContext): boolean {
  if (isAnalyticsOptedOut() || isInternalTraffic()) return false;
  return canReachFirstPartyApi(context);
}
