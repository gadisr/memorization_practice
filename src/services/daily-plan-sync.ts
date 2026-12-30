/**
 * Sends an account's waiting daily plan to the API. Guests stay on this device.
 */

import { getAuthState, getCurrentUser, waitForAuthInit } from './auth-service.js';
import { getDailyPlan, putDailyPlan } from './api-client.js';
import { markPlanSynced, mergeRemotePlan, readStoredPlans } from '../storage/daily-plan-local.js';
import type { DailyPlan, DailyPlanStep, PlanBudget } from './daily-plan.js';

let queue: Promise<unknown> = Promise.resolve();

export function syncDailyPlans({ includeRemote = true } = {}): Promise<boolean> {
  const result = queue.then(() => runSync(includeRemote)).catch(error => {
    console.error('Daily plan sync failed:', error);
    return false;
  });
  queue = result;
  return result;
}

async function runSync(includeRemote: boolean): Promise<boolean> {
  await waitForAuthInit();
  const uid = getAuthState().user?.uid;
  if (!uid || getCurrentUser()?.uid !== uid) return false;

  const pending = readStoredPlans(uid).filter(plan => plan.sync !== 'synced');
  for (const plan of pending) {
    const saved = await putDailyPlan({
      ...plan,
      steps: plan.steps.map(step => ({ ...step }))
    }, uid);
    if (saved) markPlanSynced(uid, plan.planId);
  }

  if (includeRemote) {
    const dates = [...new Set(readStoredPlans(uid).map(plan => plan.localDate))];
    for (const localDate of dates) {
      const remote = await getDailyPlan(localDate, uid);
      if (remote) mergeRemotePlan(uid, planFromApi(remote, uid));
    }
  }
  return readStoredPlans(uid).every(plan => plan.sync !== 'pending');
}

export function planFromApi(payload: Record<string, unknown>, owner: string): DailyPlan {
  const steps = Array.isArray(payload.steps) ? payload.steps as Array<Record<string, unknown>> : [];
  return {
    version: Number(payload.version ?? 1),
    planId: String(payload.plan_id ?? payload.planId ?? ''),
    owner,
    localDate: String(payload.local_date ?? payload.localDate ?? ''),
    budget: (payload.budget === 'short' ? 'short' : 'standard') as PlanBudget,
    minutes: Number(payload.minutes ?? 8),
    reason: String(payload.reason ?? ''),
    skippedAll: Boolean(payload.skipped_all ?? payload.skippedAll),
    sync: 'synced',
    steps: steps.map(step => ({
      id: String(step.id),
      kind: (step.kind ?? 'drill') as DailyPlanStep['kind'],
      label: String(step.label ?? ''),
      minutes: Number(step.minutes ?? 1),
      href: String(step.href ?? '/drill'),
      reason: String(step.reason ?? ''),
      drillType: step.drill_type as DailyPlanStep['drillType'] ?? step.drillType as DailyPlanStep['drillType'],
      count: typeof step.count === 'number' ? step.count : undefined,
      status: (step.status ?? 'pending') as DailyPlanStep['status'],
      activityId: (step.activity_id ?? step.activityId) as string | undefined
    }))
  };
}
