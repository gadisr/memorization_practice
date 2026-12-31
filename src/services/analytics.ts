/**
 * Google Analytics 4 wrapper: page views, campaign fields, and training events.
 */

import { DrillType } from '../types.js';
import { localDateString, observeTimeZone } from '../utils/local-date.js';
import {
  ACTIVATION_ACCOUNT_KEY,
  applyLandingCampaignToGtag,
  COURSE_START_KEY,
  COURSE_START_TRIGGER_KEY,
  ensureActivation,
  pageLocation,
  readActivation,
  sanitizePath,
  writeActivation
} from './attribution.js';
import {
  recordMeasurementFromActivity,
  recordVisit,
  setMeasurementPermitted
} from './measurement.js';
import {
  canDispatchRealTelemetry,
  canLoadRealTelemetryScript,
  isLocalAnalyticsHost as isLocalHost
} from './telemetry-policy.js';

declare global {
  interface Window {
    dataLayer: unknown[];
    gtag: (...args: unknown[]) => void;
  }
}

export const GA4_MEASUREMENT_ID = 'G-0S54NJRN55';

export function isLocalAnalyticsHost(hostname: string = window.location.hostname): boolean {
  return isLocalHost(hostname);
}

export interface AnalyticsCollectorEvent {
  name: string;
  parameters: Record<string, unknown>;
}

type AnalyticsCollector = (event: AnalyticsCollectorEvent) => void;

let analyticsCollector: AnalyticsCollector | null = null;

/** Fixture-only collector. Production pages never inject this. */
export function setAnalyticsCollector(collector: AnalyticsCollector | null): void {
  analyticsCollector = collector;
}

/** AN-5: send the full Firebase UID. Tests may flip this to exercise the disabled branch. */
let sendGa4UserId = true;

export function isGa4UserIdEnabled(): boolean {
  return sendGa4UserId;
}

export function setGa4UserIdEnabled(enabled: boolean): void {
  sendGa4UserId = enabled;
}

let isInitialized = false;
let isEnabled = true;

export function resetAnalyticsInitialization(): void {
  isInitialized = false;
}

function ensureGtagStub(): void {
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    function gtag(...args: unknown[]): void {
      window.dataLayer.push(args);
    }
    window.gtag = gtag;
  }
}

function canUseLocalMock(): boolean {
  return isLocalAnalyticsHost() || analyticsCollector !== null;
}

function canEmitAnalytics(): boolean {
  if (!isEnabled || !isInitialized) return false;
  if (analyticsCollector) return true;
  if (isLocalAnalyticsHost()) return typeof window.gtag === 'function';
  return canDispatchRealTelemetry() && typeof window.gtag === 'function';
}

function emitGtag(kind: string, name: string, parameters?: Record<string, unknown>): void {
  if (analyticsCollector && kind === 'event') {
    analyticsCollector({ name, parameters: parameters || {} });
    return;
  }
  if (typeof window.gtag !== 'function') return;
  if (parameters) window.gtag(kind, name, parameters);
  else window.gtag(kind, name);
}

export function initializeAnalytics(measurementId: string): void {
  if (isInitialized || !measurementId) {
    return;
  }

  ensureGtagStub();

  if (canUseLocalMock()) {
    isInitialized = true;
    recordVisit();
    return;
  }

  if (!canLoadRealTelemetryScript()) {
    return;
  }

  const alreadyBootstrapped = document.querySelector(
    `script[src*="googletagmanager.com/gtag/js?id=${measurementId}"]`
  );
  if (!alreadyBootstrapped) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
    document.head.appendChild(script);
    window.gtag('js', new Date());
    window.gtag('config', measurementId, {
      send_page_view: false
    });
  }

  isInitialized = true;
  recordVisit();
}

export function isAnalyticsEnabled(): boolean {
  return canEmitAnalytics();
}

export function setAnalyticsEnabled(enabled: boolean): void {
  isEnabled = enabled;
  setMeasurementPermitted(enabled);
}

export function applySessionCampaign(measurementId: string = GA4_MEASUREMENT_ID): void {
  if (typeof window.gtag !== 'function') return;
  if (!isLocalAnalyticsHost() && !analyticsCollector && !canDispatchRealTelemetry()) return;
  try {
    applyLandingCampaignToGtag(
      measurementId,
      window.location.search,
      analyticsCollector
        ? ((...args: unknown[]) => {
          if (args[0] === 'event' && typeof args[1] === 'string') {
            analyticsCollector?.({
              name: args[1],
              parameters: (args[2] as Record<string, unknown>) || {}
            });
          }
        })
        : window.gtag,
      window.sessionStorage
    );
  } catch {
    // Campaign tagging is optional when storage is blocked.
  }
}

export function trackPageView(path: string, title?: string): void {
  if (!isAnalyticsEnabled()) {
    return;
  }

  const pagePath = sanitizePath(path);
  emitGtag('event', 'page_view', {
    page_path: pagePath,
    page_title: title || document.title,
    page_location: pageLocation(window.location.origin, pagePath)
  });
}

export function trackEvent(eventName: string, parameters?: Record<string, unknown>): void {
  if (!isAnalyticsEnabled()) {
    return;
  }

  emitGtag('event', eventName, parameters || {});
}

export function setUserProperty(name: string, value: string): void {
  if (!isAnalyticsEnabled()) {
    return;
  }

  window.gtag('set', 'user_properties', {
    [name]: value
  });
}

