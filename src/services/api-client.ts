/**
 * API client for backend communication
 */

import { getAuthToken } from './auth-service.js';
import type { ActivityDetails, NotationSessionData, PracticeActivity, SessionData } from '../types.js';
import type { ReviewEvent, ReviewRecord } from './review-reducer.js';
import type { StoredActivity, SyncResult } from '../storage/practice-activity-local.js';
import type { SkillEvidence, SolveAttempt, StoredAttempt } from '../storage/attempt-journal-local.js';
import { recoveryFor } from './attempt-journal.js';
import { resolveTimeZone } from '../utils/local-date.js';

const hasWindow = typeof window !== 'undefined';
const API_BASE_URL = (hasWindow && (window as any).API_BASE_URL) ||
  (hasWindow && window.location.protocol === 'https:' ? 'https://blindfoldcubing.com/api/v1' : 'http://localhost:8000/api/v1');

const isProductionDomain = hasWindow && (window.location.hostname === 'blindfoldcubing.com' || window.location.hostname === 'www.blindfoldcubing.com');
const finalApiBaseUrl = isProductionDomain && hasWindow && !(window as any).API_BASE_URL ? 'https://blindfoldcubing.com/api/v1' : API_BASE_URL;

export function apiBaseUrl(): string {
  return finalApiBaseUrl;
}

if (hasWindow) {
  console.log('API_BASE_URL:', API_BASE_URL);
  console.log('finalApiBaseUrl:', finalApiBaseUrl);
  console.log('window.API_BASE_URL:', (window as any).API_BASE_URL);
  console.log('window.location.protocol:', window.location.protocol);
  console.log('window.location.hostname:', window.location.hostname);
  console.log('isProductionDomain:', isProductionDomain);
}

async function getAuthHeaders(expectedUid?: string): Promise<HeadersInit> {
  const token = await getAuthToken(expectedUid);
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  };
}

export interface CourseProgressPayload {
  course_version: number;
  started: boolean;
  completed_lessons: number[];
  last_visited_lesson: number | null;
  last_visited_at: string | null;
}

export async function getCourseProgress(): Promise<CourseProgressPayload> {
  const headers = await getAuthHeaders();
  const response = await fetch(`${finalApiBaseUrl}/users/me/course-progress`, { headers });
  if (!response.ok) throw new Error('Failed to fetch course progress');
  return response.json();
}

export async function putCourseProgress(progress: CourseProgressPayload): Promise<CourseProgressPayload> {
  const headers = await getAuthHeaders();
  const response = await fetch(`${finalApiBaseUrl}/users/me/course-progress`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(progress)
  });
  if (!response.ok) throw new Error('Failed to save course progress');
  return response.json();
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

interface PracticeActivityPayload {
  id: string;
  kind: PracticeActivity['kind'];
  occurred_at: string;
  time_zone: string;
  is_time_zone_fallback: boolean;
  local_date: string;
  drill_type?: string | null;
  outcome?: string | null;
  lesson?: number | null;
  source?: string | null;
  withdrawn?: boolean | null;
}

function activityDetailsFromApi(payload: PracticeActivityPayload): ActivityDetails {
  const { kind, drill_type: drillType, outcome, lesson, source } = payload;
  switch (kind) {
    case 'drill': return { kind, drillType, outcome } as ActivityDetails;
    case 'correction': return { kind, drillType } as ActivityDetails;
    case 'lesson': return { kind, lesson } as ActivityDetails;
    case 'solve': return { kind, source, withdrawn: Boolean(payload.withdrawn) } as ActivityDetails;
    default: {
      const unhandled: never = kind;
      throw new Error(`Unknown practice activity: ${String(unhandled)}`);
    }
  }
}

function activityFromApi(payload: PracticeActivityPayload): PracticeActivity {
  return {
    version: 1,
    id: payload.id,
    occurredAt: new Date(payload.occurred_at).toISOString(),
    timeZone: payload.time_zone,
    isTimeZoneFallback: payload.is_time_zone_fallback,
    localDate: payload.local_date,
    ...activityDetailsFromApi(payload)
  };
}

function activityToApi({ activity, guestKey }: StoredActivity): Record<string, unknown> {
  return {
    id: activity.id,
    kind: activity.kind,
    occurred_at: activity.occurredAt,
    time_zone: activity.timeZone,
    is_time_zone_fallback: activity.isTimeZoneFallback,
    guest_key: guestKey,
    drill_type: 'drillType' in activity ? activity.drillType : undefined,
    outcome: 'outcome' in activity ? activity.outcome : undefined,
    lesson: 'lesson' in activity ? activity.lesson : undefined,
    source: 'source' in activity ? activity.source : undefined,
    withdrawn: 'withdrawn' in activity ? activity.withdrawn : undefined
  };
}

