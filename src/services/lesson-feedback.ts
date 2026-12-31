import { COURSE_LESSONS } from './learning-path.js';
import { readActiveAccountId } from '../storage/course-progress-local.js';

export const LESSON_SLUGS = [
  'how-it-works', 'letters', 'tracing-edges', 'tracing-corners', 'memorization',
  'executing-edges', 'executing-corners', 'parity', 'first-blind-solve', 'practice-troubleshooting'
] as const;
export const FEEDBACK_LESSONS = COURSE_LESSONS.map((lesson, index) => ({
  ...lesson, slug: LESSON_SLUGS[index], version: 2
}));
export const REASONS = {
  confusing: 'Too complicated', examples: 'Missing examples', explanation: 'Unclear explanation',
  visuals: 'Confusing illustrations', pace: 'Too much information', technical: 'Technical issue', other: 'Other'
};
export const PROMPTS = [
  'What would you like us to know about this lesson?', 'What made this lesson difficult to follow?',
  'What was unclear or missing?', 'What could we improve?', 'What would make this lesson even better?',
  'What helped you the most?'
];
export const RATING_LABELS = ['Not helpful', 'Slightly helpful', 'Somewhat helpful', 'Helpful', 'Very helpful'];
export interface Feedback { rating: number | null; comment: string | null; reasons: string[]; revision: number; version: number }
export function activeFeedbackAccount(): string | null {
  try { return readActiveAccountId(); } catch { return null; }
}
export class FeedbackError extends Error {
  constructor(readonly status: number) { super('Feedback request failed'); }
}
export function feedbackApiBase(): string {
  const override = (window as Window & { API_BASE_URL?: string }).API_BASE_URL;
  if (override) return override;
  return ['localhost', '127.0.0.1'].includes(location.hostname) && location.port !== '8000'
    ? 'http://localhost:8000/api/v1' : '/api/v1';
}
export async function requestFeedback<T>(path: string, account: string | null, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (account) {
    const auth = await import('./auth-service.js');
    await auth.waitForAuthInit();
    const token = await auth.getAuthToken(account);
    if (!token) throw new FeedbackError(401);
    headers.set('Authorization', 'Bearer ' + token);
  }
  if (init.body) headers.set('Content-Type', 'application/json');
  const response = await fetch(feedbackApiBase() + path, { ...init, headers, credentials: 'include', cache: 'no-store' });
  if (!response.ok) throw new FeedbackError(response.status);
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
export function normalizedComment(raw: string): string | null {
  return raw.replace(/\r\n?/g, '\n').trim() || null;
}
export function feedbackPayload(saved: Feedback | null, version: number, rating: number | null,
                                comment: string | null, reasons: string[]) {
  return { version, expected_revision: saved?.revision ?? 0, rating, comment,
    reasons: rating !== null && rating <= 3 ? [...reasons].sort() : [] };
}
