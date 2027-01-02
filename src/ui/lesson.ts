// Fills the lesson pages: <figure data-cube> becomes a diagram, <div data-moves> becomes an animated cube

import { drawEdgeWalk } from './edge-walk.js';
import { applyMovesToFacelets, SOLVED_FACELETS } from '../services/cube-facelets.js';
import { applyLetter } from '../services/execution-tracker.js';
import { PARITY_ALGORITHM } from '../services/move-applier.js';
import { renderCubeDiagram, type LetterFilter } from './cube-diagram.js';
import { LETTER_ORIENTATIONS, toAnimCubeFacelets, toAnimCubeLetters } from './animcube-view.js';
import {
  applySessionCampaign,
  bindCtaClicks,
  GA4_MEASUREMENT_ID,
  initializeAnalytics,
  trackCourseSkip,
  trackCourseStartIfNeeded,
  trackEvent,
  trackPageView
} from '../services/analytics.js';
import { captureFromWindow, ensureActivation } from '../services/attribution.js';
import { observeShareReferralFromWindow } from '../services/share-referral.js';
import { flushMeasurementQueue } from '../services/measurement.js';
import { COURSE_LESSONS, LESSON_SKILL_LABEL } from '../services/learning-path.js';
import { markActiveLessonComplete, markActiveLessonVisited, readActiveAccountId } from '../storage/course-progress-local.js';
import { mountFirstSolveReport } from './first-solve-report.js';
import { BLINDFOLD_SOLVE_HREF } from '../services/attempt-journal.js';
import { mountSkillEvidence } from './skill-evidence.js';
import { mountLeadCapture } from './lead-capture.js';
import { bindAffiliateClicks, renderAffiliateSlots } from '../services/affiliate.js';
import { mountProductFeedback } from './product-feedback.js';
import { mountGuidedLessons } from './guided-lessons.js';
import { mountLessonFeedback } from './lesson-feedback.js';
import { bindLandingPracticeClicks } from '../services/landing-practice.js';

// Guests do not load Firebase. Signed-in lesson sync imports it only when an account was last active.
const measurementId = 'G-0S54NJRN55';

declare const AnimCube3: (params: string) => void;

interface AnimCubeWindow {
  acjs_setLetters?: Record<string, (letters: string) => void>;
  acjs_setShowLetters?: Record<string, (show: boolean) => void>;
  acjs_letterOrientations?: Record<string, Record<number, string>>;
}

function animCubeWindow(): AnimCubeWindow {
  return window as unknown as AnimCubeWindow;
}

/** AnimCube3 copies its hooks onto these arrays. Letters cannot go in the param string: a leading space is trimmed and the cube falls back to random letters. */
function prepareAnimCubeHooks(): void {
  const animWindow = animCubeWindow();
  // AnimCube3 only installs a hook when the window property is an array
  animWindow.acjs_setLetters ??= [] as unknown as Record<string, (letters: string) => void>;
  animWindow.acjs_setShowLetters ??= [] as unknown as Record<string, (show: boolean) => void>;
  animWindow.acjs_letterOrientations ??= {};
}

const words = (value: string | undefined): string[] => (value ?? '').split(' ').filter(Boolean);

function letterFilter(value: string | undefined): LetterFilter | undefined {
  if (value === 'off' || value === 'edges' || value === 'corners' || value === 'all') return value;
  return undefined;
}

function parseArrows(value: string | undefined): [string, string][] {
  return words(value).flatMap(pair => {
    const [from, to] = pair.split('>');
    return from && to ? [[from, to] as [string, string]] : [];
  });
}

/** data-cube is the scramble; data-facelets overrides it; data-edges, data-parity and data-corners are then solved in that order */
function diagramState({ cube, facelets, edges, parity, corners }: DOMStringMap): string {
  let state = facelets && facelets.length === 54
    ? facelets
    : applyMovesToFacelets(SOLVED_FACELETS, words(cube));
  state = words(edges).reduce(applyLetter, state);
  if (parity !== undefined) state = applyMovesToFacelets(state, words(PARITY_ALGORITHM));
  return words(corners).reduce(applyLetter, state);
}

function drawDiagrams(): void {
  document.querySelectorAll<HTMLElement>('figure[data-cube], figure[data-facelets]').forEach(figure => {
    figure.insertAdjacentHTML('afterbegin', renderCubeDiagram({
      facelets: diagramState(figure.dataset),
      highlight: words(figure.dataset.highlight),
      steps: words(figure.dataset.steps),
      letters: letterFilter(figure.dataset.letters),
      arrows: parseArrows(figure.dataset.arrows),
      tintFaces: words(figure.dataset.tintFaces),
      faceLabels: words(figure.dataset.faceLabels)
    }));
    const caption = figure.querySelector('figcaption')?.textContent?.trim();
    if (caption) figure.querySelector('svg')?.setAttribute('aria-label', caption);
  });
}

