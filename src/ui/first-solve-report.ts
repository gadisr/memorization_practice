/**
 * The "first blind solve" button on Lessons 9 and 10. Both lessons report the same milestone.
 * Does not load Firebase. Signed-in pages pass a sync that does.
 */

import { trackEvent } from '../services/analytics.js';
import { recordMeasurementFromActivity } from '../services/measurement.js';
import { FIRST_SOLVE_LESSON, PRACTICE_LESSON } from '../services/learning-path.js';
import { readActiveAccountId } from '../storage/course-progress-local.js';
import { findFirstSolve, recordFirstSolve } from '../storage/practice-activity-local.js';
import type { SolveSource } from '../types.js';

const SOURCE_BY_LESSON: Record<number, SolveSource> = {
  [FIRST_SOLVE_LESSON]: 'lesson-9',
  [PRACTICE_LESSON]: 'lesson-10'
};

function savedMessage(): string {
  const uid = readActiveAccountId();
  if (!uid) return 'Saved on this device.';
  return findFirstSolve(uid)?.sync === 'synced'
    ? 'Saved to your account.'
    : 'Completed on this device. Waiting to sync to your account.';
}

export function mountFirstSolveReport(lessonNumber: number | null, sync: () => Promise<boolean>): void {
  const source = lessonNumber === null ? undefined : SOURCE_BY_LESSON[lessonNumber];
  if (!source || document.getElementById('first-blind-solve-report')) return;

  const wrap = document.createElement('p');
  wrap.className = 'no-print';
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'first-blind-solve-report';
  button.className = 'button';
  const status = document.createElement('span');
  status.id = 'first-blind-solve-status';
  status.setAttribute('role', 'status');

  const render = (): void => {
    const isReported = findFirstSolve(readActiveAccountId()) !== null;
    button.textContent = isReported ? 'Logged. Nice work.' : 'I did my first blind solve';
    // aria-disabled keeps keyboard focus on the button after it is pressed
    if (isReported) button.setAttribute('aria-disabled', 'true');
    else button.removeAttribute('aria-disabled');
    status.textContent = isReported ? ` ${savedMessage()}` : '';
  };
  const syncAccount = (): void => {
    if (readActiveAccountId()) void sync().then(render, render);
  };

  button.addEventListener('click', () => {
    const { isStored, isNew } = recordFirstSolve(readActiveAccountId(), source);
    if (!isStored) {
      status.textContent = ' Could not save this. Free some browser storage and try again.';
      return;
    }
    if (isNew) {
      trackEvent('first_blind_solve_report', { placement: source });
      const recorded = findFirstSolve(readActiveAccountId());
      if (recorded) recordMeasurementFromActivity(recorded.activity, readActiveAccountId());
    }
    render();
    if (isNew) syncAccount();
  });

  wrap.append(button, status);
  (document.querySelector('main.lesson') || document.body).append(wrap);
  document.addEventListener('guided-attempt-saved', render);
  render();
  syncAccount();
}
