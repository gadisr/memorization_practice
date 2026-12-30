/**
 * Active-practice chrome, focus and visual-viewport handling.
 * Keeps the question, progress and Cancel reachable without trapping scroll.
 */

export const ACTIVE_PRACTICE_SCREENS = [
  'notation-screen',
  'session-screen',
  'tracing-screen',
  'smart-cube-screen'
] as const;

export type ActivePracticeScreen = typeof ACTIVE_PRACTICE_SCREENS[number];

export type ViewportSizes = {
  layoutHeight: number;
  visualHeight: number;
};

const PRACTICE_SCREEN_SET = new Set<string>(ACTIVE_PRACTICE_SCREENS);

export function isActivePracticeScreen(screenId: string): boolean {
  return PRACTICE_SCREEN_SET.has(screenId);
}

export function shouldHideResourceFooter(screenId: string): boolean {
  return isActivePracticeScreen(screenId);
}

export function visualViewportHeight(sizes: ViewportSizes): number {
  const visual = sizes.visualHeight > 0 ? sizes.visualHeight : sizes.layoutHeight;
  return sizes.layoutHeight > 0 ? Math.min(visual, sizes.layoutHeight) : visual;
}

export function isReducedViewport(sizes: ViewportSizes): boolean {
  return visualViewportHeight(sizes) < sizes.layoutHeight - 80;
}

function visibleScreenId(): string | undefined {
  return document.querySelector('.screen:not(.hidden)')?.id;
}

function tracingResultsOpen(): boolean {
  const results = document.getElementById('tracing-results');
  if (!results) return false;
  return results.style.display !== 'none' && getComputedStyle(results).display !== 'none';
}

function smartCubePracticeActive(): boolean {
  const phase = document.getElementById('smart-cube-screen')?.dataset.practicePhase;
  return phase === 'memo' || phase === 'execute';
}

export function practiceChromeIsActive(screenId = visibleScreenId() ?? ''): boolean {
  if (!isActivePracticeScreen(screenId)) return false;
  if (screenId === 'tracing-screen') return !tracingResultsOpen();
  if (screenId === 'smart-cube-screen') return smartCubePracticeActive();
  return true;
}

function readViewportSizes(): ViewportSizes {
  const layoutHeight = window.innerHeight;
  const visualHeight = window.visualViewport?.height ?? layoutHeight;
  return { layoutHeight, visualHeight };
}

export function syncVisualViewportVars(): void {
  const sizes = readViewportSizes();
  const height = visualViewportHeight(sizes);
  const offset = window.visualViewport?.offsetTop ?? 0;
  const root = document.documentElement;
  root.style.setProperty('--visual-viewport-height', `${height}px`);
  root.style.setProperty('--visual-viewport-offset', `${offset}px`);
  const nav = document.getElementById('main-navigation');
  const navHeight = practiceChromeIsActive() && nav ? Math.ceil(nav.getBoundingClientRect().height) : 0;
  root.style.setProperty('--practice-nav-height', `${navHeight || 52}px`);
  const constrained = isReducedViewport(sizes) || sizes.layoutHeight <= 430;
  root.classList.toggle('practice-keyboard', constrained && practiceChromeIsActive());
}

export function resetTrainingScroll(): void {
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  document.querySelectorAll<HTMLElement>('.practice-stage').forEach(stage => {
    stage.scrollTop = 0;
  });
}

export function syncTrainingChrome(screenId = visibleScreenId() ?? ''): void {
  const active = practiceChromeIsActive(screenId);
  document.documentElement.classList.toggle('practice-active', active);
  document.body.classList.toggle('practice-active', active);
  syncVisualViewportVars();
}

function contextNodes(): HTMLElement[] {
  return [
    'notation-counter',
    'cancel-notation-btn',
    'notation-prompt',
    'pair-counter',
    'cancel-session-btn',
    'cancel-btn',
    'smart-cube-cancel',
    'back-to-menu'
  ].flatMap(id => {
    const node = document.getElementById(id);
    return node ? [node] : [];
  });
}

function viewportIsConstrained(sizes = readViewportSizes()): boolean {
  return isReducedViewport(sizes) || sizes.layoutHeight <= 430;
}

function actionNodes(): HTMLElement[] {
  return [
    'notation-input',
    'notation-submit',
    'next-btn',
    'submit-tracing',
    'tracing-sequence'
  ].flatMap(id => {
    const node = document.getElementById(id);
    return node ? [node] : [];
  });
}

function nodeEscapedViewport(node: HTMLElement, viewTop: number, viewBottom: number): boolean {
  const rect = node.getBoundingClientRect();
  return rect.bottom > viewBottom - 4 || rect.top < viewTop + 4;
}

function keepPracticeContextVisible(field: HTMLElement): void {
  const sizes = readViewportSizes();
  const viewTop = window.visualViewport?.offsetTop ?? 0;
  const viewBottom = viewTop + visualViewportHeight(sizes);
  const tracked = [field, ...actionNodes()];
  tracked.forEach(node => {
    if (nodeEscapedViewport(node, viewTop, viewBottom)) {
      node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });
  const actionsOut = actionNodes().some(node => nodeEscapedViewport(node, viewTop, viewBottom));
  if (!viewportIsConstrained(sizes) && !actionsOut) {
    const escaped = contextNodes().some(node => {
      const rect = node.getBoundingClientRect();
      return rect.bottom < viewTop || rect.top > viewBottom;
    });
    if (escaped) resetTrainingScroll();
  }
}

export function focusPracticeField(element: HTMLElement | null): void {
  if (!element) return;
  element.focus({ preventScroll: true });
  keepPracticeContextVisible(element);
}

let viewportBound = false;

export function bindTrainingViewport(): void {
  if (viewportBound) return;
  viewportBound = true;
  const refresh = () => {
    syncVisualViewportVars();
    const active = document.activeElement;
    if (practiceChromeIsActive() && active instanceof HTMLElement && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      keepPracticeContextVisible(active);
    }
  };
  window.addEventListener('resize', refresh);
  window.visualViewport?.addEventListener('resize', refresh);
  window.visualViewport?.addEventListener('scroll', refresh);
  document.getElementById('notation-speffz-hint')?.addEventListener('toggle', () => {
    const input = document.getElementById('notation-input');
    if (input instanceof HTMLElement) keepPracticeContextVisible(input);
  });
  syncVisualViewportVars();
}