/** One page of the account's dated practice, newest first. */
export async function getPracticeActivities(
  skip: number,
  limit: number,
  { kind, expectedUid }: { kind?: PracticeActivity['kind']; expectedUid?: string } = {}
): Promise<PracticeActivity[]> {
  const headers = await getAuthHeaders(expectedUid);
  const params = new URLSearchParams({ skip: String(skip), limit: String(limit), ...(kind ? { kind } : {}) });
  const response = await fetch(`${finalApiBaseUrl}/users/me/practice-activities?${params}`, { headers });
  if (!response.ok) throw new ApiError('Failed to fetch practice activities', response.status);
  return (await response.json() as PracticeActivityPayload[]).map(activityFromApi);
}

interface StickerReviewPayload {
  id: string;
  scheme: string;
  kind: ReviewEvent['kind'];
  piece_id: string;
  asked_side: string;
  letter: string;
  user_answer: string;
  is_correct: boolean;
  is_correction: boolean;
  is_timed: boolean;
  time_seconds: number | null;
  occurred_at: string;
  time_zone: string;
  is_time_zone_fallback: boolean;
  local_date: string;
  session_id: string;
}

interface StickerReviewRecordPayload {
  key: string;
  scheme: string;
  kind: ReviewRecord['kind'];
  piece_id: string;
  asked_side: string;
  letter: string;
  next_due_date: string | null;
  last_reviewed_at: string | null;
  comfortable_streak: number;
  last_miss_at: string | null;
  last_processed_attempt_id: string | null;
  last_comfortable_date: string | null;
}

function reviewEventFromApi(payload: StickerReviewPayload): ReviewEvent {
  return {
    version: 1,
    id: payload.id,
    scheme: payload.scheme,
    kind: payload.kind,
    pieceId: payload.piece_id,
    askedSide: payload.asked_side,
    letter: payload.letter,
    userAnswer: payload.user_answer,
    isCorrect: payload.is_correct,
    isCorrection: payload.is_correction,
    isTimed: payload.is_timed,
    timeSeconds: payload.time_seconds,
    occurredAt: payload.occurred_at,
    timeZone: payload.time_zone,
    isTimeZoneFallback: payload.is_time_zone_fallback,
    localDate: payload.local_date,
    sessionId: payload.session_id,
    tentative: false
  };
}

function reviewEventToApi(event: ReviewEvent): StickerReviewPayload {
  return {
    id: event.id,
    scheme: event.scheme,
    kind: event.kind,
    piece_id: event.pieceId,
    asked_side: event.askedSide,
    letter: event.letter,
    user_answer: event.userAnswer,
    is_correct: event.isCorrect,
    is_correction: event.isCorrection,
    is_timed: event.isTimed,
    time_seconds: event.timeSeconds,
    occurred_at: event.occurredAt,
    time_zone: event.timeZone,
    is_time_zone_fallback: event.isTimeZoneFallback,
    local_date: event.localDate,
    session_id: event.sessionId
  };
}

function reviewRecordFromApi(payload: StickerReviewRecordPayload): ReviewRecord {
  return {
    key: payload.key,
    scheme: payload.scheme,
    kind: payload.kind,
    pieceId: payload.piece_id,
    askedSide: payload.asked_side,
    letter: payload.letter,
    nextDueDate: payload.next_due_date,
    lastReviewedAt: payload.last_reviewed_at,
    comfortableStreak: payload.comfortable_streak,
    lastMissAt: payload.last_miss_at,
    lastProcessedAttemptId: payload.last_processed_attempt_id,
    lastComfortableDate: payload.last_comfortable_date
  };
}

export async function getStickerReviews(expectedUid?: string): Promise<{ events: ReviewEvent[]; records: ReviewRecord[] }> {
  const headers = await getAuthHeaders(expectedUid);
  const events: ReviewEvent[] = [];
  for (let skip = 0; skip < 10_000; skip += 500) {
    const response = await fetch(`${finalApiBaseUrl}/users/me/sticker-reviews?skip=${skip}&limit=500`, { headers });
    if (!response.ok) throw new ApiError('Failed to fetch sticker reviews', response.status);
    const body = await response.json() as { events?: StickerReviewPayload[]; records?: StickerReviewRecordPayload[] };
    const page = (body.events ?? []).map(reviewEventFromApi);
    events.push(...page);
    if (page.length < 500) {
      return { events, records: (body.records ?? []).map(reviewRecordFromApi) };
    }
  }
  return { events, records: [] };
}

