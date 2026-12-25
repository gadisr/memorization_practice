// Lesson 1 mini blind solve: read two letters, remember one picture, execute, then reveal.

import { EDGE_PIECES, FACE_COLORS, POSITION_LETTERS } from '../models/cube-models.js';
import { SOLVED_FACELETS } from '../services/cube-facelets.js';
import { applyLetter } from '../services/execution-tracker.js';
import { trackEvent } from '../services/analytics.js';
import {
  getContinueLesson,
  markLessonComplete,
  markSkillKnown,
  readCourseProgress,
  type CourseSkill
} from '../services/learning-path.js';
import { renderCubeDiagram } from './cube-diagram.js';

const FACE_ORDER = ['U', 'R', 'F', 'D', 'L', 'B'] as const;
type Face = (typeof FACE_ORDER)[number];

export const MINI_SOLVE_MEMO = ['v', 'h'] as const;

/** Two edge swaps, applied in reverse, leave three edges out of place and corners solved. */
export function miniSolveScramble(): string {
  return applyLetter(applyLetter(SOLVED_FACELETS, 'h'), 'v');
}

export function miniSolveIsSolved(facelets: string): boolean {
  return MINI_SOLVE_MEMO.reduce(applyLetter, facelets) === SOLVED_FACELETS;
}

function stickerIndex(letter: string): number {
  for (let faceIndex = 0; faceIndex < FACE_ORDER.length; faceIndex++) {
    const grid = POSITION_LETTERS[FACE_ORDER[faceIndex]];
    for (let i = 0; i < 9; i++) {
      if (grid[Math.floor(i / 3)][i % 3] === letter) return faceIndex * 9 + i;
    }
  }
  throw new Error(`Unknown sticker ${letter}`);
}

function partnerLetter(letter: string): string {
  const colors = EDGE_PIECES[letter];
  const partner = Object.entries(EDGE_PIECES).find(([, edgeColors]) => edgeColors[0] === colors[1] && edgeColors[1] === colors[0]);
  if (!partner) throw new Error(`No partner for ${letter}`);
  return partner[0];
}

/** Where the sticker currently sitting at lookAt belongs, as a Speffz letter. */
export function destinationLetter(facelets: string, lookAt: string): string {
  const main = FACE_COLORS[facelets[stickerIndex(lookAt)] as Face];
  const side = FACE_COLORS[facelets[stickerIndex(partnerLetter(lookAt))] as Face];
  const home = Object.entries(EDGE_PIECES).find(([, colors]) => colors[0] === main && colors[1] === side);
  if (!home) throw new Error(`No home for the piece at ${lookAt}`);
  return home[0];
}

export function miniSolveTargets(facelets: string = miniSolveScramble()): string[] {
  const targets: string[] = [];
  let lookAt = 'b';
  for (let step = 0; step < 8; step++) {
    const dest = destinationLetter(facelets, lookAt);
    if (dest === 'b' || dest === partnerLetter('b')) break;
    targets.push(dest);
    lookAt = dest;
  }
  return targets;
}

function setText(id: string, text: string): void {
  const node = document.getElementById(id);
  if (node) node.textContent = text;
}

function drawCube(facelets: string, lookAt: string): void {
  const cube = document.getElementById('mini-solve-cube');
  if (!cube) return;
  cube.innerHTML = renderCubeDiagram({ facelets, highlight: ['b', lookAt] });
}

