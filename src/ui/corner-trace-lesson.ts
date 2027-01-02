import { EXAMPLES, startState, destination, guidedSteps, gradeMemo, solvePlan, type Example } from '../services/course-examples.js';
import { by, mountCube, mountLessonSteps, mountPractice, spaced } from './trace-widgets.js';

export function mountCornerChallenge(host:HTMLElement) {
  const example=EXAMPLES['corner-walk'];
  host.innerHTML='<p>Scramble: <code></code></p><div data-cube-view></div>';
  by(host,'code').textContent=example.moves.join(' ');
  mountCube(by(host,'[data-cube-view]'),startState(example),'hints','corner').mark('A');
}

/** The first cycle uses the normal corner swaps, leaving the second cycle in place. */
export function cornerCycleStates(example:Example=EXAMPLES['full-odd']){
  const initial=startState(example);
  const steps=guidedSteps(example,'corner');
  const close=steps.findIndex(step=>step.kind==='close');
  const first=steps.slice(0,close+1).map(step=>step.append).join('');
  const second=steps.slice(close+1).map(step=>step.append).join('');
  const partial=solvePlan(initial,'',first,false);
  const complete=solvePlan(partial,'',second,false);
  return {initial,first,second,partial,complete,firstPath:'A'+first+destination(initial,steps[close].at,'corner')};
}

export function mountCornerCycles(host:HTMLElement){
  const example=EXAMPLES['full-odd'];
  const {initial,first,second,partial,complete,firstPath}=cornerCycleStates(example);
  host.innerHTML=`
    <nav class="trace-example-nav" aria-label="More than one cycle steps">
      <button type="button" data-cycle-nav="1">1. First cycle</button>
      <button type="button" data-cycle-nav="2">2. Second cycle</button>
      <button type="button" data-cycle-nav="3">3. Practice</button>
    </nav>
    <div data-cycle-step="1">
      <h2>Step 1 — First cycle</h2>
      <p>Start at the top-back-left buffer (<code>A</code>) and trace the cycle until you return to it. Use the cube below or scramble your own solved cube with white on top and green in front. Focus only on corners.</p>
      <p data-scramble></p><div data-start-cube></div>
      <label>First cycle memo (optional)<input data-first-memo autocomplete="off" spellcheck="false"></label>
      <details class="trace-answer" data-first-answer>
        <summary>Show the answer</summary>
        <p>First cycle <code>${[...firstPath].join(' → ')}</code></p>
        <ol>
          <li>At <code>A</code>, the green sticker of the green-red-yellow corner belongs at <code>K</code>.</li>
          <li>At <code>K</code>, the red sticker of the red-white-blue corner belongs at <code>N</code>.</li>
          <li>At <code>N</code>, the white sticker of the white-red-green corner belongs at <code>C</code>.</li>
          <li>At <code>C</code>, the blue sticker of the blue-yellow-orange corner belongs at <code>S</code>.</li>
          <li>At <code>S</code>, the white sticker of the white-orange-blue corner takes you back to <code>A</code>.</li>
        </ol>
        <p>Memo <code>${spaced(first)}</code></p>
        <p role="status" data-first-feedback></p>
      </details>
      <h3>Would following this cycle solve all the corners?</h3>
      <p>Look carefully at the cube. Are there any misplaced corners that weren't part of your cycle? Continue to Step 2 to see the cube after following the first cycle.</p>
    </div>
    <div data-cycle-step="2" hidden>
      <h2>Step 2 — Second cycle</h2>
      <p>This is the cube after solving the first cycle. The buffer is home, but two corners are still misplaced. Those corners form a second cycle of their own.</p>
      <p>Start at the first letter that is unsolved. <code>A</code>, <code>B</code> and <code>C</code> are solved, so start at <code>D</code>.</p>
      <div data-partial-cube></div>
      <p>Write the starting letter, follow the cycle the usual way, and write the closing letter too. The first swap brings the corner at <code>D</code> into the buffer when you execute the memo.</p>
      <label>Second cycle memo (optional)<input data-second-memo autocomplete="off" spellcheck="false"></label>
      <details class="trace-answer" data-second-answer>
        <summary>Show the answer</summary>
        <p>Second cycle <code>D → O → D</code></p>
        <ol>
          <li>At <code>D</code>, the red sticker of the red-yellow-blue corner belongs at <code>O</code>.</li>
          <li>At <code>O</code>, the white sticker of the white-green-orange corner takes you back to <code>D</code>.</li>
        </ol>
        <p>The opening and closing letters are both recorded. The first swap brings a piece into the buffer and the last swap puts the final piece home.</p>
        <p>Complete memo <code>${spaced(first)} | ${spaced(second)}</code></p>
        <p role="status" data-second-feedback></p>
        <div data-final-result>
          <h3>All corners are home</h3>
          <div data-complete-cube></div>
          <p>Both cycles together solve all 8 corners. Focus on the corners; some edges may still be scrambled.</p>
        </div>
      </details>
      <p>Each time a cycle ends, check for unsolved corners you haven’t traced. If any remain, start another cycle.</p>
    </div>
    <div data-cycle-step="3" hidden>
      <h2>Step 3 — Practice</h2>
      <p>Trace each scramble using the cube or your own. Follow the buffer first, then look for any unsolved corners and start another cycle. Repeat until every corner is accounted for. Your memo may differ from the example if you choose a different starting corner.</p>
      <div data-cycle-practice></div>
      <p><a href="#twisted-corners">Continue to twisted corners →</a></p>
    </div>
    <div class="guided-actions trace-example-actions">
      <button type="button" data-cycle-prev>Previous step</button>
      <button type="button" data-cycle-next></button>
    </div>`;
  by(host,'[data-scramble]').textContent='Scramble: '+example.moves.join(' ');
  mountCube(by(host,'[data-start-cube]'),initial,'hints','corner').mark('A');
  mountCube(by(host,'[data-partial-cube]'),partial,'hints','corner').mark('D');
  mountCube(by(host,'[data-complete-cube]'),complete,'hints','corner');
  const firstInput=by<HTMLInputElement>(host,'[data-first-memo]');
  const firstAnswer=by<HTMLDetailsElement>(host,'[data-first-answer]');
  const firstFeedback=()=>{const memo=firstInput.value.replace(/\s/g,'').toUpperCase();by(host,'[data-first-feedback]').textContent=memo?(memo===first?'Correct!':'Compare your letters with the first cycle above.'):'';};
  firstAnswer.ontoggle=()=>{if(firstAnswer.open)firstFeedback();};
  firstInput.oninput=firstFeedback;
  const secondInput=by<HTMLInputElement>(host,'[data-second-memo]');
  const secondAnswer=by<HTMLDetailsElement>(host,'[data-second-answer]');
  const secondFeedback=()=>{
    const status=by(host,'[data-second-feedback]');
    if(!secondInput.value.trim()){status.textContent='';return;}
    try{status.textContent=gradeMemo(partial,secondInput.value,'corner').isSolved?'Correct! This memo solves the remaining corners.':'Compare your memo with the second cycle above.';}catch(err){status.textContent=(err as Error).message;}
  };
  secondAnswer.ontoggle=()=>{if(secondAnswer.open)secondFeedback();};
  secondInput.oninput=secondFeedback;
  let practiceMounted=false;
  mountLessonSteps(host,'cycle',3,step=>step===1?'Continue to Step 2 →':'Continue to Step 3 →',step=>{
    if(step===3&&!practiceMounted){
      mountCornerPractice(by(host,'[data-cycle-practice]'),'corner-cycle-two corner-buffer-home corner-cycle-three');
      practiceMounted=true;
    }
  });
}

