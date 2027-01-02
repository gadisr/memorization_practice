import { EXAMPLES, startState, destination, guidedSteps, gradeMemo, solvePlan, type Example } from '../services/course-examples.js';
import { by, button, mountCube, mountLessonSteps, mountPractice, mountWalkthrough, renderEdgePerspective, spaced, HOME_CAMERA, type CubeCamera } from './trace-widgets.js';

export { renderEdgePerspective, HOME_CAMERA, type CubeCamera };

export function mountEdgeChallenge(host:HTMLElement) {
  const example=EXAMPLES['edge-3'];
  host.innerHTML='<p>Scramble: <code></code></p><div data-cube-view></div>';
  by(host,'code').textContent=example.moves.join(' ');
  mountCube(by(host,'[data-cube-view]'),startState(example),'hints').mark('b');
}

/** The first cycle uses the normal edge swaps, leaving the second cycle in place. */
export function cycleDiscoveryStates(example:Example=EXAMPLES['full-even']){
  const initial=startState(example);
  const steps=guidedSteps(example,'edge');
  const close=steps.findIndex(step=>step.kind==='close');
  const first=steps.slice(0,close+1).map(step=>step.append).join('');
  const second=steps.slice(close+1).map(step=>step.append).join('');
  const partial=solvePlan(initial,first,'',false);
  const complete=solvePlan(partial,second,'',false);
  return {initial,first,second,partial,complete,firstPath:'b'+first+destination(initial,steps[close].at,'edge')};
}

export function mountCycleDiscovery(host:HTMLElement){
  const example=EXAMPLES['full-even'];
  const {initial,first,second,partial,complete,firstPath}=cycleDiscoveryStates(example);
  host.innerHTML=`
    <nav class="trace-example-nav" aria-label="More than one cycle steps">
      <button type="button" data-cycle-nav="1">1. First cycle</button>
      <button type="button" data-cycle-nav="2">2. Second cycle</button>
      <button type="button" data-cycle-nav="3">3. Practice</button>
    </nav>
    <div data-cycle-step="1">
      <h2>Step 1 — First cycle</h2>
      <p>Start at the top-right buffer (<code>b</code>) and trace the cycle until you return to it. Use the cube below or scramble your own solved cube with white on top and green in front. Focus only on edges.</p>
      <p data-scramble></p><div data-start-cube></div>
      <label>First cycle memo (optional)<input data-first-memo autocomplete="off" spellcheck="false"></label>
      <details class="trace-answer" data-first-answer>
        <summary>Show the answer</summary>
        <p>First cycle <code>${[...firstPath].join(' → ')}</code></p>
        <p>Memo <code>${spaced(first)}</code></p>
        <p role="status" data-first-feedback></p>
      </details>
      <h3>Would following this cycle solve all the edges?</h3>
      <p>Look carefully at the cube. Are there any misplaced edges that weren't part of your cycle? Continue to Step 2 to see the cube after following the first cycle.</p>
    </div>
    <div data-cycle-step="2" hidden>
      <h2>Step 2 — Second cycle</h2>
      <p>This is the cube after solving the first cycle. The buffer is home, but three edges are still misplaced. Those edges form a second cycle of their own.</p>
      <p>Start at the first letter that is unsolved. Going through the alphabet, <code>a</code> and <code>b</code> are solved, so start at <code>c</code>, the top sticker at top-front.</p>
      <div data-partial-cube></div>
      <p>Write the starting letter, follow the cycle the usual way, and write the closing letter too. The first swap brings the edge at <code>c</code> into the buffer when you execute the memo.</p>
      <label>Second cycle memo (optional)<input data-second-memo autocomplete="off" spellcheck="false"></label>
      <details class="trace-answer" data-second-answer>
        <summary>Show the answer</summary>
        <p>Second cycle <code>${[...second].join(' → ')}</code></p>
        <ol>
          <li>At <code>c</code>, the red sticker of the red-blue edge belongs on the right face at back-right (<code>n</code>).</li>
          <li>At <code>n</code>, the red sticker of the red-green edge belongs on the right face at front-right (<code>p</code>).</li>
          <li>At <code>p</code>, the white sticker of the white-green edge takes you back to top-front (<code>c</code>).</li>
        </ol>
        <p>The opening and closing letters are both recorded. The first swap brings a piece into the buffer and the last swap puts the final piece home.</p>
        <p>Complete memo <code>${spaced(first)} | ${spaced(second)}</code></p>
        <p role="status" data-second-feedback></p>
        <div data-final-result>
          <h3>All edges are home</h3>
          <div data-complete-cube></div>
          <p>Both cycles together solve all 12 edges. The corners are for a later lesson.</p>
        </div>
      </details>
      <p>Each time a cycle ends, check for unsolved edges you haven’t traced. If any remain, start another cycle.</p>
    </div>
    <div data-cycle-step="3" hidden>
      <h2>Step 3 — Practice</h2>
      <p>Trace each scramble using the cube or your own. Follow the buffer first, then look for any unsolved edges and start another cycle. Repeat until every edge is accounted for. Your memo may differ from the example if you choose a different starting edge.</p>
      <div data-cycle-practice></div>
      <p><a href="#flipped-edges">Continue to flipped edges →</a></p>
    </div>
    <div class="guided-actions trace-example-actions">
      <button type="button" data-cycle-prev>Previous step</button>
      <button type="button" data-cycle-next></button>
    </div>`;
  by(host,'[data-scramble]').textContent='Scramble: '+example.moves.join(' ');
  mountCube(by(host,'[data-start-cube]'),initial,'hints').mark('b');
  mountCube(by(host,'[data-partial-cube]'),partial,'hints').mark('c');
  mountCube(by(host,'[data-complete-cube]'),complete,'hints');
  const firstInput=by<HTMLInputElement>(host,'[data-first-memo]');
  const firstAnswer=by<HTMLDetailsElement>(host,'[data-first-answer]');
  const firstFeedback=()=>{const memo=firstInput.value.replace(/\s/g,'').toLowerCase();by(host,'[data-first-feedback]').textContent=memo?(memo===first?'Correct!':'Compare your letters with the first cycle above.'):'';};
  firstAnswer.ontoggle=()=>{if(firstAnswer.open)firstFeedback();};
  firstInput.oninput=firstFeedback;
  const secondInput=by<HTMLInputElement>(host,'[data-second-memo]');
  const secondAnswer=by<HTMLDetailsElement>(host,'[data-second-answer]');
  const secondFeedback=()=>{
    const status=by(host,'[data-second-feedback]');
    if(!secondInput.value.trim()){status.textContent='';return;}
    try{status.textContent=gradeMemo(partial,secondInput.value,'edge').isSolved?'Correct! This memo solves the remaining edges.':'Compare your memo with the second cycle above.';}catch(err){status.textContent=(err as Error).message;}
  };
  secondAnswer.ontoggle=()=>{if(secondAnswer.open)secondFeedback();};
  secondInput.oninput=secondFeedback;
  let practiceMounted=false;
  mountLessonSteps(host,'cycle',3,step=>step===1?'Continue to Step 2 →':'Continue to Step 3 →',step=>{
    if(step===3&&!practiceMounted){
      mountEdgePractice(by(host,'[data-cycle-practice]'),'full-odd edge-5-break cycle-multiple');
      practiceMounted=true;
    }
  });
}

