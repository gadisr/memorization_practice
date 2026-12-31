/**
 * Self-confirmed physical practice on Lessons 6–9. A normal cube is enough.
 */

import { recordSkillEvidence, readSkillEvidence } from '../storage/attempt-journal-local.js';
import { readActiveAccountId } from '../storage/course-progress-local.js';
import type { SkillKind } from '../services/attempt-journal.js';

const ODD_SCRAMBLE = "F R2 B D' F' B'";
const EVEN_SCRAMBLE = "F R2 B' D2 F' B";

function statusLine(id: string): HTMLElement {
  const existing = document.getElementById(id);
  if (existing) return existing;
  const status = document.createElement('p');
  status.id = id;
  status.setAttribute('role', 'status');
  return status;
}

function confirmButton(id: string, label: string, kind: SkillKind, sync: () => Promise<boolean>): HTMLElement {
  const wrap = document.createElement('p');
  wrap.className = 'no-print';
  const control = document.createElement('button');
  control.type = 'button';
  control.id = id;
  control.className = 'button';
  const status = statusLine('skill-evidence-status');
  const render = (): void => {
    const saved = readSkillEvidence(readActiveAccountId()).some(row => row.kind === kind && row.confirmed);
    control.textContent = saved ? 'Saved. Nice work.' : label;
    if (saved) control.setAttribute('aria-disabled', 'true');
    status.textContent = saved ? 'Saved on this device.' : '';
  };
  control.addEventListener('click', () => {
    recordSkillEvidence(readActiveAccountId(), { kind, confirmed: true });
    render();
    void sync();
  });
  wrap.append(control, status);
  render();
  return wrap;
}

function parityCheck(
  prefix: 'odd' | 'even',
  scramble: string,
  expected: 'odd' | 'even',
  sync: () => Promise<boolean>
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'no-print';
  const prompt = document.createElement('p');
  prompt.textContent = `On ${scramble}, is the edge letter count odd or even?`;
  const select = document.createElement('select');
  select.id = `parity-${prefix}-choice`;
  ['', 'odd', 'even'].forEach(value => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value ? value[0].toUpperCase() + value.slice(1) : 'Choose';
    select.append(option);
  });
  const submit = document.createElement('button');
  submit.type = 'button';
  submit.id = `parity-${prefix}-submit`;
  submit.className = 'button';
  submit.textContent = 'Check';
  const status = statusLine(`parity-${prefix}-status`);
  submit.addEventListener('click', () => {
    if (select.value !== expected) {
      status.textContent = `That count is ${expected}. Count the edge letters again.`;
      return;
    }
    recordSkillEvidence(readActiveAccountId(), {
      kind: prefix === 'odd' ? 'parity-odd' : 'parity-even',
      confirmed: true,
      scramble
    });
    status.textContent = `Yes, the count is ${expected}.`;
    void sync();
  });
  wrap.append(prompt, select, submit, status);
  return wrap;
}

export function mountSkillEvidence(lessonNumber: number | null, sync: () => Promise<boolean>): void {
  if (!lessonNumber || document.getElementById('skill-evidence')) return;
  const section = document.createElement('section');
  section.id = 'skill-evidence';
  section.className = 'no-print';
  if (lessonNumber === 6) {
    section.append(confirmButton(
      'confirm-edge-execution',
      'I executed a written edge memo with eyes open',
      'execution-edges',
      sync
    ));
  } else if (lessonNumber === 7) {
    section.append(confirmButton(
      'confirm-corner-execution',
      'I executed a written corner memo with eyes open',
      'execution-corners',
      sync
    ));
  } else if (lessonNumber === 8) {
    section.append(
      parityCheck('odd', ODD_SCRAMBLE, 'odd', sync),
      parityCheck('even', EVEN_SCRAMBLE, 'even', sync),
      confirmButton('confirm-parity-practice', 'I practiced the parity fix', 'parity-practice', sync)
    );
  } else {
    return;
  }
  const host = lessonNumber === 8 ? document.getElementById('parity-decision') : null;
  (host || document.querySelector('main.lesson') || document.body).append(section);
}
