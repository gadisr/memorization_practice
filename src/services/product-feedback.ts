/**
 * Public Tally product-feedback helpers.
 * Hidden fields are untrusted hints. URLs are built from a fixed origin, never location.href.
 */

import { DRILL_CONFIGS } from '../config/drill-config.js';
import { COURSE_LESSONS } from './learning-path.js';
import { DrillType } from '../types.js';

export const TALLY_ORIGIN = 'https://tally.so';
export const FEEDBACK_HIDDEN_FIELDS = ['placement', 'page', 'drill', 'lesson', 'helpful'] as const;

export type FeedbackPlacement = 'footer' | 'settings' | 'result' | 'lesson';
export type FeedbackPage = 'home' | 'drill' | 'history' | 'tutorials' | 'lesson' | 'settings' | 'playground' | 'other';
export type FeedbackHelpful = 'yes' | 'no';

export interface HiddenFields {
  placement?: FeedbackPlacement;
  page?: FeedbackPage;
  drill?: DrillType;
  lesson?: number;
  helpful?: FeedbackHelpful;
}

const PLACEMENTS = new Set<string>(['footer', 'settings', 'result', 'lesson']);
const PAGES = new Set<string>(['home', 'drill', 'history', 'tutorials', 'lesson', 'settings', 'playground', 'other']);
const FORM_ID = /^[A-Za-z0-9]+$/;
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

export function parseTallyFormId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return FORM_ID.test(trimmed) ? trimmed : null;
}

export function readConfiguredTallyFormId(
  source: { TALLY_FORM_ID?: unknown } | null | undefined = typeof window === 'undefined' ? null : window as { TALLY_FORM_ID?: unknown }
): string | null {
  return parseTallyFormId(source?.TALLY_FORM_ID ?? '');
}

function requireFormId(formId: string): string {
  const parsed = parseTallyFormId(formId);
  if (!parsed) throw new Error('Invalid Tally form ID');
  return parsed;
}

export function sanitizeHiddenFields(input: Record<string, unknown> | HiddenFields): HiddenFields {
  const fields: HiddenFields = {};
  if (typeof input.placement === 'string' && PLACEMENTS.has(input.placement)) {
    fields.placement = input.placement as FeedbackPlacement;
  }
  if (typeof input.page === 'string' && PAGES.has(input.page)) {
    fields.page = input.page as FeedbackPage;
  }
  if (typeof input.drill === 'string' && DRILL_CONFIGS.has(input.drill as DrillType)) {
    fields.drill = input.drill as DrillType;
  }
  const lesson = typeof input.lesson === 'number' ? input.lesson : Number(input.lesson);
  if (Number.isInteger(lesson) && lesson >= 1 && lesson <= COURSE_LESSONS.length) {
    fields.lesson = lesson;
  }
  if (input.helpful === 'yes' || input.helpful === 'no') {
    fields.helpful = input.helpful;
  }
  return fields;
}

function applyHiddenFields(url: URL, fields: HiddenFields): void {
  const clean = sanitizeHiddenFields(fields);
  const params = new URLSearchParams();
  for (const key of FEEDBACK_HIDDEN_FIELDS) {
    const value = clean[key];
    if (value === undefined) continue;
    params.set(key, String(value));
  }
  url.search = params.toString();
}

export function buildTallyEmbedUrl(formId: string, fields: HiddenFields = {}): string {
  const url = new URL(`/embed/${requireFormId(formId)}`, TALLY_ORIGIN);
  applyHiddenFields(url, fields);
  return url.toString();
}

export function buildTallyPublicUrl(formId: string, fields: HiddenFields = {}): string {
  const url = new URL(`/r/${requireFormId(formId)}`, TALLY_ORIGIN);
  applyHiddenFields(url, fields);
  return url.toString();
}

export function lessonNumberFromHref(pathname: string): number | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  const lesson = COURSE_LESSONS.find(item => item.href === path);
  return lesson ? lesson.number : null;
}

export function classifyFeedbackPage(pathname: string): FeedbackPage {
  const path = (pathname.replace(/\/+$/, '') || '/').replace(/\/index\.html$/, '/') || '/';
  if (path === '/' || path === '/public' || path === '/public/') return 'home';
  if (path === '/drill') return 'drill';
  if (path === '/stats') return 'history';
  if (path === '/tutorials') return 'tutorials';
  if (path === '/settings') return 'settings';
  if (path === '/playground') return 'playground';
  if (lessonNumberFromHref(path) || path.startsWith('/guides/') || path === '/intro.html' || path === '/lettering-system.html') {
    return lessonNumberFromHref(path) ? 'lesson' : 'other';
  }
  return 'other';
}

export function isExcludedFeedbackUrl(pathname: string, search: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (EXCLUDED_PATHS.has(path) || EXCLUDED_PATHS.has(pathname)) return true;
  if (path === '/missing-page') return true;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (TOKEN_KEYS.some(key => params.has(key))) return true;
  const mode = params.get('mode');
  if (mode === 'resetPassword' || mode === 'verifyEmail' || mode === 'recoverEmail') return true;
  return false;
}

export function currentFeedbackContext(placement: FeedbackPlacement, extras: HiddenFields = {}): HiddenFields {
  const page = classifyFeedbackPage(window.location.pathname);
  const lesson = lessonNumberFromHref(window.location.pathname);
  const drillParam = new URLSearchParams(window.location.search).get('drill');
  return sanitizeHiddenFields({
    placement,
    page,
    lesson: extras.lesson ?? lesson ?? undefined,
    drill: extras.drill ?? drillParam ?? undefined,
    helpful: extras.helpful
  });
}