/** Start, after the first letter, and after both letters of a flipped top-front edge. */
export function flippedEdgeStates(example:Example=EXAMPLES.flipped){
  const start=startState(example);
  const afterC=solvePlan(start,'c','',false);
  const afterI=solvePlan(afterC,'i','',false);
  return {start,afterC,afterI,scramble:example.moves.join(' ')};
}

export function mountFlippedEdges(host:HTMLElement){
  const example=EXAMPLES.flipped;
  const {start,afterC,afterI,scramble}=flippedEdgeStates(example);
  host.innerHTML=`
    <nav class="trace-example-nav" aria-label="Flipped edges steps">
      <button type="button" data-flip-nav="1">1. Spot the flip</button>
      <button type="button" data-flip-nav="2">2. Write both letters</button>
      <button type="button" data-flip-nav="3">3. See why it works</button>
      <button type="button" data-flip-nav="4">4. Practice</button>
    </nav>
    <div data-flip-step="1">
      <h2>Step 1 — Spot the flip</h2>
      <p>Use the cube below or scramble your own solved cube with white on top and green in front. Look at the top-front edge.</p>
      <p data-scramble></p>
      <div data-flip-start></div>
      <p>This white-green edge is in the right place, but green is on top and white is in front. It's home, but flipped.</p>
      <p>We'll fix it with its own two letters. The first, <code>c</code>, takes the edge out to the buffer. The second, <code>i</code>, puts it back the right way round.</p>
    </div>
    <div data-flip-step="2" hidden>
      <h2>Step 2 — Write both letters</h2>
      <p>Start at <code>c</code>, the sticker on top. It's green, and green belongs at <code>i</code>, the other side of the same edge. So write <code>c i</code>.</p>
      <p>For a flipped edge, write the letter where you start, then the letter on its other side. <code>i c</code> works too.</p>
      <div data-flip-write></div>
      <label>Your memo (optional)<input data-flip-memo autocomplete="off" spellcheck="false"></label>
      <p role="status" data-flip-feedback></p>
    </div>
    <div data-flip-step="3" hidden>
      <h2>Step 3 — See why it works</h2>
      <p>Each letter swaps the buffer with that position. Watch the flipped edge move out and come back.</p>
      <div class="trace-step-states">
        <figure>
          <figcaption>Start</figcaption>
          <div data-flip-before></div>
          <p>The top-front edge is home, but flipped. The buffer is flipped too.</p>
        </figure>
        <figure>
          <figcaption>After <code>c</code></figcaption>
          <div data-flip-after-c></div>
          <p>The flipped edge is now in the buffer. Its top sticker belongs at <code>i</code>.</p>
        </figure>
        <figure>
          <figcaption>After <code>i</code></figcaption>
          <div data-flip-after-i></div>
          <p>It goes back to the same place, the right way round.</p>
        </figure>
      </div>
      <p>Two corners also swap after <code>c</code>, and <code>i</code> puts them back. The buffer started flipped too and is fixed by the same two swaps, so it gets no letters.</p>
    </div>
    <div data-flip-step="4" hidden>
      <h2>Step 4 — Practice</h2>
      <p>Trace each cube from easiest to hardest. Write both letters of every flipped edge. Your memo may differ if you choose a different starting edge or letter order.</p>
      <div data-flip-practice></div>
    </div>
    <div class="guided-actions trace-example-actions">
      <button type="button" data-flip-prev>Previous step</button>
      <button type="button" data-flip-next></button>
    </div>`;
  by(host,'[data-scramble]').textContent='Scramble: '+scramble;
  mountCube(by(host,'[data-flip-start]'),start,'hints').mark('c');
  mountCube(by(host,'[data-flip-write]'),start,'hints').mark('c');
  mountCube(by(host,'[data-flip-before]'),start,'hints').mark('c');
  mountCube(by(host,'[data-flip-after-c]'),afterC,'hints').mark('b');
  mountCube(by(host,'[data-flip-after-i]'),afterI,'hints').mark('c');
  const memo=by<HTMLInputElement>(host,'[data-flip-memo]');
  const feedback=()=>{
    const status=by(host,'[data-flip-feedback]');
    if(!memo.value.trim()){status.textContent='';return;}
    try{status.textContent=gradeMemo(start,memo.value,'edge').isSolved?'Correct! Both letters solve the flipped edge.':'Write both letters of the flipped edge: c i, or i c.';}catch(err){status.textContent=(err as Error).message;}
  };
  memo.oninput=feedback;
  let practiceMounted=false;
  mountLessonSteps(host,'flip',4,step=>'Continue to Step '+(step+1)+' →',step=>{
    if(step===4&&!practiceMounted){
      mountEdgePractice(by(host,'[data-flip-practice]'),'flip-two flip-one flip-other flip-both');
      practiceMounted=true;
    }
  });
}

