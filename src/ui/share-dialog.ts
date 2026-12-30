/**
 * One share dialog per document.
 * Result screens offer result and invitation modes; the footer shares the site.
 */

import {
  buildDrillShare,
  buildSiteShare,
  cleanShareDestination,
  isExcludedShareUrl,
  shareCopyText,
  shareGesturePayload,
  sharePreviewText,
  type DrillShareInput,
  type SharePayload
} from '../services/native-share.js';
import {
  RESULT_CARD_FILENAME,
  cardLayoutSize,
  encodeResultCardPng,
  resultCardCopyText,
  type ResultCardLayout,
  type ResultCardModel
} from '../services/result-card.js';
import { trackShareAction, trackShareOpened } from '../services/share-referral.js';

const DIALOG_ID = 'native-share-dialog';

type ShareMode = 'site' | 'result' | 'invite';

let opener: HTMLElement | null = null;
let mode: ShareMode = 'site';
let invitation: SharePayload | null = null;
let activeModel: ResultCardModel | null = null;
let layout: ResultCardLayout = 'square';
let previewUrl: string | null = null;
let preparedFile: File | null = null;
let generation = 0;
let busy = false;
let bound = false;

function pageAllowsShare(): boolean {
  return !isExcludedShareUrl(window.location.pathname, window.location.search);
}

function dialog(): HTMLDialogElement | null {
  return document.getElementById(DIALOG_ID) as HTMLDialogElement | null;
}

function statusNode(): HTMLElement | null {
  return document.getElementById('native-share-status');
}

function setStatus(message: string): void {
  const node = statusNode();
  if (node) node.textContent = message;
}

function previewText(text: string, url: string): string {
  return text.split(url).join(cleanShareDestination(url));
}

function releasePreview(): void {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  preparedFile = null;
  const image = document.getElementById('result-card-preview') as HTMLImageElement | null;
  if (image) {
    image.removeAttribute('src');
    image.alt = '';
  }
}

function nativeTextShareAvailable(payload: SharePayload): boolean {
  if (typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare === 'function') {
    try {
      return navigator.canShare(shareGesturePayload(payload));
    } catch {
      return false;
    }
  }
  return true;
}

function fileShareData(): ShareData {
  const files = preparedFile ? [preparedFile] : [];
  return {
    title: activeModel?.drillName ?? 'BlindfoldCubing',
    text: activeModel ? previewWithoutDuplicate(resultCardCopyText(activeModel), activeModel.invitationUrl) : '',
    files
  };
}

function previewWithoutDuplicate(text: string, url: string): string {
  const first = text.indexOf(url);
  if (first < 0) return text;
  const before = text.slice(0, first + url.length);
  const after = text.slice(first + url.length).split(url).join('');
  return `${before}${after}`.replace(/\n{3,}/g, '\n\n');
}

function fileShareAvailable(): boolean {
  if (!preparedFile || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare === 'function') {
    try {
      return navigator.canShare(fileShareData());
    } catch {
      return false;
    }
  }
  return false;
}

function clipboardAvailable(): boolean {
  return typeof navigator.clipboard?.writeText === 'function';
}

function currentPayload(): SharePayload | null {
  if (mode === 'result' && activeModel) {
    return {
      kind: 'drill',
      campaign: 'drill',
      title: activeModel.drillName,
      text: resultCardCopyText(activeModel),
      url: activeModel.invitationUrl,
      ...(activeModel.drill ? { drill: activeModel.drill } : {})
    };
  }
  return invitation;
}

function setBusy(next: boolean): void {
  busy = next;
  dialog()?.querySelectorAll<HTMLButtonElement>('button[data-share-action], button[data-card-action]').forEach(button => {
    button.disabled = next;
  });
}

function paintLayoutButtons(): void {
  dialog()?.querySelectorAll<HTMLButtonElement>('[data-card-layout]').forEach(button => {
    const selected = button.dataset.cardLayout === layout;
    button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    button.classList.toggle('is-selected', selected);
  });
}

