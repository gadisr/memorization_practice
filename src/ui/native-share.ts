/**
 * Footer and site sharing entry points.
 * Result screens use the same dialog through mountResultShare.
 */

import { DrillType } from '../types.js';
import {
  buildSiteShare,
  isExcludedShareUrl,
  type DrillShareInput,
  type SharePayload
} from '../services/native-share.js';
import {
  closeShareDialog,
  mountShareDialog,
  openNativeShare as openUnifiedShare
} from './share-dialog.js';

let mounted = false;

function pageAllowsShare(): boolean {
  return !isExcludedShareUrl(window.location.pathname, window.location.search);
}

function bindTrigger(control: HTMLElement, payload: () => SharePayload): void {
  if (control.dataset.shareBound === '1') return;
  control.dataset.shareBound = '1';
  control.addEventListener('click', () => openUnifiedShare(payload(), control));
}

function mountFooter(): void {
  const button = document.querySelector<HTMLElement>('#main-footer [data-native-share="site"]');
  if (!button) return;
  if (!pageAllowsShare()) {
    button.remove();
    return;
  }
  button.hidden = false;
  bindTrigger(button, () => buildSiteShare());
}

export function closeNativeShare(): void {
  closeShareDialog();
}

export function openNativeShare(payload: SharePayload, trigger?: HTMLElement | null): void {
  openUnifiedShare(payload, trigger);
}

export function mountResultNativeShare(host: HTMLElement | null, _input: DrillShareInput): void {
  host?.replaceChildren();
}

export function clearResultNativeShare(host: HTMLElement | null): void {
  host?.replaceChildren();
}

export function mountNativeShare(): void {
  mountShareDialog();
  if (mounted) {
    mountFooter();
    return;
  }
  mounted = true;
  if (!pageAllowsShare()) {
    document.querySelectorAll('[data-native-share]').forEach(node => node.remove());
    closeNativeShare();
    return;
  }
  mountFooter();
  window.addEventListener('popstate', () => closeNativeShare());
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountNativeShare());
  } else {
    mountNativeShare();
  }
}

export function resultShareInput(drill: DrillType | string, count?: number): DrillShareInput {
  return { drill, count };
}