export async function putStickerReviews(
  events: ReviewEvent[],
  expectedUid: string
): Promise<{ id: string; status: string; event: ReviewEvent | null }[]> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/sticker-reviews`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ version: 1, events: events.map(reviewEventToApi) })
  });
  if (!response.ok) throw new ApiError('Failed to save sticker reviews', response.status);
  const body = await response.json();
  if (!Array.isArray(body?.results)) throw new Error('The API did not confirm the sticker reviews');
  return body.results.map((result: { id: string; status: string; event: StickerReviewPayload | null }) => ({
    id: result.id,
    status: result.status,
    event: result.event && reviewEventFromApi(result.event)
  }));
}

/** Send activities for one account. Safe to repeat. */
export async function putPracticeActivities(entries: StoredActivity[], expectedUid: string): Promise<SyncResult[]> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/practice-activities`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ version: 1, activities: entries.map(activityToApi) })
  });
  if (!response.ok) throw new ApiError('Failed to save practice activities', response.status);
  const body = await response.json();
  if (!Array.isArray(body?.results)) throw new Error('The API did not confirm the practice activities');
  return body.results.map((result: { id: string; status: SyncResult['status']; activity: PracticeActivityPayload | null }) => ({
    ...result,
    activity: result.activity && activityFromApi(result.activity)
  }));
}

interface SolveAttemptPayload {
  id: string;
  version: number;
  mode: SolveAttempt['mode'];
  outcome: SolveAttempt['outcome'];
  symptom: SolveAttempt['symptom'];
  recovery_status: SolveAttempt['recoveryStatus'];
  deleted: boolean;
  occurred_at: string;
  time_zone: string;
  is_time_zone_fallback: boolean;
  local_date: string;
  memo_seconds?: number | null;
  execution_seconds?: number | null;
  comment?: string | null;
}

function attemptFromApi(payload: SolveAttemptPayload): SolveAttempt {
  const attempt: SolveAttempt = {
    version: payload.version,
    id: payload.id,
    mode: payload.mode,
    outcome: payload.outcome,
    symptom: payload.symptom,
    recoveryStatus: payload.recovery_status,
    recovery: null,
    deleted: payload.deleted,
    occurredAt: new Date(payload.occurred_at).toISOString(),
    timeZone: payload.time_zone,
    isTimeZoneFallback: payload.is_time_zone_fallback,
    localDate: payload.local_date,
    memoSeconds: payload.memo_seconds ?? null,
    executionSeconds: payload.execution_seconds ?? null,
    comment: payload.comment ?? null
  };
  return { ...attempt, recovery: attempt.deleted ? null : recoveryFor(attempt) };
}

function attemptToApi({ attempt, guestKey }: StoredAttempt, baseVersion?: number): Record<string, unknown> {
  return {
    id: attempt.id,
    mode: attempt.mode,
    outcome: attempt.outcome,
    symptom: attempt.symptom,
    recovery_status: attempt.recoveryStatus,
    deleted: attempt.deleted,
    version: attempt.version,
    base_version: baseVersion,
    occurred_at: attempt.occurredAt,
    time_zone: attempt.timeZone,
    is_time_zone_fallback: attempt.isTimeZoneFallback,
    guest_key: guestKey,
    memo_seconds: attempt.memoSeconds,
    execution_seconds: attempt.executionSeconds,
    comment: attempt.comment
  };
}

export async function getSolveAttempts(expectedUid?: string): Promise<{ attempts: SolveAttempt[]; tombstones: SolveAttempt[] }> {
  const headers = await getAuthHeaders(expectedUid);
  const attempts: SolveAttempt[] = [];
  const tombstones: SolveAttempt[] = [];
  for (let skip = 0; skip < 10_000; skip += 500) {
    const response = await fetch(`${finalApiBaseUrl}/users/me/solve-attempts?skip=${skip}&limit=500`, { headers });
    if (!response.ok) throw new ApiError('Failed to fetch solve attempts', response.status);
    const body = await response.json() as { attempts?: SolveAttemptPayload[]; tombstones?: SolveAttemptPayload[] };
    const page = (body.attempts ?? []).map(attemptFromApi);
    attempts.push(...page);
    if (skip === 0) tombstones.push(...(body.tombstones ?? []).map(attemptFromApi));
    if (page.length < 500) return { attempts, tombstones };
  }
  return { attempts, tombstones };
}

