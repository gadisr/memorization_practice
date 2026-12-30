/**
 * Keyboard shortcuts handler
 */

export type KeyboardCallback = {
  space?: () => void;
  enter?: () => void;
  escape?: () => void;
  numbers?: (num: number) => void;
  arrowLeft?: () => void;
  arrowRight?: () => void;
};

let currentCallbacks: KeyboardCallback = {};

export function initializeKeyboardHandler(): void {
  document.addEventListener('keydown', handleKeyPress);
}

export function setKeyboardCallbacks(callbacks: KeyboardCallback): void {
  currentCallbacks = callbacks;
}

export function clearKeyboardCallbacks(): void {
  currentCallbacks = {};
}

function isNativeKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(target.closest('button, a[href], summary, [role="button"], [role="link"]'));
}

function handleKeyPress(event: KeyboardEvent): void {
  // Modal dialogs own Escape so a blurred trigger cannot trap the overlay.
  if (event.key === 'Escape' && document.querySelector('dialog[open]')) return;
  // Keep native typing and control activation. Shortcuts apply when focus is elsewhere.
  if (isNativeKeyboardTarget(event.target)) return;

  switch (event.key) {
    case ' ':
      event.preventDefault();
      if (currentCallbacks.space) {
        currentCallbacks.space();
      }
      break;

    case 'Enter':
      event.preventDefault();
      if (currentCallbacks.enter) {
        currentCallbacks.enter();
      }
      break;

    case 'Escape':
      event.preventDefault();
      if (currentCallbacks.escape) {
        currentCallbacks.escape();
      }
      break;

    case '1':
    case '2':
    case '3':
    case '4':
    case '5':
      if (currentCallbacks.numbers) {
        const num = parseInt(event.key, 10);
        currentCallbacks.numbers(num);
      }
      break;

    case 'ArrowLeft':
      event.preventDefault();
      if (currentCallbacks.arrowLeft) {
        currentCallbacks.arrowLeft();
      }
      break;

    case 'ArrowRight':
      event.preventDefault();
      if (currentCallbacks.arrowRight) {
        currentCallbacks.arrowRight();
      }
      break;
  }
}

export function removeKeyboardHandler(): void {
  document.removeEventListener('keydown', handleKeyPress);
}
