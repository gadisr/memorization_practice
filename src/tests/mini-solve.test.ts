import assert from 'node:assert/strict';
import { SOLVED_FACELETS } from '../services/cube-facelets.js';
import {
  MINI_SOLVE_MEMO,
  MINI_SOLVE_ROUNDS,
  destinationLetter,
  guidedTargetPrompt,
  miniSolveIsSolved,
  miniSolveScramble,
  miniSolveTapMessage,
  miniSolveTargets,
  partnerLetter
} from '../ui/mini-solve.js';

for (const round of MINI_SOLVE_ROUNDS) {
  const scramble = miniSolveScramble(round.memo);
  assert.notEqual(scramble, SOLVED_FACELETS);
  assert.deepEqual(miniSolveTargets(scramble), [...round.memo]);
  assert.equal(destinationLetter(scramble, 'b'), round.memo[0]);
  assert.equal(destinationLetter(scramble, round.memo[0]), round.memo[1]);
  assert.equal(miniSolveIsSolved(scramble, round.memo), true);
}

const scramble = miniSolveScramble();
assert.equal(partnerLetter('v'), 'o');
assert.equal(miniSolveTapMessage('v', 'o'), 'Right edge. You tapped its red side. Try the yellow side.');
assert.equal(miniSolveTapMessage('v', 'a'), 'Not that place. Match the piece colors and tap the sticker where it belongs.');
assert.equal(miniSolveTapMessage('v', 'v'), null);
assert.match(guidedTargetPrompt(scramble, 'b', 0), /yellow and red/);
assert.match(guidedTargetPrompt(scramble, 'b', 0), /yellow square beside the red face/);
assert.match(guidedTargetPrompt(scramble, 'v', 1), /orange and blue/);
assert.doesNotMatch(guidedTargetPrompt(scramble, 'v', 1), /beside the/);
assert.deepEqual([...MINI_SOLVE_MEMO], ['v', 'h']);

console.log('mini-solve tests passed');
