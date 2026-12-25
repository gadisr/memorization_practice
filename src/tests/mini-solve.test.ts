import assert from 'node:assert/strict';
import { SOLVED_FACELETS } from '../services/cube-facelets.js';
import {
  MINI_SOLVE_MEMO,
  destinationLetter,
  miniSolveIsSolved,
  miniSolveScramble,
  miniSolveTargets
} from '../ui/mini-solve.js';

const scramble = miniSolveScramble();
assert.notEqual(scramble, SOLVED_FACELETS);
assert.deepEqual(miniSolveTargets(scramble), [...MINI_SOLVE_MEMO]);
assert.equal(destinationLetter(scramble, 'b'), 'v');
assert.equal(destinationLetter(scramble, 'v'), 'h');
assert.equal(miniSolveIsSolved(scramble), true);

console.log('mini-solve tests passed');
