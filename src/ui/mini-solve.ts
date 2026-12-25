// Lesson 2 mini blind solve: read two letters, remember one picture, execute, then reveal.

import { EDGE_PIECES, FACE_COLORS, POSITION_LETTERS } from '../models/cube-models.js';
import { SOLVED_FACELETS } from '../services/cube-facelets.js';
import { applyLetter } from '../services/execution-tracker.js';
import { trackEvent } from '../services/analytics.js';
import {
  getContinueLesson,
  markLessonComplete,
  markSkillKnown,
  readCourseProgress,
  unmarkSkillKnown,
  type CourseSkill
} from '../services/learning-path.js';
import { renderCubeDiagram } from './cube-diagram.js';

const FACE_ORDER = ['U', 'R', 'F', 'D', 'L', 'B'] as const;
type Face = (typeof FACE_ORDER)[number];

export type MiniSolveMemo = readonly [string, string];
export type MiniSolveHelp = 'none' | 'picture' | 'letters';

export const MINI_SOLVE_MEMO: MiniSolveMemo = ['v', 'h'];

export const MINI_SOLVE_ROUNDS: { memo: MiniSolveMemo; picture: string }[] = [
  { memo: MINI_SOLVE_MEMO, picture: 'a viking with a hat' },
  { memo: ['c', 'n'], picture: 'a cat in a net' }
];

const SKILL_SKIP_LABEL: Record<CourseSkill, string> = {
  read: 'Skip lessons 3–5: I can already trace letters',
  remember: 'Skip lesson 6: I can already memorize',
  execute: 'Skip lessons 7–8: I can already execute'
};

const FACE_NAME: Record<string, string> = {
  white: 'top',
  yellow: 'bottom',
  green: 'front',
  blue: 'back',
  red: 'right',
  orange: 'left'
};

/** Two edge swaps, applied in reverse, leave three edges out of place and corners solved. */
export function miniSolveScramble(memo: MiniSolveMemo = MINI_SOLVE_MEMO): string {
  return [...memo].reverse().reduce(applyLetter, SOLVED_FACELETS);
}

