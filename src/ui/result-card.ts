/**
 * Result-card entry points for the shared share dialog.
 */

import { isExcludedShareUrl } from '../services/native-share.js';
import type { ResultCardModel } from '../services/result-card.js';
import {
  closeShareDialog,
  mountResultShare,
  mountShareDialog,
  openResultShare
} from './share-dialog.js';

function pageAllowsShare(): boolean {
  return !isExcludedShareUrl(window.location.pathname, window.location.search);
}

export function closeResultCard(): void {
  closeShareDialog();
}

export function openResultCard(model: ResultCardModel, trigger?: HTMLElement | null): void {
  openResultShare({
    kind: 'drill',
    campaign: 'drill',
    title: model.drillName,
    text: model.invitationText,
    url: model.invitationUrl,
    ...(model.drill ? { drill: model.drill } : {})
  }, model, trigger);
}

export function mountResultCard(host: HTMLElement | null, model: ResultCardModel): void {
  mountResultShare(host, { drill: model.drill ?? undefined }, model);
}

export function clearResultCard(host: HTMLElement | null): void {
  host?.replaceChildren();
}

export function mountResultCardUi(): void {
  mountShareDialog();
  if (!pageAllowsShare()) closeResultCard();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountResultCardUi());
  } else {
    mountResultCardUi();
  }
}
