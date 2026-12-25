// Fills the lesson pages: <figure data-cube> becomes a diagram, <div data-moves> becomes an animated cube

import { applyMovesToFacelets, SOLVED_FACELETS } from '../services/cube-facelets.js';
import { applyLetter } from '../services/execution-tracker.js';
import { PARITY_ALGORITHM } from '../services/move-applier.js';
import { renderCubeDiagram } from './cube-diagram.js';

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

drawDiagrams();

if (document.querySelector('.cube-anim')) {
  const script = document.createElement('script');
  script.src = '/AnimCube3.js';
  script.onload = drawAnimations;
  document.head.appendChild(script);
}