/** Start, after the first letter, and after both letters of a twisted top-front-right corner. */
export function twistedCornerStates(example:Example=EXAMPLES['twist-one']){
  const start=startState(example);
  const afterC=solvePlan(start,'','C',false);
  const afterJ=solvePlan(afterC,'','J',false);
  return {start,afterC,afterJ,scramble:example.moves.join(' ')};
}

export function mountTwistedCorners(host:HTMLElement){
  const example=EXAMPLES['twist-one'];
  const {start,afterC,afterJ,scramble}=twistedCornerStates(example);
  host.innerHTML=`
    <nav class="trace-example-nav" aria-label="Twisted corners steps">
      <button type="button" data-twist-nav="1">1. Spot the twist</button>
      <button type="button" data-twist-nav="2">2. Write two letters</button>
      <button type="button" data-twist-nav="3">3. See why it works</button>
      <button type="button" data-twist-nav="4">4. Practice</button>
    </nav>
    <div data-twist-step="1">
      <h2>Step 1 — Spot the twist</h2>
      <p>Use the cube below or scramble your own solved cube with white on top and green in front. Look at the top-front-right corner.</p>
      <p data-scramble></p>
      <div data-twist-start></div>
      <p>This white-green-red corner is in the right place, but green is on top instead of white. It's home, but twisted.</p>
      <p>We'll fix it with two letters. The first, <code>C</code>, takes the corner out to the buffer. The second, <code>J</code>, puts it back the right way round.</p>
    </div>
    <div data-twist-step="2" hidden>
      <h2>Step 2 — Write two letters</h2>
      <p>Start at <code>C</code>, the sticker on top. It's green, and green belongs at <code>J</code>. So write <code>C J</code>.</p>
      <p>Keep that order. <code>J C</code> twists the corner the wrong way.</p>
      <p>If the corner is twisted the other way, red is on top. Red belongs at <code>M</code>, so write <code>C M</code>.</p>
      <div data-twist-write></div>
      <label>Your memo (optional)<input data-twist-memo autocomplete="off" spellcheck="false"></label>
      <p role="status" data-twist-feedback></p>
    </div>
    <div data-twist-step="3" hidden>
      <h2>Step 3 — See why it works</h2>
      <p>Each letter swaps the buffer with that position. Watch the twisted corner move out and come back.</p>
      <div class="trace-step-states">
        <figure>
          <figcaption>Start</figcaption>
          <div data-twist-before></div>
          <p>The top-front-right corner is home, but twisted. The buffer is twisted too.</p>
        </figure>
        <figure>
          <figcaption>After <code>C</code></figcaption>
          <div data-twist-after-c></div>
          <p>The twisted corner is now in the buffer. Its top sticker belongs at <code>J</code>.</p>
        </figure>
        <figure>
          <figcaption>After <code>J</code></figcaption>
          <div data-twist-after-j></div>
          <p>It goes back to the same place, the right way round.</p>
        </figure>
      </div>
      <p>Two edges also swap after <code>C</code>, and <code>J</code> puts them back. The buffer started twisted too and is fixed by the same two swaps, so it gets no letters.</p>
    </div>
    <div data-twist-step="4" hidden>
      <h2>Step 4 — Practice</h2>
      <p>Trace each cube from easiest to hardest. Write two letters for every twisted corner, in the order the rule gives. Your memo may differ if you choose a different starting corner or sticker.</p>
      <div data-twist-practice></div>
    </div>
    <div class="guided-actions trace-example-actions">
      <button type="button" data-twist-prev>Previous step</button>
      <button type="button" data-twist-next></button>
    </div>`;
  by(host,'[data-scramble]').textContent='Scramble: '+scramble;
  mountCube(by(host,'[data-twist-start]'),start,'hints','corner').mark('C');
  mountCube(by(host,'[data-twist-write]'),start,'hints','corner').mark('C');
  mountCube(by(host,'[data-twist-before]'),start,'hints','corner').mark('C');
  mountCube(by(host,'[data-twist-after-c]'),afterC,'hints','corner').mark('A');
  mountCube(by(host,'[data-twist-after-j]'),afterJ,'hints','corner').mark('C');
  const memo=by<HTMLInputElement>(host,'[data-twist-memo]');
  const feedback=()=>{
    const status=by(host,'[data-twist-feedback]');
    if(!memo.value.trim()){status.textContent='';return;}
    try{status.textContent=gradeMemo(start,memo.value,'corner').isSolved?'Correct! These two letters solve the twisted corner.':'Write the letter where the sticker is, then the letter where it belongs: C J. J M and M C follow the same rule from the other stickers.';}catch(err){status.textContent=(err as Error).message;}
  };
  memo.oninput=feedback;
  let practiceMounted=false;
  mountLessonSteps(host,'twist',4,step=>'Continue to Step '+(step+1)+' →',step=>{
    if(step===4&&!practiceMounted){
      mountCornerPractice(by(host,'[data-twist-practice]'),'twist-two-corners twist-buffer-end twist-other twist-mixed');
      practiceMounted=true;
    }
  });
}

