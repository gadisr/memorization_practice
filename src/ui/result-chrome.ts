/**
 * Compact result summary, save status and focus for every graded family.
 */

import type { SaveStatus } from '../services/result-summary.js';
import { formatSaveStatus, resultSummaryLines, type ResultSummaryInput } from '../services/result-summary.js';

export function paintResultSummary(hostId: string, input: ResultSummaryInput): HTMLElement | null {
  const host = document.getElementById(hostId);
  if (!host) return null;
  host.replaceChildren();
  host.classList.remove('hidden');
  host.tabIndex = -1;
  resultSummaryLines(input).forEach(line => {
    const row = document.createElement('p');
    row.textContent = line;
    host.append(row);
  });
  return host;
}

export function paintSaveStatus(hostId: string, status: SaveStatus): void {
  const host = document.getElementById(hostId);
  if (!host) return;
  host.classList.remove('hidden');
  host.dataset.saveStatus = status;
  host.textContent = formatSaveStatus(status);
}

export function focusResultSummary(host: HTMLElement | null): void {
  host?.focus();
}

export function currentSaveStatus(isAuthenticated: boolean, pending: boolean, failed: boolean): SaveStatus {
  if (failed) return 'failed';
  if (pending) return isAuthenticated ? 'pending-sync' : 'saving';
  return isAuthenticated ? 'saved' : 'saved-device';
}