function paintMode(): void {
  const node = dialog();
  if (!node) return;
  const resultPanel = document.getElementById('share-result-panel');
  const invitePanel = document.getElementById('share-invite-panel');
  const modes = document.getElementById('share-mode-switch');
  const title = document.getElementById('native-share-title');
  const resultEligible = activeModel?.kind === 'result';
  if (modes) modes.hidden = mode === 'site';
  node.querySelectorAll<HTMLButtonElement>('[data-share-mode]').forEach(button => {
    const selected = button.dataset.shareMode === mode;
    button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    button.hidden = button.dataset.shareMode === 'result' && !resultEligible;
  });
  if (resultPanel) resultPanel.hidden = mode !== 'result';
  if (invitePanel) invitePanel.hidden = mode === 'result';
  if (title) {
    title.textContent = mode === 'site' ? 'Share site' : 'Share';
  }
  const shareButton = document.getElementById('native-share-native') as HTMLButtonElement | null;
  const cardShare = document.getElementById('result-card-share') as HTMLButtonElement | null;
  const payload = currentPayload();
  if (shareButton) {
    const available = mode !== 'result' && payload ? nativeTextShareAvailable(payload) : false;
    shareButton.hidden = !available;
    shareButton.classList.toggle('hidden', !available);
  }
  if (cardShare) {
    const available = mode === 'result' && fileShareAvailable();
    cardShare.hidden = !available;
    cardShare.classList.toggle('hidden', !available);
  }
  paintLayoutButtons();
}

function paintInvitation(payload: SharePayload): void {
  const text = document.getElementById('native-share-text') as HTMLTextAreaElement | null;
  const url = document.getElementById('native-share-url') as HTMLInputElement | null;
  if (text) text.value = sharePreviewText(payload);
  if (url) url.value = cleanShareDestination(payload.url);
}

function paintResult(model: ResultCardModel): void {
  const text = document.getElementById('result-card-text') as HTMLTextAreaElement | null;
  const url = document.getElementById('result-card-url') as HTMLInputElement | null;
  const heading = document.getElementById('result-card-drill');
  if (heading) heading.textContent = model.drillName;
  if (text) text.value = previewText(resultCardCopyText(model), model.invitationUrl);
  if (url) url.value = cleanShareDestination(model.invitationUrl);
}

async function preparePreview(token: number): Promise<void> {
  if (!activeModel || activeModel.kind !== 'result') return;
  try {
    const blob = await encodeResultCardPng(activeModel, layout);
    if (token !== generation) return;
    releasePreview();
    preparedFile = new File([blob], RESULT_CARD_FILENAME, { type: 'image/png' });
    previewUrl = URL.createObjectURL(blob);
    const image = document.getElementById('result-card-preview') as HTMLImageElement | null;
    if (image) {
      image.src = previewUrl;
      image.alt = `${activeModel.drillName} result card`;
      image.dataset.resultCardPreview = '1';
    }
    const size = cardLayoutSize(layout);
    image?.setAttribute('width', String(Math.min(size.width, 320)));
    paintMode();
    setStatus('');
  } catch {
    if (token !== generation) return;
    releasePreview();
    paintMode();
    setStatus('The image could not be prepared. You can still copy the text or download after Retry.');
  }
}