export function mountCornerPractice(host:HTMLElement, exampleIds=host.dataset.cornerPractice){
  mountPractice(host,exampleIds,'corner',{
    descriptions:{
      'corner-3':'A short path, similar to the previous example. All three corners are visible from the starting position.',
      'corner-5':'Follow a longer path. You’ll need to look around the cube to find some of the stickers.',
      'corner-5-away':'Try another path that takes you around different faces of the cube. See if you can complete it without hints.',
      'corner-cycle-two':'Trace the first cycle from the buffer, then check whether a second cycle remains.',
      'corner-buffer-home':'The buffer is already home. Find a misplaced corner and trace that cycle.',
      'corner-cycle-three':'Keep checking for misplaced corners each time you finish a cycle.',
      'twist-two-corners':'Two corners are home but twisted, and the buffer is already home. Write two letters for each twisted corner.',
      'twist-buffer-end':'The first cycle ends on R, another buffer sticker. Leave R out.',
      'twist-other':'A cycle ends on a different sticker of its starting corner. Write the letter you actually reach.',
      'twist-mixed':'Everything together: the first cycle, a twisted corner, and another remaining cycle.'
    },
    titles:{
      'corner-3':'Three corners','corner-5':'Five corners','corner-5-away':'Five corners, other faces',
      'corner-cycle-two':'First and second cycle','corner-buffer-home':'Buffer already home','corner-cycle-three':'Three cycles',
      'twist-two-corners':'Two twisted corners','twist-buffer-end':'A twist and a buffer ending','twist-other':'Returning to another sticker','twist-mixed':'Everything together'
    }
  });
}