/** data-scramble sets the start; data-solves ends the animation on that start instead of beginning there */
function drawAnimations(): void {
  document.querySelectorAll<HTMLElement>('.cube-anim[data-moves]').forEach((container, i) => {
    container.id = `cube-anim-${i}`;
    const { moves, scramble, solves } = container.dataset;
    AnimCube3([
      `id=${container.id}`,
      'wca=1',
      'edit=0',
      'bgcolor=ffffff',
      'facelets=wwwwwwwwwyyyyyyyyygggggggggbbbbbbbbbooooooooorrrrrrrrr',
      solves !== undefined ? `initrevmove=${moves}` : `initmove=${scramble ?? ''}`,
      `move=${moves}`
    ].join('&'));
  });
}

function drawCube3d(): void {
  const animWindow = animCubeWindow();
  document.querySelectorAll<HTMLElement>('[data-cube3d]').forEach((container, i) => {
    const disclosure = container.closest<HTMLDetailsElement>('details.lettering-3d');
    const initialize = () => {
      if (container.querySelector('canvas') || (disclosure && (!disclosure.open || container.clientWidth === 0))) return;
      const id = `cube-3d-${i}`;
      container.id = id;
      const filter = letterFilter(container.dataset.letters) ?? 'off';
      const keep = words(container.dataset.keep);
      const facelets = toAnimCubeFacelets(diagramState(container.dataset), keep.length ? keep : undefined);
      const showLetters = filter !== 'off';
      if (showLetters) {
        animWindow.acjs_letterOrientations ??= {};
        animWindow.acjs_letterOrientations[id] = LETTER_ORIENTATIONS;
      }
      AnimCube3([
        `id=${id}`,
        'wca=1',
        'edit=0',
        'buttonbar=0',
        'bgcolor=ffffff',
        `facelets=${facelets}`,
        'showletters=0'
      ].join('&'));
      if (showLetters) {
        animWindow.acjs_setLetters?.[id]?.(toAnimCubeLetters(filter === 'edges' || filter === 'corners' ? filter : 'all'));
        animWindow.acjs_setShowLetters?.[id]?.(true);
      }

      const button = container.parentElement?.querySelector<HTMLButtonElement>('[data-toggle-letters]');
      button?.addEventListener('click', () => {
        const setter = animWindow.acjs_setShowLetters?.[id];
        if (!setter) return;
        const shown = button.dataset.shown !== '0';
        setter(!shown);
        button.dataset.shown = shown ? '0' : '1';
        button.textContent = shown ? 'Show letters' : 'Hide letters';
      });
    };
    if (disclosure) {
      disclosure.addEventListener('toggle', initialize);
      window.addEventListener('hashchange', initialize);
    }
    initialize();
  });
}

function currentLessonNumber(): number | null {
  const label = document.querySelector('.lesson-top span')?.textContent ?? '';
  const match = label.match(new RegExp(`Lesson\\s+(\\d+)\\s+of\\s+${COURSE_LESSONS.length}`, 'i'));
  return match ? Number(match[1]) : null;
}

function showLessonPlace(): void {
  const span = document.querySelector('.lesson-top span');
  const lessonNumber = currentLessonNumber();
  if (!span || !lessonNumber) return;
  span.textContent = `${LESSON_SKILL_LABEL[lessonNumber]}: Lesson ${lessonNumber} of ${COURSE_LESSONS.length}`;
}

function tagLessonCtas(): void {
  document.querySelectorAll<HTMLAnchorElement>('.lesson-nav a[rel="next"]').forEach(link => {
    if (!link.dataset.ctaId) {
      link.dataset.ctaId = 'lesson_next';
      link.dataset.ctaPlacement = 'lesson_end';
    }
  });
  document.querySelectorAll<HTMLAnchorElement>('.drill-link, .drill-link-inline').forEach(link => {
    if (!link.dataset.ctaId) {
      link.dataset.ctaId = 'lesson_practice_drill';
      link.dataset.ctaPlacement = 'inline';
    }
  });
  document.querySelectorAll<HTMLAnchorElement>('.start-links a').forEach(link => {
    link.dataset.courseSkip = '1';
  });
}