export function miniSolveIsSolved(facelets: string, memo: MiniSolveMemo = MINI_SOLVE_MEMO): boolean {
  return memo.reduce(applyLetter, facelets) === SOLVED_FACELETS;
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

export function partnerLetter(letter: string): string {
  const colors = EDGE_PIECES[letter];
  const partner = Object.entries(EDGE_PIECES).find(([, edgeColors]) => edgeColors[0] === colors[1] && edgeColors[1] === colors[0]);
  if (!partner) throw new Error(`No partner for ${letter}`);
  return partner[0];
}

export function pieceColorsAt(facelets: string, lookAt: string): [string, string] {
  const main = FACE_COLORS[facelets[stickerIndex(lookAt)] as Face];
  const side = FACE_COLORS[facelets[stickerIndex(partnerLetter(lookAt))] as Face];
  return [main, side];
}

/** Where the sticker currently sitting at lookAt belongs, as a Speffz letter. */
export function destinationLetter(facelets: string, lookAt: string): string {
  const [main, side] = pieceColorsAt(facelets, lookAt);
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

export function guidedTargetPrompt(facelets: string, lookAt: string, step: number): string {
  const [main, side] = pieceColorsAt(facelets, lookAt);
  if (step === 0) {
    return `The outlined edge is ${main} and ${side}. Start with ${main}. Find the ${main} square beside the ${side} face. The ${main} center is on the ${FACE_NAME[main]} face, and the ${side} center is on the ${FACE_NAME[side]} face.`;
  }
  return `Now look at ${lookAt}. The piece there is ${main} and ${side}. Tap where it belongs.`;
}

export function miniSolveTapMessage(expected: string, tapped: string): string | null {
  if (tapped === expected) return null;
  if (tapped === partnerLetter(expected)) {
    const expectedSide = EDGE_PIECES[expected][0];
    const tappedSide = EDGE_PIECES[tapped][0];
    return `Right edge. You tapped its ${tappedSide} side. Try the ${expectedSide} side.`;
  }
  return 'Not that place. Match the piece colors and tap the sticker where it belongs.';
}

function setText(id: string, text: string): void {
  const node = document.getElementById(id);
  if (node) node.textContent = text;
}

function setHidden(id: string, hidden: boolean): void {
  document.getElementById(id)?.classList.toggle('hidden', hidden);
}

function drawCube(facelets: string, lookAt: string, includeBuffer = false): void {
  const cube = document.getElementById('mini-solve-cube');
  if (!cube) return;
  const highlight = [lookAt, partnerLetter(lookAt)];
  if (includeBuffer) highlight.push('b', partnerLetter('b'));
  cube.innerHTML = renderCubeDiagram({
    facelets,
    highlight,
    fadeOthers: false
  });
}

function memoRow(): void {
  setText('mini-solve-memo', '');
  setHidden('mini-solve-memo-row', true);
}

export function startMiniSolve(): void {
  const root = document.getElementById('mini-solve');
  if (!root) return;

  let roundIndex = 0;
  let memo = MINI_SOLVE_ROUNDS[0].memo;
  let picture = MINI_SOLVE_ROUNDS[0].picture;
  let scramble = miniSolveScramble(memo);
  let targets = miniSolveTargets(scramble);
  let step = 0;
  let facelets = scramble;
  let revealStep = 0;
  let help: MiniSolveHelp = 'none';
  let completed = false;
  let sawFirstInteraction = false;
  let sawFirstAnswer = false;

  const beginRound = (index: number): void => {
    roundIndex = index;
    memo = MINI_SOLVE_ROUNDS[index].memo;
    picture = MINI_SOLVE_ROUNDS[index].picture;
    scramble = miniSolveScramble(memo);
    targets = miniSolveTargets(scramble);
    step = 0;
    facelets = scramble;
    revealStep = 0;
    help = 'none';
    root.dataset.phase = 'read';
    setText('mini-solve-prompt', guidedTargetPrompt(scramble, 'b', 0));
    setText('mini-solve-feedback', '');
    setText('mini-solve-memo', '');
    setHidden('mini-solve-memo-row', false);
    setHidden('mini-solve-cube', false);
    setHidden('mini-solve-remember', true);
    setHidden('mini-solve-execute-form', true);
    setHidden('mini-solve-hints', true);
    setHidden('mini-solve-hint-letters', true);
    setHidden('mini-solve-apply-swap', true);
    setHidden('mini-solve-other-pair', true);
    const answer = document.getElementById('mini-solve-answer') as HTMLInputElement | null;
    if (answer) answer.value = '';
    const pictureNode = document.getElementById('mini-solve-picture');
    if (pictureNode) pictureNode.textContent = `Picture: ${picture}.`;
    drawCube(scramble, 'b');
  };

  trackEvent('mini_solve_start');
  beginRound(0);

  root.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    const sticker = target.closest<SVGElement>('[data-letter]');
    if (sticker && root.dataset.phase === 'read') {
      if (!sawFirstInteraction) {
        sawFirstInteraction = true;
        trackEvent('mini_solve_first_interaction');
      }
      const letter = sticker.getAttribute('data-letter') ?? '';
      const expected = targets[step];
      const wrong = miniSolveTapMessage(expected, letter);
      if (wrong) {
        setText('mini-solve-feedback', wrong);
        return;
      }
      step += 1;
      setText('mini-solve-feedback', `That place is labeled ${expected}.`);
      setText('mini-solve-memo', targets.slice(0, step).join(' '));
      if (step < targets.length) {
        const lookAt = targets[step - 1];
        setText('mini-solve-prompt', guidedTargetPrompt(scramble, lookAt, step));
        drawCube(scramble, lookAt);
        return;
      }
      root.dataset.phase = 'remember';
      setText('mini-solve-prompt', `The two letters are ${memo.join(' ')}. Remember them as one picture: ${picture}.`);
      setText('mini-solve-feedback', 'You do not need the letters yet. The picture is enough.');
      setHidden('mini-solve-remember', false);
      setHidden('mini-solve-cube', true);
      return;
    }

    if (target.id === 'mini-solve-remembered') {
      root.dataset.phase = 'execute';
      setHidden('mini-solve-remember', true);
      setHidden('mini-solve-execute-form', false);
      setHidden('mini-solve-hints', false);
      memoRow();
      setText('mini-solve-prompt', 'The cube is hidden. Enter the two letters from the picture.');
      setText('mini-solve-feedback', '');
      return;
    }

    if (target.id === 'mini-solve-hint-picture') {
      help = help === 'letters' ? 'letters' : 'picture';
      setText('mini-solve-feedback', `The picture was ${picture}.`);
      setHidden('mini-solve-hint-letters', false);
      return;
    }

    if (target.id === 'mini-solve-hint-letters') {
      help = 'letters';
      setText('mini-solve-feedback', `The letters were ${memo.join(' ')}.`);
      return;
    }

    if (target.id === 'mini-solve-apply-swap') {
      const letter = memo[revealStep];
      facelets = applyLetter(facelets, letter);
      revealStep += 1;
      drawCube(facelets, letter, true);
      if (revealStep < memo.length) {
        setText('mini-solve-apply-swap', 'Apply the second swap');
        setText('mini-solve-feedback', `The trainer applied ${letter}. Two corners also moved; the second swap returns them.`);
        return;
      }
      setHidden('mini-solve-apply-swap', true);
      setText('mini-solve-feedback', 'On a real cube each letter is a move sequence. Lessons 7 and 8 teach those moves.');
      setText('mini-solve-memo', memo.join(' '));
      setHidden('mini-solve-memo-row', false);
      if (roundIndex === 0) setHidden('mini-solve-other-pair', false);
      return;
    }

    if (target.id === 'mini-solve-other-pair') {
      beginRound(1);
    }
  });

  document.getElementById('mini-solve-execute-form')?.addEventListener('submit', event => {
    event.preventDefault();
    if (!sawFirstAnswer) {
      sawFirstAnswer = true;
      trackEvent('mini_solve_first_answer');
    }
    const input = document.getElementById('mini-solve-answer') as HTMLInputElement | null;
    const answer = (input?.value ?? '').toLowerCase().replace(/[^a-z]/g, '');
    if (answer !== memo.join('')) {
      setText('mini-solve-feedback', 'Not quite. Try again.');
      return;
    }

    root.dataset.phase = 'reveal';
    setHidden('mini-solve-execute-form', true);
    setHidden('mini-solve-hints', true);
    setHidden('mini-solve-cube', false);
    facelets = scramble;
    revealStep = 0;
    drawCube(facelets, 'b');
    setText(
      'mini-solve-prompt',
      help === 'letters'
        ? 'The letters were revealed. Watch the trainer apply the swaps.'
        : help === 'picture'
          ? 'You used the picture hint. Watch the trainer apply the swaps.'
          : 'You remembered two targets. Watch the trainer apply the swaps.'
    );
    setText('mini-solve-feedback', '');
    setHidden('mini-solve-apply-swap', false);
    setText('mini-solve-apply-swap', 'Apply the first swap');
    if (!completed) {
      completed = true;
      trackEvent('mini_solve_complete', { help, pair: memo.join('') });
    }
  });
}

