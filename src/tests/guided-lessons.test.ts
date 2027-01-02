import { renderEdgePerspective, HOME_CAMERA, cycleDiscoveryStates, flippedEdgeStates } from '../ui/edge-trace-lesson.js';
import { renderTracePerspective } from '../ui/trace-widgets.js';
import { cornerCycleStates, twistedCornerStates } from '../ui/corner-trace-lesson.js';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { EXAMPLES, startState, guidedSteps, gradeMemo, pieceGroup, stickerColors, destination, executionStages, solvePlan, parityDecision, recallDifference, type ExampleId } from '../services/course-examples.js';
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

for(const [example,path] of [[EXAMPLES['edge-3-reverse'],'bjcb'],[EXAMPLES['edge-5'],'bjvkcb'],[EXAMPLES['edge-5-away'],'blviub']] as const){
  const state=startState(example);
  const steps=guidedSteps(example,'edge');
  assert.ok(steps.every(s=>s.kind!=='break'));
  assert.equal(steps.map(s=>s.at).join('')+destination(state,steps[steps.length-1].at,'edge'),path);
  assert.ok(gradeMemo(state,example.edges,'edge').isSolved);
}
assert.equal(guidedSteps(EXAMPLES['edge-5-break'],'edge')[0].kind,'close');
assert.equal(guidedSteps(EXAMPLES['edge-5-break'],'edge')[1].kind,'break');

