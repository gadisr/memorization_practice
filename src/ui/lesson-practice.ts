/**
 * Slim bar that keeps a drill tied to the lesson that opened it.
 */

import {
  ACTIVE_LESSON_KEY,
  getLesson,
  getNextLesson,
  readActiveLesson,
  writeActiveLesson
} from '../services/learning-path.js';

const PRACTICE_SCREENS = new Set([
  'setup-screen',
  'session-screen',
  'rating-screen',
  'notation-screen',
  'notation-results-screen',
  'smart-cube-screen',
  'tracing-screen'
]);

export function captureLessonFromUrl(): void {
  const lessonParam = new URLSearchParams(window.location.search).get('lesson');
  if (lessonParam === null) {
    writeActiveLesson(sessionStorage, null);
    return;
  }
  const lessonNumber = Number(lessonParam);
  if (getLesson(lessonNumber)) {
    writeActiveLesson(sessionStorage, lessonNumber);
    return;
  }
  writeActiveLesson(sessionStorage, null);
}

export function clearActiveLesson(): void {
  writeActiveLesson(sessionStorage, null);
}

export function updateLessonPracticeBar(screenId: string): void {
  const bar = document.getElementById('lesson-practice-bar');
  if (!bar) return;

  const lessonNumber = readActiveLesson(sessionStorage);
  const lesson = lessonNumber ? getLesson(lessonNumber) : undefined;
  if (!lesson || !PRACTICE_SCREENS.has(screenId)) {
    bar.classList.add('hidden');
    return;
  }

  const label = document.getElementById('lesson-practice-label');
  const back = document.getElementById('lesson-practice-back') as HTMLAnchorElement | null;
  const next = document.getElementById('lesson-practice-next') as HTMLAnchorElement | null;
  if (label) label.textContent = `Practicing lesson ${lesson.number}: ${lesson.title}`;
  if (back) back.href = lesson.href;

  const nextLesson = getNextLesson(lesson.number);
  if (next) {
    if (nextLesson) {
      next.href = nextLesson.href;
      next.textContent = 'Next lesson';
      next.classList.remove('hidden');
    } else {
      next.href = '/tutorials';
      next.textContent = 'Finish course';
      next.classList.remove('hidden');
    }
  }

  bar.classList.remove('hidden');
}

export function getActiveLessonNumber(): number | null {
  return readActiveLesson(sessionStorage);
}

export { ACTIVE_LESSON_KEY };