export function startMiniSolve(): void {
  const root = document.getElementById('mini-solve');
  if (!root) return;

  const scramble = miniSolveScramble();
  const targets = miniSolveTargets(scramble);
  let step = 0;
  let facelets = scramble;
  let completed = false;

  trackEvent('mini_solve_start');
  setText('mini-solve-prompt', 'Look at the sticker in the outlined buffer. Tap the place where that piece belongs.');
  setText('mini-solve-memo', '');
  drawCube(scramble, 'b');

  root.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    const sticker = target.closest<SVGElement>('[data-letter]');
    if (sticker && root.dataset.phase === 'read') {
      const letter = sticker.getAttribute('data-letter') ?? '';
      const expected = targets[step];
      if (letter !== expected) {
        setText('mini-solve-feedback', 'Not that place. Match the piece colors and tap the sticker where it belongs.');
        return;
      }
      step += 1;
      setText('mini-solve-feedback', `That place is labeled ${expected}.`);
      setText('mini-solve-memo', targets.slice(0, step).join(' '));
      if (step < targets.length) {
        const lookAt = targets[step - 1];
        setText('mini-solve-prompt', `Now look at ${lookAt}. Tap where the piece sitting there belongs.`);
        drawCube(scramble, lookAt);
        return;
      }
      root.dataset.phase = 'remember';
      setText('mini-solve-prompt', 'The two letters are v h. Remember them as one picture: a viking with a hat.');
      setText('mini-solve-feedback', 'You do not need the letters yet. The picture is enough.');
      document.getElementById('mini-solve-remember')?.classList.remove('hidden');
      document.getElementById('mini-solve-cube')?.classList.add('hidden');
      return;
    }

    if (target.id === 'mini-solve-remembered') {
      root.dataset.phase = 'execute';
      document.getElementById('mini-solve-remember')?.classList.add('hidden');
      document.getElementById('mini-solve-execute-form')?.classList.remove('hidden');
      setText('mini-solve-prompt', 'The cube is hidden. Enter the two letters from the picture.');
      setText('mini-solve-feedback', '');
    }
  });

  document.getElementById('mini-solve-execute-form')?.addEventListener('submit', event => {
    event.preventDefault();
    const input = document.getElementById('mini-solve-answer') as HTMLInputElement | null;
    const answer = (input?.value ?? '').toLowerCase().replace(/[^a-z]/g, '');
    if (answer !== MINI_SOLVE_MEMO.join('')) {
      setText('mini-solve-feedback', 'Not quite. The picture was a viking with a hat: v, then h. Try again.');
      return;
    }

    root.dataset.phase = 'reveal';
    document.getElementById('mini-solve-execute-form')?.classList.add('hidden');
    document.getElementById('mini-solve-cube')?.classList.remove('hidden');
    facelets = scramble;
    drawCube(facelets, 'b');
    for (const letter of MINI_SOLVE_MEMO) facelets = applyLetter(facelets, letter);
    drawCube(facelets, 'b');
    setText('mini-solve-prompt', 'You looked once, remembered one picture, and solved three pieces without looking.');
    setText('mini-solve-feedback', 'On a real cube each letter is a move sequence. Lessons 6 and 7 teach those moves.');
    setText('mini-solve-memo', MINI_SOLVE_MEMO.join(' '));
    if (!completed) {
      completed = true;
      trackEvent('mini_solve_complete');
    }
  });
}

function nextLessonButton(): void {
  const button = document.getElementById('skill-map-next') as HTMLAnchorElement | null;
  if (!button) return;
  const progress = readCourseProgress(localStorage);
  const withoutLessonOne = {
    ...progress,
    completedLessons: progress.completedLessons.includes(1) ? progress.completedLessons : [...progress.completedLessons, 1]
  };
  const next = getContinueLesson(withoutLessonOne);
  if (!next) {
    button.href = '/drill';
    button.textContent = 'Go to drills';
    return;
  }
  button.href = next.href;
  button.textContent = `Start with lesson ${next.number}: ${next.title}`;
}

export function startSkillMap(): void {
  const root = document.getElementById('skill-map');
  if (!root) return;

  nextLessonButton();
  const progress = readCourseProgress(localStorage);
  root.querySelectorAll<HTMLButtonElement>('[data-mark-skill]').forEach(button => {
    const skill = button.dataset.markSkill as CourseSkill;
    if (progress.knownSkills.includes(skill)) {
      button.disabled = true;
      button.textContent = 'Marked as known';
    }
  });

  root.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-mark-skill]');
    if (!button || button.disabled) return;
    const skill = button.dataset.markSkill as CourseSkill;
    markSkillKnown(localStorage, skill);
    trackEvent('skill_marked_known', { skill });
    button.disabled = true;
    button.textContent = 'Marked as known';
    nextLessonButton();
  });

  document.getElementById('skill-map-next')?.addEventListener('click', () => {
    markLessonComplete(localStorage, 1);
  });
}