const perspectiveState=startState(EXAMPLES['edge-5-away']);
const views=renderEdgePerspective(perspectiveState,HOME_CAMERA,'b','l',true)+renderEdgePerspective(perspectiveState,{yaw:HOME_CAMERA.yaw+Math.PI,pitch:-HOME_CAMERA.pitch},'b','l',true);
assert.equal(new Set([...views.matchAll(/data-sticker="([^"]+)"/g)].map(m=>m[1])).size,54);
assert.equal(new Set([...views.matchAll(/data-letter="([^"]+)"/g)].map(m=>m[1])).size,24);
for(const [,letter,color] of [...views.matchAll(/data-sticker="[^"]+" data-color="([^"]+)" data-letter="([^"]+)"/g)].map(m=>[m[0],m[2],m[1]])){
  assert.equal(stickerColors(perspectiveState,letter,'edge')[0],color);
}

const plain=renderEdgePerspective(perspectiveState,HOME_CAMERA);
const labeled=renderEdgePerspective(perspectiveState,HOME_CAMERA,'','',true);
assert.equal((plain.match(/<text /g)??[]).length,0);
assert.equal((labeled.match(/<text /g)??[]).length,12);
assert.notEqual(plain,renderEdgePerspective(perspectiveState,{yaw:1.9,pitch:-.5}));

for(const example of Object.values(EXAMPLES)){
  const state=startState(example);
  const views=renderEdgePerspective(state,HOME_CAMERA,'','',true)+renderEdgePerspective(state,{yaw:HOME_CAMERA.yaw+Math.PI,pitch:-HOME_CAMERA.pitch},'','',true);
  const matches=[...views.matchAll(/data-letter="([a-x])"[^>]*>.*?<text [^>]*>([a-x])<\/text>/g)];
  assert.equal(matches.length,24,example.id);
  for(const [,position,displayed] of matches)assert.equal(displayed,destination(state,position,'edge'),example.id+' '+position);
  assert.equal(new Set(matches.map(m=>m[2])).size,24);
}
const firstView=renderEdgePerspective(startState(EXAMPLES['edge-3']),HOME_CAMERA,'b','',true);
assert.match(firstView,/data-letter="b"[^>]*>.*?<text [^>]*>c<\/text>/);
assert.equal((renderEdgePerspective(startState(EXAMPLES['edge-3']),HOME_CAMERA,'b','c',false).match(/<text /g)??[]).length,0);

assert.doesNotMatch(firstView,/<circle [^>]*fill="#111"/);
assert.match(renderEdgePerspective(startState(EXAMPLES['edge-3']),HOME_CAMERA,'b'),/<circle [^>]*fill="#111"/);

const discovery=cycleDiscoveryStates();
assert.equal(discovery.firstPath,'bvxb');
assert.equal(discovery.first,'vx');
assert.equal(discovery.second,'cnpc');
assert.equal(destination(discovery.partial,'b','edge'),'b');
assert.equal(destination(discovery.partial,'m','edge'),'m');
assert.equal(gradeMemo(discovery.partial,'','edge').isSolved,false);
const unsolvedAfterFirst=[...'abcdefghijklmnopqrstuvwx'].filter(l=>destination(discovery.partial,l,'edge')!==l);
assert.deepEqual(unsolvedAfterFirst,['c','i','j','n','p','t']);
assert.ok(gradeMemo(discovery.partial,discovery.second,'edge').isSolved);
assert.ok(gradeMemo(discovery.complete,'','edge').isSolved);

const lesson=readFileSync('public/guides/tracing-edges.html','utf8');
assert.match(lesson,/More than one cycle/);
assert.doesNotMatch(lesson,/cycle break|circuit-break/i);
assert.doesNotMatch(readFileSync('src/ui/edge-trace-lesson.ts','utf8'),/cycle break|Break the cycle|circuit-break/i);

// Practice progresses from two cycles to a buffer that starts at home, then three cycles.
for(const [id,breaks,bufferHome] of [['full-odd',1,false],['edge-5-break',1,true],['cycle-multiple',2,false]] as const){
  const example=EXAMPLES[id], state=startState(example), steps=guidedSteps(example,'edge');
  assert.equal(steps.filter(s=>s.kind==='break').length,breaks,id);
  assert.equal(destination(state,'b','edge')==='b',bufferHome,id);
  assert.equal(destination(state,'m','edge')==='m',bufferHome,id);
  let opening='b';
  for(const [i,step] of steps.entries()){
    if(step.kind==='break')opening=step.at;
    else if(step.kind==='close'||steps[i+1]?.kind==='break'||i===steps.length-1){
      assert.equal(destination(state,step.at,'edge'),opening,id+' closes on the original sticker');
      if(opening!=='b')assert.notEqual(step.at,opening,id+' is not an isolated flipped edge');
    }
  }
  assert.ok(gradeMemo(state,example.edges,'edge').isSolved,id);
}

for(const [id,memo,closesOnOther] of [['flip-one','ionfl',false],['flip-other','ceqgrx',true],['flip-both','ancgfide',true]] as const){
  const example=EXAMPLES[id], state=startState(example), steps=guidedSteps(example,'edge');
  assert.equal(steps.map(step=>step.append).join(''),memo,id);
  assert.ok(gradeMemo(state,example.edges,'edge').isSolved,id);
  assert.equal(example.moves.length<=7,true,id+' stays short enough for practice');
  if(id==='flip-one')assert.ok(steps.some(step=>step.kind==='break'&&destination(state,step.at,'edge')!==step.at&&pieceGroup(step.at,'edge').includes(destination(state,step.at,'edge'))));
  if(closesOnOther)assert.ok(steps.some((step,i)=>step.kind==='follow'&&steps[i+1]?.kind!=='follow'&&destination(state,step.at,'edge')!==(steps.slice(0,i+1).reverse().find(item=>item.kind==='break')?.at??'b')));
}
assert.equal(destination(startState(EXAMPLES.flipped),'b','edge'),'m');
assert.equal(destination(startState(EXAMPLES['break-other']),'b','edge'),'m');

const flipScramble="R U D' F2 U2 D2 B U' B' D2 U2 F2 D U' R' U";
assert.equal(EXAMPLES.flipped.moves.join(' '),flipScramble);
const flipped=flippedEdgeStates();
assert.equal(flipped.scramble,flipScramble);
assert.deepEqual([...flipped.start].flatMap((color,i)=>color!==SOLVED_FACELETS[i]?[i]:[]),[5,7,10,19]);
assert.deepEqual(stickerColors(flipped.start,'c','edge'),['green','white']);
assert.equal(destination(flipped.start,'c','edge'),'i');
assert.equal(solvePlan(flipped.start,'ci','',false),SOLVED_FACELETS);
assert.equal(solvePlan(flipped.start,'ic','',false),SOLVED_FACELETS);
assert.notEqual(solvePlan(flipped.start,'c','',false),SOLVED_FACELETS);
assert.ok(!gradeMemo(flipped.start,'c','edge').isSolved);
assert.deepEqual(stickerColors(flipped.afterC,'b','edge'),['green','white']);
assert.equal(destination(flipped.afterC,'b','edge'),'i');
assert.equal(flipped.afterI,SOLVED_FACELETS);
assert.ok(gradeMemo(flipped.start,'c i','edge').isSolved);
assert.ok(gradeMemo(flipped.start,'i c','edge').isSolved);

const two=EXAMPLES['flip-two'], twoState=startState(two);
assert.equal(two.edges,'aqci');
assert.equal(destination(twoState,'b','edge'),'b');
assert.equal(destination(twoState,'c','edge'),'i');
assert.equal(destination(twoState,'a','edge'),'q');
assert.equal(solvePlan(twoState,two.edges,two.corners,two.parity),SOLVED_FACELETS);
assert.ok(gradeMemo(twoState,'c i a q','edge').isSolved);
assert.ok(gradeMemo(twoState,'i c q a','edge').isSolved);
assert.match(lesson,/data-flipped-edges/);
assert.doesNotMatch(lesson,/Returning to the other sticker/);
assert.match(readFileSync('public/practice/edge-tracing.html','utf8'),/A flipped edge needs both of its letters/);

const cornerLetters=[...'ABCDEFGHIJKLMNOPQRSTUVWX'];
const firstUnsolved=(state:string,type:'edge'|'corner',letters:string[])=>letters.find(letter=>destination(state,letter,type)!==letter);
function assertCyclesStartAtFirstUnsolved(example:typeof EXAMPLES[ExampleId], type:'edge'|'corner'){
  const letters=type==='edge'?[...'abcdefghijklmnopqrstuvwx']:cornerLetters;
  const state=startState(example);
  const steps=guidedSteps(example,type);
  const buffer=type==='edge'?'b':'A';
  if(destination(state,buffer,type)===buffer)assert.equal(steps[0].kind,'close',example.id+' starts at a solved buffer');
  const visited=new Set(pieceGroup(buffer,type));
  for(const step of steps){
    if(step.kind==='break'){
      const next=letters.find(letter=>!visited.has(letter)&&destination(state,letter,type)!==letter);
      assert.equal(step.at,next,example.id+' starts the next cycle at the first unsolved letter');
    }
    pieceGroup(step.at,type).forEach(letter=>visited.add(letter));
    if(step.append)pieceGroup(step.append,type).forEach(letter=>visited.add(letter));
  }
}

for(const [example,path,memo] of [
  [EXAMPLES['corner-walk'],'AKNA','KN'],
  [EXAMPLES['corner-3'],'ANKA','NK'],
  [EXAMPLES['corner-5'],'ANKSFA','NKSF'],
  [EXAMPLES['corner-5-away'],'AUJNTA','UJNT']
] as const){
  const state=startState(example);
  const steps=guidedSteps(example,'corner');
  assert.ok(steps.every(step=>step.kind!=='break'),example.id);
  assert.equal(steps.map(step=>step.at).join('')+destination(state,steps[steps.length-1].at,'corner'),path,example.id);
  assert.equal(example.corners,memo);
  assert.ok(gradeMemo(state,example.corners,'corner').isSolved,example.id);
  assert.ok(gradeMemo(state,'','edge').isSolved,example.id+' keeps edges solved');
}
assert.equal(EXAMPLES['corner-3'].moves.join(' '),"U F' U' B' U F U' B");
assert.equal(EXAMPLES['corner-walk'].moves.join(' '),"B' U F' U' B U F U'");
assert.deepEqual(stickerColors(startState(EXAMPLES['corner-walk']),'A','corner'),['green','red','yellow']);
assert.equal(destination(startState(EXAMPLES['corner-walk']),'A','corner'),'K');
assert.equal(destination(startState(EXAMPLES['corner-walk']),'K','corner'),'N');
assert.equal(destination(startState(EXAMPLES['corner-walk']),'N','corner'),'A');

const cornerViews=renderTracePerspective(startState(EXAMPLES['corner-5-away']),HOME_CAMERA,'A','K',true,'corner')+renderTracePerspective(startState(EXAMPLES['corner-5-away']),{yaw:HOME_CAMERA.yaw+Math.PI,pitch:-HOME_CAMERA.pitch},'A','K',true,'corner');
assert.equal(new Set([...cornerViews.matchAll(/data-sticker="([^"]+)"/g)].map(match=>match[1])).size,54);
assert.equal(new Set([...cornerViews.matchAll(/data-letter="([^"]+)"/g)].map(match=>match[1])).size,24);
const cornerMatches=[...cornerViews.matchAll(/data-letter="([A-X])"[^>]*>.*?<text [^>]*>([A-X])<\/text>/g)];
assert.equal(cornerMatches.length,24);
for(const [,position,displayed] of cornerMatches)assert.equal(displayed,destination(startState(EXAMPLES['corner-5-away']),position,'corner'),position);
assert.equal((renderTracePerspective(startState(EXAMPLES['corner-walk']),HOME_CAMERA,'','',false,'corner').match(/<text /g)??[]).length,0);
assert.equal((renderTracePerspective(startState(EXAMPLES['corner-walk']),HOME_CAMERA,'','',true,'corner').match(/<text /g)??[]).length,12);

const corners=cornerCycleStates();
assert.equal(corners.firstPath,'AKNCSA');
assert.equal(corners.first,'KNCS');
assert.equal(corners.second,'DOD');
assert.equal(destination(corners.partial,'A','corner'),'A');
assert.deepEqual(cornerLetters.filter(letter=>destination(corners.partial,letter,'corner')!==letter),['D','F','I','O','T','W']);
assert.equal(firstUnsolved(corners.partial,'corner',cornerLetters),'D');
assert.ok(gradeMemo(corners.partial,corners.second,'corner').isSolved);
assert.ok(gradeMemo(corners.complete,'','corner').isSolved);

for(const [id,memo] of [
  ['corner-cycle-two','CXBDUB'],
  ['corner-buffer-home','BUMTB'],
  ['corner-cycle-three','IXOBUBCVC'],
  ['twist-two-corners','CJDI'],
  ['twist-buffer-end','DGCBQ'],
  ['twist-other','JLBIKN'],
  ['twist-mixed','JFBNGTSVU']
] as const){
  const example=EXAMPLES[id];
  assert.equal(example.corners,memo,id);
  assert.equal(guidedSteps(example,'corner').map(step=>step.append).join(''),memo,id);
  assert.ok(gradeMemo(startState(example),memo,'corner').isSolved,id);
  assert.equal(solvePlan(startState(example),example.edges,example.corners,example.parity),SOLVED_FACELETS,id);
  assertCyclesStartAtFirstUnsolved(example,'corner');
}
assertCyclesStartAtFirstUnsolved(EXAMPLES['full-odd'],'corner');
assert.equal(destination(startState(EXAMPLES['twist-buffer-end']),'C','corner'),'R');
assert.equal(destination(startState(EXAMPLES['twist-other']),'L','corner'),'E');

const twistScramble="R F' R' F2 D F' U2 F D' F2 R F R' U2";
assert.equal(EXAMPLES['twist-one'].moves.join(' '),twistScramble);
assert.equal(EXAMPLES['twist-two'].moves.join(' '),"U2 R F' R' F2 D F' U2 F D' F2 R F R'");
const twisted=twistedCornerStates();
assert.equal(twisted.scramble,twistScramble);
assert.deepEqual(stickerColors(twisted.start,'C','corner'),['green','red','white']);
assert.equal(destination(twisted.start,'C','corner'),'J');
assert.ok(gradeMemo(twisted.start,'CJ','corner').isSolved);
assert.ok(gradeMemo(twisted.start,'JM','corner').isSolved);
assert.ok(gradeMemo(twisted.start,'MC','corner').isSolved);
assert.ok(!gradeMemo(twisted.start,'JC','corner').isSolved);
assert.ok(!gradeMemo(twisted.start,'CM','corner').isSolved);
assert.equal(destination(startState(EXAMPLES['twist-two']),'C','corner'),'M');
assert.ok(gradeMemo(startState(EXAMPLES['twist-two']),'CM','corner').isSolved);
assert.deepEqual(stickerColors(twisted.afterC,'A','corner'),['green','white','red']);
assert.equal(destination(twisted.afterC,'A','corner'),'J');
assert.equal(twisted.afterJ,SOLVED_FACELETS);

const cornersLesson=readFileSync('public/guides/tracing-corners.html','utf8');
assert.match(cornersLesson,/Follow the corners/);
assert.match(cornersLesson,/More than one cycle/);
assert.match(cornersLesson,/Twisted corners/);
assert.match(cornersLesson,/id="new-cycle"/);
assert.match(cornersLesson,/id="twisted-corners"/);
assert.match(cornersLesson,/data-corner-challenge/);
assert.match(cornersLesson,/data-corner-cycles/);
assert.match(cornersLesson,/data-twisted-corners/);
assert.doesNotMatch(cornersLesson,/data-guided-trace|data-independent-trace/);
assert.match(readFileSync('src/ui/edge-trace-lesson.ts','utf8'),/trace-step-states/);
assert.doesNotMatch(readFileSync('src/ui/edge-trace-lesson.ts','utf8'),/trace-flip-states/);