export async function putSolveAttempts(
  entries: StoredAttempt[],
  expectedUid: string
): Promise<{ id: string; status: string; attempt: SolveAttempt | null }[]> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/solve-attempts`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      version: 1,
      attempts: entries.map(entry => attemptToApi(entry, entry.attempt.version > 1 ? entry.attempt.version - 1 : undefined))
    })
  });
  if (!response.ok) throw new ApiError('Failed to save solve attempts', response.status);
  const body = await response.json();
  if (!Array.isArray(body?.results)) throw new Error('The API did not confirm the solve attempts');
  return body.results.map((result: { id: string; status: string; attempt: SolveAttemptPayload | null }) => ({
    id: result.id,
    status: result.status,
    attempt: result.attempt && attemptFromApi(result.attempt)
  }));
}

interface SkillEvidencePayload {
  id: string;
  kind: SkillEvidence['kind'];
  confirmed: boolean;
  scramble: string | null;
  occurred_at: string;
  time_zone: string;
  is_time_zone_fallback: boolean;
  local_date: string;
}

function evidenceFromApi(payload: SkillEvidencePayload): SkillEvidence {
  return {
    id: payload.id,
    kind: payload.kind,
    confirmed: payload.confirmed,
    scramble: payload.scramble ?? undefined,
    occurredAt: new Date(payload.occurred_at).toISOString(),
    timeZone: payload.time_zone,
    isTimeZoneFallback: payload.is_time_zone_fallback,
    localDate: payload.local_date
  };
}

export async function getSkillEvidence(expectedUid?: string): Promise<SkillEvidence[]> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/skill-evidence`, { headers });
  if (!response.ok) throw new ApiError('Failed to fetch skill evidence', response.status);
  const body = await response.json() as { evidence?: SkillEvidencePayload[] };
  return (body.evidence ?? []).map(evidenceFromApi);
}

export async function putSkillEvidence(
  items: { evidence: SkillEvidence; guestKey?: string }[],
  expectedUid: string
): Promise<{ id: string; status: string }[]> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/skill-evidence`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      version: 1,
      evidence: items.map(({ evidence, guestKey }) => ({
        id: evidence.id,
        kind: evidence.kind,
        confirmed: evidence.confirmed,
        scramble: evidence.scramble,
        occurred_at: evidence.occurredAt,
        time_zone: evidence.timeZone,
        is_time_zone_fallback: evidence.isTimeZoneFallback,
        guest_key: guestKey
      }))
    })
  });
  if (!response.ok) throw new ApiError('Failed to save skill evidence', response.status);
  const body = await response.json();
  if (!Array.isArray(body?.results)) throw new Error('The API did not confirm the skill evidence');
  return body.results;
}

export async function getDailyPlan(localDate: string, expectedUid?: string, budget = 'standard'): Promise<Record<string, unknown> | null> {
  const headers = await getAuthHeaders(expectedUid);
  const params = new URLSearchParams({ local_date: localDate, budget });
  const response = await fetch(`${finalApiBaseUrl}/users/me/daily-plans?${params}`, { headers });
  if (!response.ok) throw new ApiError('Failed to fetch the daily plan', response.status);
  const body = await response.json() as { plan?: Record<string, unknown> | null };
  return body.plan ?? null;
}

export async function putDailyPlan(plan: {
  planId: string;
  localDate: string;
  budget: string;
  minutes: number;
  reason: string;
  version: number;
  steps: Array<Record<string, unknown>>;
  skippedAll?: boolean;
}, expectedUid: string): Promise<Record<string, unknown> | null> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/daily-plans`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      version: 1,
      plan: {
        plan_id: plan.planId,
        local_date: plan.localDate,
        time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        version: plan.version,
        budget: plan.budget,
        minutes: plan.minutes,
        reason: plan.reason,
        skipped_all: Boolean(plan.skippedAll),
        steps: plan.steps.map(step => ({
          id: step.id,
          kind: step.kind,
          label: step.label,
          minutes: step.minutes,
          href: step.href,
          reason: step.reason,
          drill_type: step.drillType,
          count: step.count,
          status: step.status,
          activity_id: step.activityId
        }))
      }
    })
  });
  if (!response.ok) throw new ApiError('Failed to save the daily plan', response.status);
  const body = await response.json() as { plan?: Record<string, unknown> | null };
  return body.plan ?? null;
}

