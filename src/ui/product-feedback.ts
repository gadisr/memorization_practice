/**
 * One product-feedback dialog per document.
 * Loads Tally only after an explicit click. Never reads private training notes.
 */

import { DrillType } from '../types.js';
import {
  buildTallyEmbedUrl,
  buildTallyPublicUrl,
  currentFeedbackContext,
  isExcludedFeedbackUrl,
  lessonNumberFromHref,
  readConfiguredTallyFormId,
  type FeedbackHelpful,
  type FeedbackPlacement,
  type HiddenFields
} from '../services/product-feedback.js';
import { trackProductFeedbackOpened } from '../services/share-referral.js';

const DIALOG_ID = 'product-feedback-dialog';
let mounted = false;
let opener: HTMLElement | null = null;
let activeFields: HiddenFields = {};

function formId(): string | null {
  return readConfiguredTallyFormId();
}

function pageAllowsFeedback(): boolean {
  return Boolean(formId()) && !isExcludedFeedbackUrl(window.location.pathname, window.location.search);
}

function dialog(): HTMLDialogElement | null {
  return document.getElementById(DIALOG_ID) as HTMLDialogElement | null;
}

function ensureDialog(): HTMLDialogElement {
  const existing = dialog();
  if (existing) return existing;

  const node = document.createElement('dialog');
  node.id = DIALOG_ID;
  node.setAttribute('role', 'dialog');
  node.setAttribute('aria-modal', 'true');
  node.setAttribute('aria-label', 'Give feedback');
  node.setAttribute('aria-labelledby', 'product-feedback-title');
  node.innerHTML = `
    <form method="dialog" class="product-feedback-panel">
      <h2 id="product-feedback-title">Give feedback</h2>
      <p>Help improve BlindfoldCubing. Please do not send sensitive information. Send submits your comment. Closing this dialog does not send a rating.</p>
      <p id="product-feedback-offline" hidden>You appear to be offline. Retry when you are back online, or open the form in a new tab.</p>
      <iframe id="product-feedback-frame" title="BlindfoldCubing product feedback form" referrerpolicy="no-referrer"></iframe>
      <p class="product-feedback-actions">
        <button type="button" id="product-feedback-retry">Retry</button>
        <a id="product-feedback-open" target="_blank" rel="noreferrer noopener">Open form in a new tab</a>
        <button type="button" id="product-feedback-close">Close</button>
      </p>
    </form>
  `;
  document.body.append(node);

  node.querySelector('#product-feedback-close')?.addEventListener('click', () => closeProductFeedback());
  node.querySelector('#product-feedback-retry')?.addEventListener('click', () => loadFrame());
  node.addEventListener('cancel', event => {
    event.preventDefault();
    closeProductFeedback();
  });
  node.addEventListener('close', () => {
    removeFrame();
    opener?.focus();
  });
  return node;
}

function removeFrame(): void {
  const frame = document.getElementById('product-feedback-frame') as HTMLIFrameElement | null;
  if (!frame) return;
  frame.removeAttribute('src');
  frame.hidden = true;
}

function loadFrame(): void {
  const id = formId();
  const frame = document.getElementById('product-feedback-frame') as HTMLIFrameElement | null;
  const offline = document.getElementById('product-feedback-offline');
  const open = document.getElementById('product-feedback-open') as HTMLAnchorElement | null;
  if (!id || !frame || !open) return;

  open.href = buildTallyPublicUrl(id, activeFields);
  if (!navigator.onLine) {
    removeFrame();
    if (offline) offline.hidden = false;
    return;
  }
  if (offline) offline.hidden = true;
  frame.hidden = false;
  frame.src = buildTallyEmbedUrl(id, activeFields);
}

export function closeProductFeedback(): void {
  const node = dialog();
  if (!node) return;
  removeFrame();
  if (node.open) node.close();
}

export function openProductFeedback(placement: FeedbackPlacement, extras: HiddenFields = {}, trigger?: HTMLElement | null): void {
  if (!pageAllowsFeedback()) return;
  const node = ensureDialog();
  opener = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  activeFields = currentFeedbackContext(placement, extras);
  loadFrame();
  if (!node.open) {
    node.showModal();
    trackProductFeedbackOpened(placement);
  }
  document.getElementById('product-feedback-close')?.focus();
}

function reveal(control: HTMLElement | null): void {
  if (!control) return;
  if (!pageAllowsFeedback()) {
    control.remove();
    return;
  }
  control.hidden = false;
}

function bindTrigger(control: HTMLElement, placement: FeedbackPlacement, extras: HiddenFields = {}): void {
  if (control.dataset.productBound === '1') return;
  control.dataset.productBound = '1';
  control.addEventListener('click', () => openProductFeedback(placement, extras, control));
}

function mountFooter(): void {
  const button = document.querySelector<HTMLElement>('#main-footer [data-product-feedback="footer"]');
  reveal(button);
  if (button?.isConnected) bindTrigger(button, 'footer');
}

function mountSettings(): void {
  document.querySelectorAll<HTMLElement>('[data-product-feedback="settings"]').forEach(button => {
    reveal(button);
    if (button.isConnected) bindTrigger(button, 'settings');
  });
}

export function mountLessonHelpful(): void {
  const lesson = lessonNumberFromHref(window.location.pathname);
  if (!lesson || document.getElementById('lesson-helpful')) return;
  if (!pageAllowsFeedback()) return;
  const nav = document.querySelector('.lesson-nav');
  const group = document.createElement('div');
  group.id = 'lesson-helpful';
  group.className = 'lesson-helpful no-print';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-labelledby', 'lesson-helpful-label');
  group.innerHTML = `
    <p id="lesson-helpful-label">Was this lesson helpful?</p>
    <button type="button" data-helpful="yes">Yes</button>
    <button type="button" data-helpful="no">No</button>
    <p>Send submits the answer. Closing this form does not record a vote.</p>
  `;
  group.querySelectorAll<HTMLButtonElement>('button[data-helpful]').forEach(button => {
    button.addEventListener('click', () => {
      openProductFeedback('lesson', { lesson, helpful: button.dataset.helpful as FeedbackHelpful }, button);
    });
  });
  if (nav?.parentElement) nav.insertAdjacentElement('afterend', group);
  else (document.querySelector('main.lesson') || document.body).append(group);
}

export function mountResultProductFeedback(host: HTMLElement | null, drillType: DrillType | string): void {
  if (!host) return;
  host.replaceChildren();
  if (!pageAllowsFeedback()) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'product-feedback-quiet';
  button.dataset.productFeedback = 'result';
  button.textContent = 'Give feedback on this drill';
  button.addEventListener('click', () => {
    openProductFeedback('result', { drill: drillType as DrillType, page: 'drill' }, button);
  });
  host.append(button);
}

export function clearResultProductFeedback(host: HTMLElement | null): void {
  host?.replaceChildren();
}

export function mountProductFeedback(): void {
  if (mounted) {
    mountFooter();
    mountSettings();
    return;
  }
  mounted = true;
  if (!pageAllowsFeedback()) {
    document.querySelectorAll('[data-product-feedback]').forEach(node => node.remove());
    document.getElementById('lesson-helpful')?.remove();
    closeProductFeedback();
    return;
  }
  ensureDialog();
  mountFooter();
  mountSettings();
  mountLessonHelpful();
  window.addEventListener('popstate', () => closeProductFeedback());
  window.addEventListener('offline', () => {
    if (dialog()?.open) loadFrame();
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountProductFeedback());
  } else {
    mountProductFeedback();
  }
}