function nextLessonButton(): void {
  const button = document.getElementById('skill-map-next') as HTMLAnchorElement | null;
  if (!button) return;
  const progress = readCourseProgress(localStorage);
  const withoutIntro = {
    ...progress,
    completedLessons: [...new Set([...progress.completedLessons, 1, 2])]
  };
  const next = getContinueLesson(withoutIntro);
  if (!next) {
    button.href = '/drill';
    button.textContent = 'Go to drills';
    return;
  }
  button.href = next.href;
  button.textContent = `Start with lesson ${next.number}: ${next.title}`;
}

function renderSkillButtons(root: HTMLElement): void {
  const progress = readCourseProgress(localStorage);
  root.querySelectorAll<HTMLButtonElement>('[data-mark-skill]').forEach(button => {
    const skill = button.dataset.markSkill as CourseSkill;
    const known = progress.knownSkills.includes(skill);
    button.dataset.skillState = known ? 'known' : 'open';
    button.textContent = known ? 'Undo' : SKILL_SKIP_LABEL[skill];
    button.disabled = false;
  });
}

export function startSkillMap(): void {
  const root = document.getElementById('skill-map');
  if (!root) return;

  nextLessonButton();
  renderSkillButtons(root);

  root.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-mark-skill]');
    if (!button) return;
    const skill = button.dataset.markSkill as CourseSkill;
    if (button.dataset.skillState === 'known') {
      unmarkSkillKnown(localStorage, skill);
      trackEvent('skill_unmarked', { skill });
    } else {
      markSkillKnown(localStorage, skill);
      trackEvent('skill_marked_known', { skill });
    }
    renderSkillButtons(root);
    nextLessonButton();
  });

  document.getElementById('skill-map-next')?.addEventListener('click', () => {
    markLessonComplete(localStorage, 1);
    markLessonComplete(localStorage, 2);
  });
}