export async function getTracingResults(
  skip: number,
  limit: number,
  expectedUid?: string
): Promise<Array<{
  id: string;
  drillType: 'EDGE_TRACING_DRILL' | 'CORNER_TRACING_DRILL';
  scramble: string;
  isCorrect: boolean;
  isCorrection: boolean;
  occurredAt: string;
  timeZone: string;
  isTimeZoneFallback: boolean;
  localDate: string;
}>> {
  const headers = await getAuthHeaders(expectedUid);
  const params = new URLSearchParams({ skip: String(skip), limit: String(limit) });
  const response = await fetch(`${finalApiBaseUrl}/users/me/tracing-results?${params}`, { headers });
  if (!response.ok) throw new ApiError('Failed to fetch tracing results', response.status);
  const body = await response.json() as { results?: Array<Record<string, unknown>> };
  return (body.results ?? []).map(row => ({
    id: String(row.id),
    drillType: row.drill_type as 'EDGE_TRACING_DRILL' | 'CORNER_TRACING_DRILL',
    scramble: String(row.scramble),
    isCorrect: Boolean(row.is_correct),
    isCorrection: Boolean(row.is_correction),
    occurredAt: new Date(String(row.occurred_at)).toISOString(),
    timeZone: String(row.time_zone),
    isTimeZoneFallback: Boolean(row.is_time_zone_fallback),
    localDate: String(row.local_date)
  }));
}

export async function putTracingResults(
  items: { result: {
    id: string;
    drillType: string;
    scramble: string;
    isCorrect: boolean;
    isCorrection: boolean;
    occurredAt: string;
    timeZone: string;
    isTimeZoneFallback: boolean;
  }; guestKey?: string }[],
  expectedUid: string
): Promise<{ id: string; status: string }[]> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/tracing-results`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      version: 1,
      results: items.map(({ result, guestKey }) => ({
        id: result.id,
        drill_type: result.drillType,
        scramble: result.scramble,
        is_correct: result.isCorrect,
        is_correction: result.isCorrection,
        occurred_at: result.occurredAt,
        time_zone: result.timeZone,
        is_time_zone_fallback: result.isTimeZoneFallback,
        guest_key: guestKey
      }))
    })
  });
  if (!response.ok) throw new ApiError('Failed to save tracing results', response.status);
  const body = await response.json();
  if (!Array.isArray(body?.results)) throw new Error('The API did not confirm the tracing results');
  return body.results;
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

export async function putUserAttribution(payload: AttributionPayload): Promise<AttributionPayload> {
  const headers = await getAuthHeaders();
  const response = await fetch(`${finalApiBaseUrl}/users/me/attribution`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error('Failed to save attribution');
  return response.json();
}

export async function getCurrentUserProfile(): Promise<any> {
  const headers = await getAuthHeaders();
  const response = await fetch(`${finalApiBaseUrl}/users/me`, { headers });
  
  if (!response.ok) throw new Error('Failed to fetch user profile');
  
  return response.json();
}

/** Safe to repeat: the API returns the first session saved with this ID. */
export async function createSession(sessionData: SessionData, expectedUid?: string): Promise<SessionData> {
  const headers = await getAuthHeaders(expectedUid);
  
  // Transform camelCase to snake_case for backend
  const backendData = {
    client_session_id: sessionData.id,
    session_date: sessionData.date,
    drill_type: sessionData.drillType,
    pair_count: sessionData.pairCount,
    pairs: sessionData.pairs,
    timings: sessionData.timings,
    average_time: sessionData.averageTime,
    total_time: sessionData.totalTime,
    recall_accuracy: sessionData.recallAccuracy,
    user_recall: sessionData.userRecall,
    recall_validation: sessionData.recallValidation,
    vividness: sessionData.vividness,
    flow: sessionData.flow,
    notes: sessionData.notes
  };
  
  const response = await fetch(`${finalApiBaseUrl}/sessions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(backendData)
  });
  
  if (!response.ok) throw new Error('Failed to create session');
  
  const backendResponse = await response.json();
  
  // Transform snake_case response back to camelCase and convert types
  return {
    id: backendResponse.id,
    activityId: backendResponse.client_session_id ?? undefined,
    date: backendResponse.session_date,
    drillType: backendResponse.drill_type,
    pairCount: Number(backendResponse.pair_count),
    pairs: backendResponse.pairs,
    timings: backendResponse.timings,
    averageTime: Number(backendResponse.average_time),
    totalTime: backendResponse.total_time ? Number(backendResponse.total_time) : undefined,
    recallAccuracy: Number(backendResponse.recall_accuracy),
    userRecall: backendResponse.user_recall,
    recallValidation: backendResponse.recall_validation,
    vividness: backendResponse.vividness,
    flow: backendResponse.flow,
    notes: backendResponse.notes
  };
}

