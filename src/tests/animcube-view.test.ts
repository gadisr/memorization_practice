import assert from 'node:assert/strict';
import { SOLVED_FACELETS } from '../services/cube-facelets.js';
import { toAnimCubeFacelets, toAnimCubeLetters } from '../ui/animcube-view.js';
import { renderCubeDiagram } from '../ui/cube-diagram.js';

assert.equal(toAnimCubeFacelets(SOLVED_FACELETS), 'wwwwwwwwwyyyyyyyyygggggggggbbbbbbbbbooooooooorrrrrrrrr');

const grey = toAnimCubeFacelets(SOLVED_FACELETS, ['c', 'i']);
assert.equal(grey.length, 54);
assert.equal([...grey].filter(color => color === 'l').length, 54 - 6 - 2);
assert.equal(grey.includes('w'), true);
assert.equal(grey.includes('g'), true);

const edgeLetters = toAnimCubeLetters('edges');
assert.equal(edgeLetters.length, 54);
assert.equal(edgeLetters[5], 'b');
assert.equal(edgeLetters.includes('A'), false);
assert.equal(edgeLetters[1 * 9 + 5], 'w');
assert.equal(toAnimCubeLetters('all')[4 * 9 + 0], 'F');
assert.equal(toAnimCubeLetters('all')[5 * 9 + 3], 'm');

const cornerLetters = toAnimCubeLetters('corners');
assert.equal(cornerLetters.includes('A'), true);
assert.equal(cornerLetters.includes('b'), false);

const diagram = renderCubeDiagram({
  facelets: SOLVED_FACELETS,
  letters: 'off',
  highlight: ['b', 'c', 'j'],
  arrows: [['b', 'c'], ['c', 'j'], ['j', 'b']]
});
assert.equal(diagram.includes('>b<'), false);
assert.equal((diagram.match(/data-arrow=/g) ?? []).length, 3);

const edgesOnly = renderCubeDiagram({ facelets: SOLVED_FACELETS, letters: 'edges' });
assert.equal(edgesOnly.includes('>b<'), true);
assert.equal(edgesOnly.includes('>A<'), false);

const setupNet = renderCubeDiagram({
  facelets: SOLVED_FACELETS,
  highlight: ['b', 'm', 'd', 'e'],
  tintFaces: ['L', 'D'],
  faceLabels: ['U', 'R', 'F', 'B']
});
assert.equal((setupNet.match(/data-tint-face=/g) ?? []).length, 2);
assert.equal((setupNet.match(/data-face-label=/g) ?? []).length, 4);

console.log('animcube-view tests passed');
