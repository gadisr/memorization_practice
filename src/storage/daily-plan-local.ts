/**
 * One snapshotted daily plan per owner, local date and budget.
 * Completed steps stay immutable. Guests stay on this device.
 */

import type { KeyValueStore } from '../services/learning-path.js';
import type { DailyPlan, PlanBudget } from '../services/daily-plan.js';
import { browserStore } from './practice-activity-local.js';

const STORE_KEY = 'bld_daily_plan_v1';
const STORE_VERSION = 1;

interface PlanStore {
  version: number;
  guestKey?: string;
  importedBy?: string;
  plans: DailyPlan[];
}

function ownerKey(owner: string | null): string {
  return owner ? `${STORE_KEY}:${owner}` : STORE_KEY;
}

function readStore(owner: string | null, store: KeyValueStore): PlanStore {
  try {
    const raw = store.getItem(ownerKey(owner));
    const parsed = raw ? JSON.parse(raw) as PlanStore : null;
    if (!parsed || parsed.version !== STORE_VERSION || !Array.isArray(parsed.plans)) {
      return { version: STORE_VERSION, plans: [] };
    }
    return parsed;
  } catch {
    return { version: STORE_VERSION, plans: [] };
  }
}

function writeStore(owner: string | null, data: PlanStore, store: KeyValueStore): boolean {
  try {
    store.setItem(ownerKey(owner), JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function readDailyPlan(
  owner: string | null,
  localDate: string,
  store: KeyValueStore = browserStore,
  budget: PlanBudget = 'standard'
): DailyPlan | null {
  return readStore(owner, store).plans.find(plan => plan.localDate === localDate && plan.budget === budget) ?? null;
}

export function writeDailyPlan(owner: string | null, plan: DailyPlan, store: KeyValueStore = browserStore): boolean {
  const data = readStore(owner, store);
  const index = data.plans.findIndex(existing => existing.localDate === plan.localDate && existing.budget === plan.budget);
  const next = { ...plan, owner, sync: owner ? plan.sync ?? 'pending' : 'local' as const };
  if (index >= 0) data.plans[index] = next;
  else data.plans.push(next);
  return writeStore(owner, data, store);
}

export function readStoredPlans(owner: string | null, store: KeyValueStore = browserStore): DailyPlan[] {
  return readStore(owner, store).plans;
}

export function markPlanSynced(owner: string, planId: string, store: KeyValueStore = browserStore): void {
  const data = readStore(owner, store);
  data.plans = data.plans.map(plan => plan.planId === planId ? { ...plan, sync: 'synced' } : plan);
  writeStore(owner, data, store);
}

export function mergeRemotePlan(owner: string, remote: DailyPlan, store: KeyValueStore = browserStore): DailyPlan {
  const local = readDailyPlan(owner, remote.localDate, store, remote.budget);
  if (!local) {
    writeDailyPlan(owner, { ...remote, owner, sync: 'synced' }, store);
    return remote;
  }
  const steps = local.steps.map(step => {
    if (step.status === 'completed') return step;
    const incoming = remote.steps.find(item => item.id === step.id);
    if (incoming?.status === 'completed') return { ...step, status: 'completed' as const, activityId: incoming.activityId };
    if (incoming?.status === 'skipped' && step.status === 'pending') return { ...step, status: 'skipped' as const };
    return step;
  });
  const merged = {
    ...local,
    steps,
    skippedAll: steps.length > 0 && steps.every(step => step.status === 'skipped'),
    sync: 'synced' as const
  };
  writeDailyPlan(owner, merged, store);
  return merged;
}

/** Give a guest plan to one account. A second account receives nothing. */
export function claimGuestPlan(uid: string, store: KeyValueStore = browserStore): number {
  const guest = readStore(null, store);
  if (guest.importedBy || guest.plans.length === 0) return 0;
  const account = readStore(uid, store);
  let added = 0;
  for (const plan of guest.plans) {
    const exists = account.plans.some(existing => existing.localDate === plan.localDate && existing.budget === plan.budget);
    if (exists) continue;
    account.plans.push({ ...plan, owner: uid, sync: 'pending' });
    added += 1;
  }
  writeStore(uid, account, store);
  writeStore(null, { ...guest, importedBy: uid, plans: guest.plans }, store);
  return added;
}