export async function getUserSessions(
  skip: number = 0,
  limit: number = 100,
  drillType?: string
): Promise<SessionData[]> {
  const headers = await getAuthHeaders();
  const params = new URLSearchParams({
    skip: skip.toString(),
    limit: limit.toString(),
    ...(drillType ? { drill_type: drillType } : {})
  });
  
  const response = await fetch(`${finalApiBaseUrl}/sessions?${params}`, { headers });
  
  if (!response.ok) throw new Error('Failed to fetch sessions');
  
  const backendSessions = await response.json();
  
  // Transform snake_case response back to camelCase and convert types
  return backendSessions.map((session: any) => ({
    id: session.id,
    activityId: session.client_session_id ?? undefined,
    date: session.session_date,
    drillType: session.drill_type,
    pairCount: Number(session.pair_count),
    pairs: session.pairs,
    timings: session.timings,
    averageTime: Number(session.average_time),
    totalTime: session.total_time ? Number(session.total_time) : undefined,
    recallAccuracy: Number(session.recall_accuracy),
    userRecall: session.user_recall,
    recallValidation: session.recall_validation,
    vividness: session.vividness,
    flow: session.flow,
    notes: session.notes
  }));
}

export async function createNotationSession(
  sessionData: NotationSessionData,
  expectedUid?: string
): Promise<NotationSessionData> {
  const headers = await getAuthHeaders(expectedUid);
  
  // Transform camelCase to snake_case for backend
  const backendData = {
    client_session_id: sessionData.id,
    session_date: sessionData.date,
    drill_type: sessionData.drillType,
    attempts: sessionData.attempts,
    total_pieces: sessionData.totalPieces,
    correct_count: sessionData.correctCount,
    accuracy: sessionData.accuracy,
    average_time: sessionData.averageTime,
    total_time: sessionData.totalTime,
    notes: sessionData.notes
  };
  
  const response = await fetch(`${finalApiBaseUrl}/notation-sessions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(backendData)
  });
  
  if (!response.ok) throw new Error('Failed to create notation session');
  
  const backendResponse = await response.json();
  
  // Transform snake_case response back to camelCase and convert types
  return {
    id: backendResponse.id,
    activityId: backendResponse.client_session_id ?? undefined,
    date: backendResponse.session_date,
    drillType: backendResponse.drill_type,
    attempts: backendResponse.attempts,
    totalPieces: Number(backendResponse.total_pieces),
    correctCount: Number(backendResponse.correct_count),
    accuracy: Number(backendResponse.accuracy),
    averageTime: Number(backendResponse.average_time),
    totalTime: backendResponse.total_time ? Number(backendResponse.total_time) : undefined,
    notes: backendResponse.notes
  };
}

export async function deleteSession(sessionId: string, expectedUid?: string): Promise<void> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    headers
  });
  if (response.status === 404) return;
  if (!response.ok) throw new Error('Failed to delete session');
}

export async function deleteNotationSession(sessionId: string, expectedUid?: string): Promise<void> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/notation-sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    headers
  });
  if (response.status === 404) return;
  if (!response.ok) throw new Error('Failed to delete notation session');
}

export async function deleteTracingResult(resultId: string, expectedUid?: string): Promise<void> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/tracing-results/${encodeURIComponent(resultId)}`, {
    method: 'DELETE',
    headers
  });
  if (response.status === 404) return;
  if (!response.ok) throw new Error('Failed to delete tracing result');
}

