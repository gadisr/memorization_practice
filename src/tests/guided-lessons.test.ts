import assert from 'node:assert/strict';
import { EXAMPLES, startState, guidedSteps, gradeMemo, pieceGroup, stickerColors, destination, executionStages, solvePlan, parityDecision, recallDifference } from '../services/course-examples.js';
import { SOLVED_FACELETS, applyMovesToFacelets } from '../services/cube-facelets.js';
import { applyLetter, EDGE_LETTERS, CORNER_LETTERS } from '../services/execution-tracker.js';
for(const e of Object.values(EXAMPLES)){
  const start=startState(e);
  assert.equal(solvePlan(start,e.edges,e.corners,e.parity),SOLVED_FACELETS,e.id);
  for(const type of ['edge','corner'] as const){
    const memo=type==='edge'?e.edges:e.corners;
    if(memo){const steps=guidedSteps(e,type);assert.equal(steps.map(s=>s.append).join(''),memo);assert.ok(gradeMemo(start,memo,type).isSolved);}
  }
}
assert.deepEqual(stickerColors(startState(EXAMPLES['edge-3']),'b','edge'),['white','green']);
assert.equal(destination(startState(EXAMPLES['edge-3']),'b','edge'),'c');
assert.equal(destination(startState(EXAMPLES['edge-3']),'c','edge'),'j');
assert.equal(destination(startState(EXAMPLES['edge-3']),'j','edge'),'b');
assert.deepEqual(pieceGroup('c','edge'),['c','i']);
assert.deepEqual(pieceGroup('C','corner'),['C','J','M']);
assert.equal(new Set(EDGE_LETTERS.map(l=>pieceGroup(l,'edge').sort().join())).size,11);
assert.equal(new Set(CORNER_LETTERS.map(l=>pieceGroup(l,'corner').sort().join())).size,7);
assert.ok(gradeMemo(startState(EXAMPLES['break-only']),'n c n','edge').isSolved);
assert.ok(gradeMemo(startState(EXAMPLES['edge-3']),'C J','edge').isSolved);
assert.ok(!gradeMemo(startState(EXAMPLES['edge-3']),'jc','edge').isSolved);
assert.ok(!gradeMemo(startState(EXAMPLES.flipped),'','edge').isSolved);
assert.ok(!gradeMemo(startState(EXAMPLES['twist-one']),'CM','corner').isSolved);
assert.throws(()=>gradeMemo(startState(EXAMPLES['edge-3']),'bm','edge'));
assert.equal(parityDecision(6,8),'even');assert.equal(parityDecision(3,7),'odd');assert.equal(parityDecision(4,5),'mismatch');
assert.notEqual(solvePlan(startState(EXAMPLES['full-odd']),EXAMPLES['full-odd'].edges,EXAMPLES['full-odd'].corners,false),SOLVED_FACELETS);
for(const letter of [...EDGE_LETTERS,...CORNER_LETTERS]){
  const stages=executionStages(SOLVED_FACELETS,letter.repeat(2));
  assert.equal(stages.at(-1)?.state,SOLVED_FACELETS);
  const single=executionStages(SOLVED_FACELETS,letter);
  assert.equal(single.at(-1)?.state,applyLetter(SOLVED_FACELETS,letter));
  for(let i=1;i<stages.length;i++)assert.equal(stages[i].state,applyMovesToFacelets(stages[i-1].state,stages[i].moves));
}
assert.equal(recallDifference('vhxpcnc','VH XP CN C'),-1);assert.equal(recallDifference('vhxpcnc','vhpxcnc'),2);assert.equal(recallDifference('vhxpcnc','vhxpcn'),6);
console.log('Guided course fixture, trace, execution, parity and recall tests passed');