function bindCourseSkip(fromLesson: number): void {
  document.querySelectorAll<HTMLAnchorElement>('[data-course-skip]').forEach(link => {
    link.addEventListener('click', () => {
      trackCourseSkip(fromLesson, link.getAttribute('href') || '');
    });
  });
}

async function syncLessonAccount(): Promise<boolean> {
  // Loaded late so that guests never download Firebase
  const { syncLessonAccount: sync } = await import('./lesson-progress-sync.js');
  return sync();
}

function trackLessonPage(): void {
  const lessonNumber = currentLessonNumber();
  const identity = readActiveAccountId() || ensureActivation().client_id;

  if (lessonNumber) {
    markActiveLessonVisited(lessonNumber);
    if (readActiveAccountId()) {
      void syncLessonAccount();
    }
  }

  captureFromWindow(Boolean(readActiveAccountId()));
  initializeAnalytics(measurementId || GA4_MEASUREMENT_ID);
  applySessionCampaign(measurementId || GA4_MEASUREMENT_ID);
  observeShareReferralFromWindow();
  void flushMeasurementQueue();
  trackPageView(window.location.pathname, document.title);
  if (lessonNumber) {
    trackEvent('lesson_view', { lesson: lessonNumber });
    if (lessonNumber === 1) trackCourseStartIfNeeded(identity);
  }

  tagLessonCtas();
  bindCtaClicks(document);
  bindLandingPracticeClicks(document);
  mountLeadCapture();
  bindAffiliateClicks();
  renderAffiliateSlots();
  if (lessonNumber) bindCourseSkip(lessonNumber);
  mountProductFeedback();
  mountLessonFeedback();
  mountFirstSolveReport(lessonNumber, syncLessonAccount);
  mountSkillEvidence(lessonNumber, syncLessonAccount);
  if ((lessonNumber === 9 || lessonNumber === 10) && !document.getElementById('lesson-blindfold-solve-link')) {
    const wrap = document.createElement('p');
    wrap.className = 'no-print';
    const link = document.createElement('a');
    link.id = 'lesson-blindfold-solve-link';
    link.href = BLINDFOLD_SOLVE_HREF;
    link.className = 'button';
    link.textContent = 'Blindfold Solve Practice';
    wrap.append(link);
    (document.querySelector('main.lesson') || document.body).append(wrap);
  }

  if (!lessonNumber) return;

  document.querySelectorAll<HTMLAnchorElement>('.lesson-nav a[rel="next"], [data-finish-course]').forEach(link => {
    link.addEventListener('click', () => {
      markActiveLessonComplete(lessonNumber);
      if (readActiveAccountId()) void syncLessonAccount();
      trackEvent('lesson_complete', { lesson: lessonNumber });
    });
  });
}

function keepLessonTitleInView(): void {
  const hash = location.hash;
  const intro = document.getElementById('solve');
  const lettering = document.getElementById('edge-letters');
  if ((intro && ['#solve', '#trace', ''].includes(hash)) ||
      (lettering && ['#edge-letters', '#corner-letters', ''].includes(hash))) window.scrollTo(0, 0);
}

showLessonPlace();
drawDiagrams();
drawEdgeWalk();
trackLessonPage();
mountGuidedLessons(syncLessonAccount);
keepLessonTitleInView();
window.addEventListener('hashchange', keepLessonTitleInView);

function loadAnimCubes(): void {
  prepareAnimCubeHooks();
  const script = document.createElement('script');
  script.src = '/AnimCube3.js';
  script.onload = () => {
    drawAnimations();
    drawCube3d();
  };
  document.head.appendChild(script);
}

// AnimCube3 sizes each canvas from its container. Chrome applies #solve:target only at
// window load, so wait until then and, if Part 1 is still hidden, until it is shown.
if (document.querySelector('.cube-anim, [data-cube3d]')) {
  const hiddenCube = () => Array.from(document.querySelectorAll<HTMLElement>('[data-cube3d]'))
    .find(el => !el.closest('details.lettering-3d') && (el.offsetParent === null || el.clientWidth === 0));
  let loaded = false;
  const showWhenVisible = () => {
    if (loaded || hiddenCube()) return;
    loaded = true;
    window.removeEventListener('hashchange', showWhenVisible);
    loadAnimCubes();
  };
  const startWhenReady = () => {
    if (hiddenCube()) window.addEventListener('hashchange', showWhenVisible);
    else showWhenVisible();
  };
  if (document.readyState === 'complete') startWhenReady();
  else window.addEventListener('load', startWhenReady, { once: true });
}