export async function getUserNotationSessions(
  skip: number = 0,
  limit: number = 100,
  drillType?: string
): Promise<NotationSessionData[]> {
  const headers = await getAuthHeaders();
  const params = new URLSearchParams({
    skip: skip.toString(),
    limit: limit.toString(),
    ...(drillType ? { drill_type: drillType } : {})
  });
  
  const response = await fetch(`${finalApiBaseUrl}/notation-sessions?${params}`, { headers });
  
  if (!response.ok) throw new Error('Failed to fetch notation sessions');
  
  const backendSessions = await response.json();
  
  // Transform snake_case response back to camelCase and convert types
  return backendSessions.map((session: any) => ({
    id: session.id,
    activityId: session.client_session_id ?? undefined,
    date: session.session_date,
    drillType: session.drill_type,
    attempts: session.attempts,
    totalPieces: Number(session.total_pieces),
    correctCount: Number(session.correct_count),
    accuracy: Number(session.accuracy),
    averageTime: Number(session.average_time),
    totalTime: session.total_time ? Number(session.total_time) : undefined,
    notes: session.notes
  }));
}

export interface UserStatsResponse {
  total_sessions: number;
  total_pairs: number;
  avg_accuracy: number;
  avg_speed: number;
  best_accuracy: number;
  best_speed: number;
  best_quality: number;
  current_streak: number;
  /** Missing from older servers */
  best_streak?: number;
  /** Zone used for the streak dates. UTC when the requested zone was unusable. */
  streak_timezone?: string;
  last_session_date: string | null;
  days_since_last_session: number;
  drill_stats: Array<{
    drill_type: string;
    session_count: number;
    best_accuracy: number;
    best_speed: number;
    avg_accuracy: number;
    avg_speed: number;
  }>;
}

interface PercentileDistribution {
  p25: number;
  p50: number;
  p75: number;
  p90: number;
}

/**
 * Only `completed_session_count` is a usable fact. The other fields keep the shape older clients
 * expect and are empty; older servers may still fill them with values that must not be shown.
 */
export interface PopulationStatsResponse {
  avg_accuracy: number;
  avg_speed: number;
  avg_quality: number;
  percentiles: Partial<Record<'accuracy' | 'speed' | 'quality', PercentileDistribution>>;
  improvement_benchmarks: Array<{
    sessions: number;
    avg_improvement: number;
    description: string;
  }>;
  drill_popularity: Record<string, number>;
  comparison_status?: 'unavailable';
  completed_session_count?: number;
}

export const SOCIAL_PROOF_MIN_SESSIONS = 50;

export { submitLead } from './leads-api.js';
export type { LeadSubmitPayload, LeadSubmitResult } from './leads-api.js';

export async function getUserStats(): Promise<UserStatsResponse> {
  const headers = await getAuthHeaders();
  const params = new URLSearchParams({ timezone: resolveTimeZone() });
  const response = await fetch(`${finalApiBaseUrl}/stats?${params}`, { headers });
  
  if (!response.ok) throw new Error('Failed to fetch user stats');
  
  return await response.json();
}

export async function getPopulationStats(): Promise<PopulationStatsResponse | null> {
  // Population stats endpoint is public (no auth required)
  // Try with auth headers first, but fall back to no-auth request if not authenticated
  try {
    const headers = await getAuthHeaders();
    const response = await fetch(`${finalApiBaseUrl}/stats/population`, { headers });
    
    if (!response.ok) {
      // If population stats are not available (e.g., insufficient data), return null
      if (response.status === 404 || response.status === 503) {
        return null;
      }
      // If auth failed, try without auth (public endpoint)
      if (response.status === 401 || response.status === 403) {
        return await getPopulationStatsPublic();
      }
      throw new Error('Failed to fetch population stats');
    }
    
    return await response.json();
  } catch (error) {
    // If error, try public endpoint
    return await getPopulationStatsPublic();
  }
}

async function getPopulationStatsPublic(): Promise<PopulationStatsResponse | null> {
  try {
    const headers = {
      'Content-Type': 'application/json'
    };
    const response = await fetch(`${finalApiBaseUrl}/stats/population`, { headers });
    
    if (!response.ok) {
      // If population stats are not available (e.g., insufficient data), return null
      if (response.status === 404 || response.status === 503) {
        return null;
      }
      throw new Error('Failed to fetch population stats');
    }
    
    return await response.json();
  } catch (error) {
    console.error('Error fetching population stats:', error);
    return null;
  }
}

export async function getWeeklyPractice(today: string, expectedUid?: string): Promise<{
  current_target: number;
  pending_target: number | null;
  pending_from_week: string | null;
  snapshots: Record<string, number>;
} | null> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/weekly-practice?today=${encodeURIComponent(today)}`, { headers });
  if (!response.ok) throw new ApiError('Failed to fetch weekly practice', response.status);
  return response.json();
}

export async function putWeeklyPractice(
  payload: { today: string; target: number },
  expectedUid: string
): Promise<void> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/weekly-practice`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ version: 1, today: payload.today, target: payload.target })
  });
  if (!response.ok) throw new ApiError('Failed to save the weekly goal', response.status);
}

