// Fills the lesson pages: <figure data-cube> becomes a diagram, <div data-moves> becomes an animated cube

import { applyMovesToFacelets, SOLVED_FACELETS } from '../services/cube-facelets.js';
import { applyLetter } from '../services/execution-tracker.js';
import { PARITY_ALGORITHM } from '../services/move-applier.js';
import { renderCubeDiagram } from './cube-diagram.js';
import { initializeAnalytics, trackEvent, trackPageView } from '../services/analytics.js';
import { COURSE_LESSONS, LESSON_SKILL_LABEL, markLessonComplete, markLessonVisited } from '../services/learning-path.js';
import { startMiniSolve, startSkillMap } from './mini-solve.js';

// Lesson pages have no Firebase import map, so do not import firebase-config here.
const measurementId = 'G-0S54NJRN55';

declare const AnimCube3: (params: string) => void;

const words = (value: string | undefined): string[] => (value ?? '').split(' ').filter(Boolean);

/** data-cube is the scramble; data-edges, data-parity and data-corners are then solved in that order */
function diagramState({ cube, edges, parity, corners }: DOMStringMap): string {
  let facelets = applyMovesToFacelets(SOLVED_FACELETS, words(cube));
  facelets = words(edges).reduce(applyLetter, facelets);
  if (parity !== undefined) facelets = applyMovesToFacelets(facelets, words(PARITY_ALGORITHM));
  return words(corners).reduce(applyLetter, facelets);
}

function drawDiagrams(): void {
  document.querySelectorAll<HTMLElement>('figure[data-cube]').forEach(figure => {
    figure.insertAdjacentHTML('afterbegin', renderCubeDiagram({
      facelets: diagramState(figure.dataset),
      highlight: words(figure.dataset.highlight),
      steps: words(figure.dataset.steps)
    }));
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
      // Faces U D F B L R
      'facelets=wwwwwwwwwyyyyyyyyygggggggggbbbbbbbbbooooooooorrrrrrrrr',
      solves !== undefined ? `initrevmove=${moves}` : `initmove=${scramble ?? ''}`,
      `move=${moves}`
    ].join('&'));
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

function trackLessonPage(): void {
  const lessonNumber = currentLessonNumber();
  if (!lessonNumber) return;

  markLessonVisited(localStorage, lessonNumber);

  if (measurementId) {
    initializeAnalytics(measurementId);
    trackPageView(window.location.pathname, document.title);
    trackEvent('lesson_view', { lesson: lessonNumber });
  }

  document.querySelectorAll<HTMLAnchorElement>('.lesson-nav a[rel="next"], [data-finish-course]').forEach(link => {
    link.addEventListener('click', () => {
      markLessonComplete(localStorage, lessonNumber);
      // The bottom Fundamentals link leaves the intro unfinished unless lesson 1 is marked too
      if (lessonNumber === 2) markLessonComplete(localStorage, 1);
      if (measurementId) trackEvent('lesson_complete', { lesson: lessonNumber });
    });
  });
}

showLessonPlace();
drawDiagrams();
trackLessonPage();
startMiniSolve();
startSkillMap();

if (document.querySelector('.cube-anim')) {
  const script = document.createElement('script');
  script.src = '/AnimCube3.js';
  script.onload = drawAnimations;
  document.head.appendChild(script);
}