function ensureDialog(): HTMLDialogElement {
  const existing = dialog();
  if (existing) return existing;

  const node = document.createElement('dialog');
  node.id = DIALOG_ID;
  node.setAttribute('role', 'dialog');
  node.setAttribute('aria-modal', 'true');
  node.setAttribute('aria-labelledby', 'native-share-title');
  node.innerHTML = `
    <form method="dialog" class="native-share-panel">
      <div class="share-dialog-header">
        <h2 id="native-share-title">Share</h2>
        <button type="button" id="native-share-close">Close</button>
      </div>
      <p id="share-mode-switch" class="share-mode-switch" hidden>
        <button type="button" data-share-mode="result">Share my result</button>
        <button type="button" data-share-mode="invite">Invite someone to practice</button>
      </p>
      <div id="share-result-panel" hidden>
        <p id="result-card-drill"></p>
        <img id="result-card-preview" data-result-card-preview alt="" />
        <p class="result-card-sizes">
          <button type="button" data-card-layout="square">Square</button>
          <button type="button" data-card-layout="story">Story</button>
        </p>
        <label for="result-card-text">Result text</label>
        <textarea id="result-card-text" data-result-card-text readonly rows="5"></textarea>
        <label for="result-card-url">Destination</label>
        <input id="result-card-url" data-result-card-url readonly>
        <p class="result-card-actions">
          <button type="button" id="result-card-share" data-card-action="share">Share</button>
          <button type="button" data-card-action="download">Download PNG</button>
          <button type="button" data-card-action="copy-text">Copy text</button>
          <button type="button" data-card-action="copy-link">Copy link</button>
        </p>
      </div>
      <div id="share-invite-panel">
        <p>Review the text and destination before you share. This invitation does not include scores, notes or the current page address.</p>
        <label for="native-share-text">Share text</label>
        <textarea id="native-share-text" data-share-text readonly rows="4"></textarea>
        <label for="native-share-url">Destination</label>
        <input id="native-share-url" data-share-url readonly>
        <p class="native-share-actions">
          <button type="button" id="native-share-native" data-share-action="share">Share</button>
          <button type="button" data-share-action="copy-link">Copy link</button>
          <button type="button" data-share-action="copy-text">Copy text</button>
        </p>
      </div>
      <p id="native-share-status" role="status"></p>
    </form>
  `;
  document.body.append(node);

  node.querySelector('#native-share-close')?.addEventListener('click', () => closeShareDialog());
  node.querySelector('[data-share-mode="result"]')?.addEventListener('click', () => switchMode('result'));
  node.querySelector('[data-share-mode="invite"]')?.addEventListener('click', () => switchMode('invite'));
  node.querySelector('[data-card-layout="square"]')?.addEventListener('click', () => {
    void switchLayout('square');
  });
  node.querySelector('[data-card-layout="story"]')?.addEventListener('click', () => {
    void switchLayout('story');
  });
  node.querySelector('[data-share-action="share"]')?.addEventListener('click', () => {
    void runInviteShare();
  });
  node.querySelector('[data-share-action="copy-link"]')?.addEventListener('click', () => {
    void copyValue(invitation?.url ?? '', 'Link copied', 'copy_link');
  });
  node.querySelector('[data-share-action="copy-text"]')?.addEventListener('click', () => {
    void copyValue(invitation ? shareCopyText(invitation) : '', 'Text copied', 'copy_text');
  });
  node.querySelector('[data-card-action="share"]')?.addEventListener('click', () => {
    void runResultShare();
  });
  node.querySelector('[data-card-action="download"]')?.addEventListener('click', () => {
    downloadPng();
  });
  node.querySelector('[data-card-action="copy-text"]')?.addEventListener('click', () => {
    const model = activeModel;
    void copyValue(model ? previewWithoutDuplicate(resultCardCopyText(model), model.invitationUrl) : '', 'Text copied', 'copy_text');
  });
  node.querySelector('[data-card-action="copy-link"]')?.addEventListener('click', () => {
    void copyValue(activeModel?.invitationUrl ?? '', 'Link copied', 'copy_link');
  });
  node.addEventListener('cancel', event => {
    event.preventDefault();
    closeShareDialog();
  });
  node.addEventListener('close', () => {
    opener?.focus();
  });
  return node;
}

function switchMode(next: ShareMode): void {
  if (next === 'result' && activeModel?.kind !== 'result') return;
  mode = next;
  paintMode();
  if (mode === 'result' && activeModel) {
    paintResult(activeModel);
    generation += 1;
    setStatus('Preparing image…');
    void preparePreview(generation);
  } else if (invitation) {
    paintInvitation(invitation);
  }
}

async function switchLayout(next: ResultCardLayout): Promise<void> {
  layout = next;
  generation += 1;
  paintLayoutButtons();
  await preparePreview(generation);
}

async function runInviteShare(): Promise<void> {
  const payload = invitation;
  if (busy || !payload) return;
  if (!nativeTextShareAvailable(payload)) {
    setStatus('Sharing is unavailable in this browser. Copy the link or select the text.');
    return;
  }
  setBusy(true);
  try {
    await navigator.share(shareGesturePayload(payload));
    trackShareAction({
      placement: payload.kind === 'site' ? 'footer' : 'result',
      kind: payload.kind,
      action: 'share',
      ...(payload.drill ? { drill: payload.drill } : {})
    });
    setStatus('Share sheet closed.');
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'AbortError') setStatus('Share cancelled. You can copy the link or text instead.');
    else setStatus('Share was not completed. Copy the link or select the text.');
  } finally {
    setBusy(false);
  }
}

async function runResultShare(): Promise<void> {
  if (busy || !activeModel) return;
  if (!preparedFile) {
    setStatus('The image is still preparing. Download PNG remains available.');
    return;
  }
  if (!fileShareAvailable()) {
    setStatus('File sharing is unavailable. Download the PNG or copy the text.');
    return;
  }
  setBusy(true);
  try {
    await navigator.share(fileShareData());
    trackShareAction({
      placement: 'result',
      kind: 'result',
      action: 'share',
      ...(activeModel.drill ? { drill: activeModel.drill } : {})
    });
    setStatus('Share sheet closed.');
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'AbortError') setStatus('Share cancelled. You can download the PNG or copy the text.');
    else setStatus('Share was not completed. Download the PNG or copy the text.');
  } finally {
    setBusy(false);
  }
}

