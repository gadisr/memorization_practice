/**
 * Public share payloads for BlindfoldCubing.
 * URLs use the canonical HTTPS origin and a fixed UTM allowlist. Never copy the current address.
 */

import { DRILL_CONFIGS, getDrillConfig } from '../config/drill-config.js';
import { drillHref } from './drill-catalog.js';
import { validatedDrillCount } from './drill-count.js';
import { formatDrillName } from '../utils/drill-name-formatter.js';
import { DrillType } from '../types.js';

export const PUBLIC_SITE_ORIGIN = 'https://blindfoldcubing.com';
export const SHARE_UTM_SOURCE = 'blindfoldcubing';
export const SHARE_UTM_MEDIUM = 'share';
export const SITE_SHARE_TEXT = 'Learn to solve a Rubik\'s cube blindfolded with BlindfoldCubing. Free 10-lesson course and practice drills.';

export type ShareCampaign = 'site' | 'drill';
export type ShareKind = 'site' | 'drill';

export interface SharePayload {
  kind: ShareKind;
  campaign: ShareCampaign;
  title: string;
  text: string;
  url: string;
  drill?: DrillType;
}

export interface DrillShareInput {
  drill?: unknown;
  count?: unknown;
  scramble?: unknown;
  notes?: unknown;
  sessionId?: unknown;
  review?: unknown;
  activity?: unknown;
}

const TOKEN_KEYS = ['token', 'oobCode', 'access_token', 'id_token', 'refresh_token'];
const EXCLUDED_PATHS = new Set([
  '/login.html',
  '/login',
  '/register.html',
  '/register',
  '/reset-password.html',
  '/reset-password',
  '/unsubscribe.html',
  '/unsubscribe',
  '/404.html'
]);

export function parseShareCampaign(value: unknown): ShareCampaign | null {
  if (value === 'site' || value === 'drill') return value;
  return null;
}

export function isExcludedShareUrl(pathname: string, search: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (EXCLUDED_PATHS.has(path) || EXCLUDED_PATHS.has(pathname)) return true;
  if (path === '/missing-page') return true;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (TOKEN_KEYS.some(key => params.has(key))) return true;
  const mode = params.get('mode');
  if (mode === 'resetPassword' || mode === 'verifyEmail' || mode === 'recoverEmail') return true;
  return false;
}

function knownDrill(value: unknown): DrillType | null {
  if (typeof value !== 'string') return null;
  return DRILL_CONFIGS.has(value as DrillType) ? value as DrillType : null;
}

function applyShareUtms(url: URL, campaign: ShareCampaign): void {
  url.searchParams.set('utm_source', SHARE_UTM_SOURCE);
  url.searchParams.set('utm_medium', SHARE_UTM_MEDIUM);
  url.searchParams.set('utm_campaign', campaign);
}

function countFromInput(drill: DrillType, raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  return validatedDrillCount(drill, raw as string | number);
}

function drillShareText(drill: DrillType): string {
  const name = formatDrillName(drill);
  const cubeNote = drill === DrillType.ALGORITHM_DRILL || drill === DrillType.LETTER_EXECUTION || drill === DrillType.BLIND_SEQUENCE
    ? ' A Bluetooth smart cube is required after you start.'
    : '';
  return `Try a ${name} practice set on BlindfoldCubing. Same kind of exercise, with new items each time.${cubeNote}`;
}

function publicUrl(pathname: string, params: URLSearchParams, campaign: ShareCampaign): string {
  const url = new URL(pathname, PUBLIC_SITE_ORIGIN);
  for (const [key, value] of params) url.searchParams.set(key, value);
  applyShareUtms(url, campaign);
  return url.toString();
}

export function buildSiteShare(): SharePayload {
  const url = publicUrl('/', new URLSearchParams(), 'site');
  return {
    kind: 'site',
    campaign: 'site',
    title: 'BlindfoldCubing',
    text: `${SITE_SHARE_TEXT} ${url}`,
    url
  };
}

export function buildDrillShare(input: DrillShareInput = {}): SharePayload {
  const drill = knownDrill(input.drill);
  if (!drill || !getDrillConfig(drill)) return buildCatalogShare();
  const params = new URLSearchParams({ drill });
  const count = countFromInput(drill, input.count);
  if (count !== null) params.set('count', String(count));
  const url = publicUrl(drillHref(drill).split('?')[0] || '/drill', params, 'drill');
  return {
    kind: 'drill',
    campaign: 'drill',
    title: `${formatDrillName(drill)} practice`,
    text: `${drillShareText(drill)} ${url}`,
    url,
    drill
  };
}

export function buildCatalogShare(): SharePayload {
  const url = publicUrl('/drill', new URLSearchParams(), 'drill');
  return {
    kind: 'drill',
    campaign: 'drill',
    title: 'BlindfoldCubing practice',
    text: `Try a practice drill on BlindfoldCubing. Same kind of exercise, with new items each time. ${url}`,
    url
  };
}

export function buildShareFromSearch(pathname: string, search: string): SharePayload {
  const path = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (path !== '/drill') return buildSiteShare();

  const review = params.get('review');
  if (review === 'edge') return buildDrillShare({ drill: DrillType.EDGE_NOTATION_DRILL });
  if (review === 'corner') return buildDrillShare({ drill: DrillType.CORNER_NOTATION_DRILL });

  const activity = params.get('activity');
  if (activity) return buildCatalogShare();

  const drill = knownDrill(params.get('drill'));
  if (!drill) return buildCatalogShare();
  return buildDrillShare({
    drill,
    count: params.has('count') ? params.get('count') : undefined
  });
}

export function sharePayloadForKind(kind: ShareKind, input: DrillShareInput = {}): SharePayload {
  switch (kind) {
    case 'site':
      return buildSiteShare();
    case 'drill':
      return buildDrillShare(input);
    default: {
      const unexpected: never = kind;
      throw new Error(`Unknown share kind: ${unexpected}`);
    }
  }
}

/** Destination shown in the dialog, without campaign clutter. */
export function cleanShareDestination(href: string): string {
  try {
    const url = new URL(href);
    url.searchParams.delete('utm_source');
    url.searchParams.delete('utm_medium');
    url.searchParams.delete('utm_campaign');
    const cleaned = url.toString();
    return cleaned.endsWith('?') ? cleaned.slice(0, -1) : cleaned;
  } catch {
    return href;
  }
}

export function sharePreviewText(payload: SharePayload): string {
  const suffix = ` ${payload.url}`;
  if (payload.text.endsWith(payload.url)) return payload.text.slice(0, payload.text.length - payload.url.length).trim();
  if (payload.text.endsWith(suffix)) return payload.text.slice(0, payload.text.length - suffix.length).trim();
  return payload.text.split(payload.url).join('').replace(/\s+/g, ' ').trim();
}

export function shareCopyText(payload: SharePayload): string {
  return `${sharePreviewText(payload)} ${payload.url}`.trim();
}

export function shareGesturePayload(payload: SharePayload): { title: string; text: string; url: string } {
  return {
    title: payload.title,
    text: sharePreviewText(payload),
    url: payload.url
  };
}