export function setUserId(userId: string | null): void {
  if (!isAnalyticsEnabled()) {
    return;
  }

  if (!sendGa4UserId) {
    return;
  }

  window.gtag('set', 'user_id', userId);
}

export type DrillFamily = 'notation' | 'memorization' | 'tracing' | 'smart_cube';

export function drillFamilyFor(drillType: DrillType): DrillFamily {
  switch (drillType) {
    case DrillType.EDGE_NOTATION_DRILL:
    case DrillType.CORNER_NOTATION_DRILL:
      return 'notation';
    case DrillType.EDGE_TRACING_DRILL:
    case DrillType.CORNER_TRACING_DRILL:
      return 'tracing';
    case DrillType.ALGORITHM_DRILL:
    case DrillType.LETTER_EXECUTION:
    case DrillType.BLIND_SEQUENCE:
      return 'smart_cube';
    case DrillType.FLASH_PAIRS:
    case DrillType.EDGE_MEMORIZATION:
    case DrillType.CORNER_MEMORIZATION:
      return 'memorization';
    default: {
      const unexpected: never = drillType;
      throw new Error(`Unknown drill type: ${unexpected}`);
    }
  }
}

export function destinationPath(href: string, origin: string = 'https://blindfoldcubing.com'): string {
  try {
    const url = new URL(href, origin);
    return url.pathname;
  } catch {
    return sanitizePath(href);
  }
}

export function bindCtaClicks(root: ParentNode = document): void {
  root.addEventListener('click', event => {
    const target = event.target as HTMLElement | null;
    const link = target?.closest<HTMLElement>('[data-cta-id]');
    if (!link) return;
    const ctaId = link.getAttribute('data-cta-id');
    const placement = link.getAttribute('data-cta-placement');
    if (!ctaId || !placement) return;
    const href = (link as HTMLAnchorElement).href || link.getAttribute('href') || '';
    trackEvent('cta_click', {
      cta_id: ctaId,
      placement,
      destination: destinationPath(href, window.location.origin)
    });
  });
}

export function trackCtaClick(ctaId: string, placement: string, destination: string): void {
  trackEvent('cta_click', {
    cta_id: ctaId,
    placement,
    destination: sanitizePath(destination)
  });
}

export function rememberCourseStartTrigger(trigger: 'home_cta' | 'course_map'): void {
  sessionStorage.setItem(COURSE_START_TRIGGER_KEY, trigger);
}

export function trackCourseStartIfNeeded(identity: string): void {
  const key = `${COURSE_START_KEY}:${identity}`;
  if (localStorage.getItem(key) === '1') return;
  const stored = sessionStorage.getItem(COURSE_START_TRIGGER_KEY);
  const trigger = stored === 'home_cta' || stored === 'course_map' ? stored : 'direct';
  trackEvent('course_start', { trigger });
  localStorage.setItem(key, '1');
  sessionStorage.removeItem(COURSE_START_TRIGGER_KEY);
}

export function trackCourseSkip(fromLesson: number, toPath: string): void {
  trackEvent('course_skip', {
    from_lesson: fromLesson,
    to_path: sanitizePath(toPath)
  });
}

export function trackTrainingSessionComplete(
  drillType: DrillType,
  extra: Record<string, unknown> = {},
  signedIn: boolean = false
): void {
  const activityId = typeof extra.activity_id === 'string' ? extra.activity_id : undefined;
  const ga4Extra = { ...extra };
  delete ga4Extra.activity_id;
  trackEvent('training_session_complete', {
    drill_type: drillType,
    drill_family: drillFamilyFor(drillType),
    account_state: signedIn ? 'signed_in' : 'guest',
    ...ga4Extra
  });
  if (activityId) {
    const zone = observeTimeZone();
    const now = new Date();
    recordMeasurementFromActivity(
      extra.is_correction === true
        ? {
          version: 1, id: activityId, kind: 'correction', drillType,
          occurredAt: now.toISOString(), timeZone: zone.timeZone,
          isTimeZoneFallback: zone.isFallback, localDate: localDateString(now, zone.timeZone)
        }
        : {
          version: 1, id: activityId, kind: 'drill', drillType, outcome: 'graded',
          occurredAt: now.toISOString(), timeZone: zone.timeZone,
          isTimeZoneFallback: zone.isFallback, localDate: localDateString(now, zone.timeZone)
        },
      signedIn ? 'account' : null
    );
  }
  // Repeating missed items is not a first completed set
  if (extra.is_correction !== true) maybeActivateLearner(drillType, signedIn);
}

function maybeActivateLearner(drillType: DrillType, signedIn: boolean): void {
  if (signedIn) {
    if (localStorage.getItem(ACTIVATION_ACCOUNT_KEY) === '1') return;
    const guest = readActivation();
    if (guest?.sent) {
      localStorage.setItem(ACTIVATION_ACCOUNT_KEY, '1');
      return;
    }
    localStorage.setItem(ACTIVATION_ACCOUNT_KEY, '1');
  } else {
    const activation = ensureActivation();
    if (activation.sent) return;
    activation.sent = true;
    activation.first_complete_ts = Date.now();
    writeActivation(activation);
  }

  const activation = ensureActivation();
  const days = Math.max(
    0,
    Math.floor((Date.now() - activation.first_visit_ts) / 86_400_000)
  );
  trackEvent('activated_learner', {
    drill_type: drillType,
    days_since_first_visit: days
  });
}