function downloadPng(): void {
  if (!preparedFile || !previewUrl) {
    setStatus('The image is not ready yet. Copy the text or try again.');
    return;
  }
  const link = document.createElement('a');
  link.href = previewUrl;
  link.download = RESULT_CARD_FILENAME;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  trackShareAction({
    placement: 'result',
    kind: 'result',
    action: 'download',
    ...(activeModel?.drill ? { drill: activeModel.drill } : {})
  });
  setStatus('PNG download started.');
}

async function copyValue(value: string, success: string, action: 'copy_link' | 'copy_text'): Promise<void> {
  if (busy || !value) return;
  setBusy(true);
  try {
    if (!clipboardAvailable()) {
      setStatus('Clipboard is unavailable. Select the text below to copy it.');
      return;
    }
    await navigator.clipboard.writeText(value);
    const payload = currentPayload();
    trackShareAction({
      placement: payload?.kind === 'site' ? 'footer' : 'result',
      kind: mode === 'result' ? 'result' : (payload?.kind ?? 'drill'),
      action,
      ...(payload?.drill ? { drill: payload.drill } : {})
    });
    setStatus(success);
  } catch {
    setStatus('Copy failed. Select the text below to copy it.');
  } finally {
    setBusy(false);
  }
}

function openDialog(trigger?: HTMLElement | null): void {
  const node = ensureDialog();
  opener = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  paintMode();
  if (!node.open) {
    node.showModal();
    const payload = currentPayload();
    trackShareOpened({
      placement: mode === 'site' ? 'footer' : 'result',
      kind: mode === 'result' ? 'result' : (payload?.kind ?? 'drill'),
      ...(payload?.drill ? { drill: payload.drill } : {})
    });
  }
  document.getElementById('native-share-close')?.focus();
}

export function closeShareDialog(): void {
  generation += 1;
  activeModel = null;
  invitation = null;
  releasePreview();
  const node = dialog();
  if (node?.open) node.close();
}

export function openSiteShare(trigger?: HTMLElement | null): void {
  if (!pageAllowsShare()) return;
  invitation = buildSiteShare();
  activeModel = null;
  mode = 'site';
  paintInvitation(invitation);
  setStatus('');
  openDialog(trigger);
}

export function openResultShare(
  payload: SharePayload,
  model: ResultCardModel | null,
  trigger?: HTMLElement | null
): void {
  if (!pageAllowsShare()) return;
  invitation = payload;
  activeModel = model;
  layout = 'square';
  generation += 1;
  const resultEligible = model?.kind === 'result';
  mode = resultEligible ? 'result' : 'invite';
  if (resultEligible && model) {
    paintResult(model);
    setStatus('Preparing image…');
    void preparePreview(generation);
  } else {
    paintInvitation(payload);
    setStatus('');
  }
  openDialog(trigger);
}

export function openNativeShare(payload: SharePayload, trigger?: HTMLElement | null): void {
  if (payload.kind === 'site') openSiteShare(trigger);
  else openResultShare(payload, null, trigger);
}

export function mountResultShare(
  host: HTMLElement | null,
  input: DrillShareInput,
  model?: ResultCardModel | null
): void {
  if (!host) return;
  host.replaceChildren();
  if (!pageAllowsShare()) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'product-feedback-quiet';
  button.dataset.resultShare = 'result';
  button.textContent = 'Share';
  const card = model ?? null;
  const payload = card
    ? {
      kind: 'drill' as const,
      campaign: 'drill' as const,
      title: card.drillName,
      text: card.invitationText,
      url: card.invitationUrl,
      ...(card.drill ? { drill: card.drill } : {})
    }
    : buildDrillShare(input);
  button.addEventListener('click', () => openResultShare(payload, card, button));
  host.append(button);
}

export function clearResultShare(host: HTMLElement | null): void {
  host?.replaceChildren();
}

export function mountShareDialog(): void {
  if (bound) return;
  bound = true;
  if (!pageAllowsShare()) {
    closeShareDialog();
    return;
  }
  ensureDialog();
  window.addEventListener('popstate', () => closeShareDialog());
}