export async function getChallenge(today: string, expectedUid?: string): Promise<{
  status: 'none' | 'offered' | 'active' | 'paused' | 'lapsed' | 'cancelled';
  start_date: string | null;
  end_date: string | null;
  paused_on: string | null;
  preselect_offer: boolean;
} | null> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/challenge?today=${encodeURIComponent(today)}`, { headers });
  if (!response.ok) throw new ApiError('Failed to fetch the challenge', response.status);
  return response.json();
}

export async function getMailPreferences(expectedUid?: string): Promise<Record<string, unknown>> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/mail-preferences`, { headers });
  if (!response.ok) throw new ApiError('Failed to fetch mail preferences', response.status);
  return response.json();
}

export async function putMailPreferences(
  payload: { welcome: boolean; reminder: boolean; recap: boolean; source: string; time_zone?: string },
  expectedUid: string
): Promise<Record<string, unknown>> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/mail-preferences`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new ApiError('Failed to save mail preferences', response.status);
  return response.json();
}

export async function unsubscribeMailPreferences(expectedUid: string): Promise<Record<string, unknown>> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/mail-preferences/unsubscribe`, {
    method: 'POST',
    headers
  });
  if (!response.ok) throw new ApiError('Failed to unsubscribe from mail', response.status);
  return response.json();
}

export async function putChallenge(
  payload: { action: string; today: string; endDate?: string | null },
  expectedUid: string
): Promise<void> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/challenge`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      version: 1,
      action: payload.action,
      today: payload.today,
      end_date: payload.endDate ?? null
    })
  });
  if (!response.ok) throw new ApiError('Failed to save the challenge', response.status);
}

export async function getDrillFeedback(
  skip: number = 0,
  limit: number = 100,
  expectedUid?: string
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const headers = await getAuthHeaders(expectedUid);
  const params = new URLSearchParams({ skip: String(skip), limit: String(limit) });
  const response = await fetch(`${finalApiBaseUrl}/users/me/drill-feedback?${params}`, { headers });
  if (response.status === 404) return [];
  if (!response.ok) throw new ApiError('Failed to fetch drill feedback', response.status);
  const body = await response.json() as { items?: Array<Record<string, unknown>>; tombstones?: Array<Record<string, unknown>> };
  return [...(body.items ?? []), ...(body.tombstones ?? [])].map(row => ({
    id: `${String(row.source_kind)}:${String(row.source_id)}`,
    sourceKind: row.source_kind,
    sourceId: row.source_id,
    drillType: row.drill_type,
    tags: row.tags,
    note: row.note,
    deleted: row.deleted,
    version: row.version,
    occurredAt: row.occurred_at,
    timeZone: row.time_zone,
    isTimeZoneFallback: row.is_time_zone_fallback,
    localDate: row.local_date
  }));
}

export async function putDrillFeedback(
  items: Array<{
    feedback: {
      sourceKind: string;
      sourceId: string;
      drillType: string;
      tags: string[];
      note: string;
      deleted: boolean;
      version: number;
      occurredAt: string;
      timeZone: string;
      isTimeZoneFallback: boolean;
    };
    guestKey?: string;
  }>,
  expectedUid: string
): Promise<Array<{ source_kind: string; source_id: string; status: string }>> {
  const headers = await getAuthHeaders(expectedUid);
  const response = await fetch(`${finalApiBaseUrl}/users/me/drill-feedback`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      version: 1,
      items: items.map(({ feedback, guestKey }) => ({
        source_kind: feedback.sourceKind,
        source_id: feedback.sourceId,
        drill_type: feedback.drillType,
        tags: feedback.tags,
        note: feedback.note,
        deleted: feedback.deleted,
        version: feedback.version,
        base_version: feedback.version > 1 ? feedback.version - 1 : undefined,
        occurred_at: feedback.occurredAt,
        time_zone: feedback.timeZone,
        is_time_zone_fallback: feedback.isTimeZoneFallback,
        guest_key: guestKey
      }))
    })
  });
  if (!response.ok) throw new ApiError('Failed to save drill feedback', response.status);
  const body = await response.json() as { results?: Array<{ source_kind: string; source_id: string; status: string }> };
  return body.results ?? [];
}

