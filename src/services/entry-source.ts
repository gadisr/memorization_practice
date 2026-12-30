/**
 * Coarse first-party entry labels. Campaign query values stay in attribution.
 */

import { drillView } from './drill-catalog.js';
import { COURSE_LESSONS } from './learning-path.js';

export const ENTRY_SOURCES = ['home', 'daily', 'lesson', 'guide', 'catalog', 'share', 'unknown'] as const;
export type EntrySource = (typeof ENTRY_SOURCES)[number];

const LESSON_PATHS = new Set(COURSE_LESSONS.map(lesson => lesson.href));

export function classifyEntrySource(pathname: string, search: string): EntrySource {
  const query = search || '';
  const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  if (params.get('utm_medium') === 'share') return 'share';
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/index.html' || path === '/public/index.html') return 'home';
  if (path === '/drill') {
    const view = drillView(search.startsWith('?') ? search : (search ? `?${search}` : ''));
    if (view === 'daily' || view === 'plan') return 'daily';
    if (params.has('lesson')) return 'lesson';
    return 'catalog';
  }
  if (LESSON_PATHS.has(path) || path === '/tutorials') return 'lesson';
  if (path.startsWith('/guides/') || path.startsWith('/practice/') || path === '/features.html') return 'guide';
  return 'unknown';
}

export function classifyEntryFromWindow(): EntrySource {
  if (typeof window === 'undefined' || !window.location) return 'unknown';
  return classifyEntrySource(window.location.pathname || '/', window.location.search || '');
}