export function mountEdgeWalkthrough(host:HTMLElement){
  mountWalkthrough(host,host.dataset.edgeWalkthrough,'edge',host.hasAttribute('data-hide-scramble'));
}

export function mountEdgePractice(host:HTMLElement, exampleIds=host.dataset.edgePractice){
  mountPractice(host,exampleIds,'edge',{
    hideScramble:['flip-two'],
    descriptions:{
      'edge-3-reverse':'A short path, similar to the previous example. All three edges are visible from the starting position.',
      'edge-5':'Follow a longer path. You’ll need to look underneath the cube to find some of the stickers.',
      'edge-5-away':'Try another path that takes you around different faces of the cube. See if you can complete it without hints.',
      'edge-5-break':'The buffer is already home. Find a misplaced edge and trace that cycle.',
      'full-odd':'Trace the first cycle from the buffer, then check whether a second cycle remains.',
      'cycle-multiple':'Keep checking for misplaced edges each time you finish a cycle.',
      'flip-two':'Two edges are home but flipped, and the buffer is already home. Write both letters of each flipped edge.',
      'flip-one':'The first cycle ends on m, the buffer’s other side. Leave m out, then write both letters of the flipped edge.',
      'flip-other':'A longer cycle that ends on the other sticker of its starting edge. Write the letter you actually reach.',
      'flip-both':'Everything together: the first cycle, a flipped edge, and another remaining cycle.'
    },
    titles:{
      'edge-5-break':'Buffer already home','full-odd':'First and second cycle','cycle-multiple':'Three cycles',
      'flip-two':'Two flipped edges','flip-one':'One flipped edge and a buffer ending','flip-other':'Returning to the other sticker','flip-both':'A flip and another cycle'
    }
  });
}

export function openCycleSection(){
  const hash=location.hash;
  const selector=['#new-cycle','#cycle-breaks'].includes(hash)?'#cycle-breaks':['#flipped-edges','#edge-orientation'].includes(hash)?'#edge-orientation':hash==='#twisted-corners'?'#corner-twists':['#person-item','#memory-palace','#setup-moves','#edge-practice','#corner-setups','#corner-practice'].includes(hash)?hash:null;
  if(selector){const disclosure=document.querySelector<HTMLDetailsElement>(selector);if(disclosure)disclosure.open=true;}
  if(hash==='#new-cycle'){const corners=document.querySelector<HTMLDetailsElement>('#corner-cycles');if(corners)corners.open=true;}
}
