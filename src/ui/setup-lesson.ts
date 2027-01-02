// Lessons 6 and 7: setup-move widgets on the rotating 3D cube.

import { EXAMPLES, executionStages, startState, stickerColors, type ExampleId } from '../services/course-examples.js';
import { applyMovesToFacelets, SOLVED_FACELETS } from '../services/cube-facelets.js';
import { applyLetter } from '../services/execution-tracker.js';
import { SETUP_RULES, checkSetup, courseSetup, disturbedPieces, inverseMoves, setupGuide, setupRoute, stickerAfter, wrongStickers, type SetupType } from '../services/setup-guide.js';
import { by, button, mountCube, spaced, type StickerRole } from './trace-widgets.js';
import { EDGE_SWAP_ALGORITHM } from '../services/move-applier.js';
import { trackEvent } from '../services/analytics.js';

const typeOf = (value:string|undefined):SetupType => value==='corners'||value==='corner'?'corner':'edge';
const words = (moves:string) => moves.split(/\s+/).filter(Boolean);
const code = (moves:string) => moves?`<code>${moves}</code>`:'none';
const piece = (type:SetupType) => type==='edge'?'edge':'corner';
const spotName = (type:SetupType) => type==='edge'?'<code>d</code>, the top-left edge':'<code>P</code>, the front-right-bottom corner';
const layerOf = (move:string) => move.replace(/['2]/g,'');
const turnName = (move:string) => `<code>${move}</code>`;

/** Marks for the pieces a setup must protect, plus the swap spot. */
function protectedRoles(type:SetupType):Record<string,StickerRole> {
  const rules=SETUP_RULES[type];
  return Object.fromEntries([...rules.buffer,...rules.sidePieces].map(l=>[l,'protect' as const]).concat([[rules.swapSpot,'spot']]));
}

/** Buttons for every turn of the given layers, in the usual clockwise, prime and half-turn order. */
function turnButtons(layers:string[]):string {
  return '<div class="setup-turns" role="group" aria-label="Turns">'+layers.flatMap(layer=>['',  "'",'2'].map(suffix=>`<button type="button" data-turn="${layer+suffix}">${layer+suffix}</button>`)).join('')+'</div>';
}

const layerNotes:Record<SetupType,Record<string,string>> = {
  edge: {
    U:'moves the buffer and both corners the swap trades', R:'moves the buffer and both corners the swap trades',
    F:'moves corner <code>C</code>', B:'moves corner <code>B</code>',
    L:'leaves the buffer and corners <code>B</code> and <code>C</code> where they are', D:'leaves the buffer and corners <code>B</code> and <code>C</code> where they are',
    Lw:'turns the left face and the middle slice beside it, and leaves every protected piece alone', Dw:'turns the bottom face and the middle slice beside it, and leaves every protected piece alone'
  },
  corner: {
    U:'moves the buffer and both edges the swap trades', L:'moves the buffer and edge <code>d</code>/<code>e</code>', B:'moves the buffer and edge <code>a</code>/<code>q</code>',
    R:'leaves the buffer and edges <code>a</code> and <code>d</code> where they are', F:'leaves the buffer and edges <code>a</code> and <code>d</code> where they are', D:'leaves the buffer and edges <code>a</code> and <code>d</code> where they are'
  }
};

/** Try any turn on a solved cube and see which protected pieces it moves. */
export function mountSetupExplorer(host:HTMLElement) {
  const type=typeOf(host.dataset.setupExplorer), rules=SETUP_RULES[type];
  host.innerHTML=`<div class="setup-widget"><div data-cube></div><div class="setup-panel">
    <p class="setup-key"><span data-key="protect">Protected</span> <span data-key="spot">Swap spot</span> <span data-key="moved">Moved</span></p>
    <p><strong>Turns to avoid</strong></p>${turnButtons(rules.avoidLayers)}
    <p><strong>Turns a setup may use</strong></p>${turnButtons(rules.safeLayers)}
    <p role="status" aria-live="polite"></p><button type="button" data-reset>Back to solved</button></div></div>`;
  const cube=mountCube(by(host,'[data-cube]'),SOLVED_FACELETS,'letters',type,{letters:true,roles:protectedRoles(type)});
  const status=(text:string)=>{by(host,'[role=status]').innerHTML=text;};
  status('Press a turn. The cube shows what it does to the protected pieces.');
  host.querySelectorAll<HTMLButtonElement>('[data-turn]').forEach(b=>b.onclick=()=>{
    const move=b.dataset.turn!, moved=disturbedPieces(type,[move]);
    const roles=protectedRoles(type);
    moved.forEach(l=>{roles[l]='moved';});
    cube.update(applyMovesToFacelets(SOLVED_FACELETS,[move]),roles);
    if(moved.length)cube.show(moved[0]);
    status(`${turnName(move)} ${layerNotes[type][layerOf(move)]}. ${moved.length?'Moved: '+moved.map(l=>`<code>${l}</code>`).join(', ')+'. A setup must not use it.':'No protected piece moved, so a setup may use it.'}`);
    host.querySelectorAll('[data-turn]').forEach(other=>other.removeAttribute('aria-pressed'));
    b.setAttribute('aria-pressed','true');
  });
  button(host,'[data-reset]').onclick=()=>{cube.update(SOLVED_FACELETS,protectedRoles(type));host.querySelectorAll('[data-turn]').forEach(other=>other.removeAttribute('aria-pressed'));status('Press a turn. The cube shows what it does to the protected pieces.');};
}

function doorRoles(type:SetupType):Record<string,StickerRole> {
  const rules=SETUP_RULES[type];
  return {...protectedRoles(type),...Object.fromEntries(Object.keys(rules.doors).map(l=>[l,'door' as const]))};
}

/** Pick any sticker, by tapping the cube or choosing its letter, and see its route to the swap spot. */
export function mountSetupMap(host:HTMLElement) {
  const type=typeOf(host.dataset.setupMap), rules=SETUP_RULES[type];
  const letters=[...rules.targets].sort((a,b)=>a.localeCompare(b));
  host.innerHTML=`<div class="setup-widget"><div data-cube></div><div class="setup-panel">
    <p class="setup-key"><span data-key="protect">Protected</span> <span data-key="door">Door</span> <span data-key="spot">Swap spot</span> <span data-key="target">Target</span> <span data-key="route">Route</span></p>
    <label>Sticker <select aria-label="Sticker letter">${letters.map(l=>`<option>${l}</option>`).join('')}</select></label>
    <p data-route></p><p data-detail></p>
    <div class="guided-actions"><button type="button" data-prev>Previous move</button><button type="button" data-next>Next move</button><button type="button" data-reset>Start again</button></div>
    <p role="status" aria-live="polite"></p></div></div>`;
  const select=by<HTMLSelectElement>(host,'select');
  let letter=letters[0], moves:string[]=[], step=0;
  const cube=mountCube(by(host,'[data-cube]'),SOLVED_FACELETS,'letters',type,{letters:true,onPick:pick});
  function rolesFor(at:string):Record<string,StickerRole> {
    const roles=doorRoles(type);
    setupRoute(letter,moves.slice(0,step)).forEach(l=>{if(!(l in roles)||roles[l]==='door')roles[l]='route';});
    roles[at]='target';
    return roles;
  }
  function draw(){
    const at=stickerAfter(letter,moves.slice(0,step));
    cube.update(applyMovesToFacelets(SOLVED_FACELETS,moves.slice(0,step)),rolesFor(at));
    cube.show(at);
    button(host,'[data-prev]').disabled=step===0;
    button(host,'[data-next]').disabled=step===moves.length;
    by(host,'[role=status]').textContent=moves.length?`Move ${step} of ${moves.length}${step?': '+moves[step-1]:''}. The target is at ${at}.`:`${letter} is already at the swap spot. No setup is needed.`;
  }
  function choose(next:string){
    letter=next;select.value=next;
    const {setup,undo}=courseSetup(next);
    moves=words(setup);step=0;
    const guide=setupGuide(next);
    const route=setupRoute(next,moves);
    by(host,'[data-route]').innerHTML=moves.length?`Route of <code>${next}</code>: ${route.map(l=>`<code>${l}</code>`).join(' → ')}`:`<code>${next}</code> is the swap spot.`;
    const door=route.at(-2);
    by(host,'[data-detail]').innerHTML=moves.length
      ? `Setup ${code(setup)}. Undo ${code(undo)}.${door&&door!==next?` It reaches the door <code>${door}</code>, then ${turnName(moves.at(-1)!)} takes it to the swap spot.`:''}${guide.turns?` ${guide.turns} quarter ${guide.turns===1?'turn':'turns'}.`:''}`
      : `Just do the swap, then the next letter.`;
    draw();
  }
  function pick(picked:string){
    if((type==='corner')!==(picked===picked.toUpperCase()))return;
    if(rules.buffer.includes(picked)||!rules.targets.includes(picked)&&picked!==rules.swapSpot){by(host,'[role=status]').textContent=`${picked} is part of the buffer. It is never a target.`;return;}
    choose(picked);
  }
  select.onchange=()=>choose(select.value);
  button(host,'[data-prev]').onclick=()=>{step--;draw();};
  button(host,'[data-next]').onclick=()=>{step++;draw();};
  button(host,'[data-reset]').onclick=()=>{step=0;draw();};
  choose(letters.find(l=>l!==rules.swapSpot&&!rules.buffer.includes(l))??letters[0]);
}

/** Build a setup from the allowed turns. Any safe sequence that brings the target to the swap spot counts. */
export function mountSetupBuilder(host:HTMLElement) {
  const type=typeOf(host.dataset.setupBuilder), rules=SETUP_RULES[type];
  const targets=words(host.dataset.targets??'').filter(l=>rules.targets.includes(l)&&l!==rules.swapSpot);
  host.innerHTML=`<div class="setup-widget"><div data-cube></div><div class="setup-panel">
    <p data-progress></p><p data-task></p>
    ${turnButtons(rules.safeLayers)}
    <div class="guided-actions"><button type="button" data-undo-turn>Undo last turn</button><button type="button" data-clear>Clear turns</button><button type="button" data-check>Check setup</button></div>
    <p role="status" aria-live="polite"></p><p data-answer hidden></p>
    <div class="guided-actions"><button type="button" data-next-target hidden>Next target</button></div></div></div>`;
  let index=0, moves:string[]=[], solved=false;
  const cube=mountCube(by(host,'[data-cube]'),SOLVED_FACELETS,'letters',type,{letters:true});
  const status=(text:string)=>{by(host,'[role=status]').innerHTML=text;};
  function draw(){
    const letter=targets[index];
    const roles:Record<string,StickerRole>={...doorRoles(type)};
    const at=stickerAfter(letter,moves);
    roles[at]='target';
    cube.update(applyMovesToFacelets(SOLVED_FACELETS,moves),roles);
    cube.show(at);
    by(host,'[data-progress]').textContent=`Target ${index+1} of ${targets.length}`;
    by(host,'[data-task]').innerHTML=`Bring <code>${letter}</code> to ${spotName(type)}. Your turns: ${moves.length?moves.map(m=>`<code>${m}</code>`).join(' '):'none yet'}.`;
    button(host,'[data-undo-turn]').disabled=!moves.length;
  }
  function start(next:number){
    index=next;moves=[];solved=false;
    by(host,'[data-answer]').hidden=true;button(host,'[data-next-target]').hidden=true;
    status('Use the turns, then check your setup.');
    draw();
    trackEvent('guided_exercise_start',{exercise:'setup-builder',example:targets[index],assisted:false});
  }
  host.querySelectorAll<HTMLButtonElement>('[data-turn]').forEach(b=>b.onclick=()=>{if(solved)return;moves.push(b.dataset.turn!);status('Keep going, then check your setup.');draw();});
  button(host,'[data-undo-turn]').onclick=()=>{if(solved)return;moves.pop();draw();};
  button(host,'[data-clear]').onclick=()=>{if(!solved){moves=[];draw();status('Use the turns, then check your setup.');}};
  button(host,'[data-check]').onclick=()=>{
    if(solved)return;
    const letter=targets[index], result=checkSetup({type,letter,moves});
    const {setup}=courseSetup(letter);
    const answer=by(host,'[data-answer]');
    switch(result.reason){
      case 'ok': {
        solved=true;
        const same=moves.join(' ')===setup;
        status(`Correct. <code>${letter}</code> is at the swap spot after ${result.quarterTurns} quarter ${result.quarterTurns===1?'turn':'turns'}.`);
        answer.hidden=false;
        answer.innerHTML=same?`That is the course setup, ${code(setup)}. Undo it with ${code(inverseMoves(setup))}.`:`The course setup is ${code(setup)}, undone with ${code(inverseMoves(setup))}. Yours works too.`;
        button(host,'[data-next-target]').hidden=index===targets.length-1;
        if(index===targets.length-1)status(`Correct. You have built a setup for every target here.`);
        trackEvent('guided_exercise_complete',{exercise:'setup-builder',example:letter,assisted:false});
        break;
      }
      case 'not-at-spot': {
        const wrong=wrongStickers(letter).includes(result.landedAt);
        status(wrong?`<code>${result.landedAt}</code> is at the swap spot, but it is the other sticker of the same ${piece(type)}. Bring <code>${letter}</code> itself there.`:`<code>${letter}</code> is at <code>${result.landedAt}</code>, not at the swap spot yet.`);
        break;
      }
      case 'empty': status('Add at least one turn first.'); break;
      case 'unsafe': status(`${turnName(result.unsafeMove)} is not a setup turn for ${piece(type)}s.`); break;
      case 'invalid': status('That turn is not recognised.'); break;
      default: { const exhaustive:never=result.reason; return exhaustive; }
    }
  };
  button(host,'[data-next-target]').onclick=()=>start(index+1);
  start(0);
}

/** Setup, swap and undo for each letter of a path, shown on the 3D cube. */
export function mountExecutionViewer(host:HTMLElement) {
  const type=typeOf(host.dataset.execution);
  const list=(host.dataset.examples??'').split(' ').filter(id=>id in EXAMPLES) as ExampleId[];
  const targets=SETUP_RULES[type].targets;
  host.innerHTML=`<label>Practice <select>${'<option value="single">One letter from solved</option>'+list.map(id=>`<option value="${id}">${EXAMPLES[id].title}</option>`).join('')}</select></label><label data-target>Target <select aria-label="Target letter">${targets.map(l=>`<option>${l}</option>`).join('')}</select></label><div data-viewer></div>`;
  const letter=by<HTMLSelectElement>(host,'[data-target] select');
  letter.value=type==='edge'?'d':'P';
  const draw=()=>{
    const id=by<HTMLSelectElement>(host,'select').value;
    by(host,'[data-target]').hidden=id!=='single';
    const example=id==='single'?null:EXAMPLES[id as ExampleId];
    let state=example?startState(example):SOLVED_FACELETS;
    // Corners are solved after the edges, so a corner example starts with its edges already home.
    if(example&&type==='corner'){
      const stages=executionStages(state,example.edges);
      state=stages.at(-1)!.state;
    }
    mountViewer(by(host,'[data-viewer]'),state,example?(type==='edge'?example.edges:example.corners):letter.value.repeat(2),type);
  };
  by<HTMLSelectElement>(host,'select').onchange=draw;letter.onchange=draw;draw();
}

function mountViewer(host:HTMLElement,start:string,targets:string,type:SetupType) {
  host.innerHTML='<div data-cube></div><p role="status" aria-live="polite"></p><p data-moves></p><div class="guided-actions"><button type="button" data-prev>Previous</button><button type="button" data-next>Next</button><button type="button" data-reset>Reset</button><button type="button" data-play>Play steps</button></div>';
  const stages=executionStages(start,targets);
  const cube=mountCube(by(host,'[data-cube]'),start,'letters',type,{letters:true});
  let step=0, timer:number|undefined;
  const stop=()=>{if(timer!==undefined)window.clearInterval(timer);timer=undefined;button(host,'[data-play]').textContent='Play steps';};
  const draw=()=>{
    const stage=stages[step];
    const roles:Record<string,StickerRole>={...protectedRoles(type)};
    stage.highlight.forEach(l=>{roles[l]='target';});
    cube.update(stage.state,roles);
    if(stage.highlight[0])cube.show(stage.highlight[0]);
    by(host,'[role=status]').textContent=`${stage.label} (${step+1} of ${stages.length})`;
    by(host,'[data-moves]').textContent=stage.moves.join(' ')||'Starting position';
    button(host,'[data-prev]').disabled=step===0;
    button(host,'[data-next]').disabled=step===stages.length-1;
    if(step===stages.length-1)stop();
  };
  button(host,'[data-prev]').onclick=()=>{stop();step--;draw();};
  button(host,'[data-next]').onclick=()=>{stop();step++;draw();};
  button(host,'[data-reset]').onclick=()=>{stop();step=0;draw();};
  button(host,'[data-play]').onclick=()=>{if(timer!==undefined){stop();return;}if(step===stages.length-1)step=0;draw();button(host,'[data-play]').textContent='Pause';timer=window.setInterval(()=>{if(!host.isConnected){window.clearInterval(timer);return;}step=Math.min(step+1,stages.length-1);draw();},1300);};
  draw();
}

/** Solve a short path one letter at a time, with the path kept in view. */
export function mountPathSolve(host:HTMLElement) {
  const type=typeOf(host.dataset.pathSolve);
  const scramble=host.dataset.scramble??'';
  const letters=host.dataset.letters??'';
  let start=scramble?applyMovesToFacelets(SOLVED_FACELETS,words(scramble)):SOLVED_FACELETS;
  // Corner practice can start from the cube left after the edge letters.
  if(host.dataset.edges)start=[...(host.dataset.edges)].reduce(applyLetter,start);
  host.innerHTML=`<p data-path></p><div class="setup-widget"><div data-cube></div><div class="setup-panel"><p role="status" aria-live="polite"></p><p data-moves></p><div class="guided-actions"><button type="button" data-prev>Previous step</button><button type="button" data-next>Next step</button><button type="button" data-reset>Start again</button></div></div></div>`;
  by(host,'[data-path]').innerHTML=`Path: ${spaced(letters).split(' ').map(l=>`<code>${l}</code>`).join(' ')}`;
  const stages=executionStages(start,letters);
  const cube=mountCube(by(host,'[data-cube]'),start,'letters',type,{letters:true});
  let step=0;
  const draw=()=>{
    const stage=stages[step];
    cube.update(stage.state,{...protectedRoles(type)});
    by(host,'[role=status]').textContent=`${stage.label} (${step+1} of ${stages.length})`;
    by(host,'[data-moves]').textContent=stage.moves.join(' ')||'Scrambled cube';
    button(host,'[data-prev]').disabled=step===0;
    button(host,'[data-next]').disabled=step===stages.length-1;
  };
  button(host,'[data-prev]').onclick=()=>{step--;draw();};
  button(host,'[data-next]').onclick=()=>{step++;draw();};
  button(host,'[data-reset]').onclick=()=>{step=0;draw();};
  draw();
}

const applyLabel = (kind:string) => kind==='swap' ? 'Apply swap' : kind==='undo' ? 'Apply unsetup' : 'Apply setup';

/** Faces the starting view hides, by edge letter. The cube keeps its view, so the text says where to look. */
const hiddenFace = (letter:string) => 'uvwx'.includes(letter)?'bottom':'efgh'.includes(letter)?'left':'qrst'.includes(letter)?'back':'';
const sentence = (text:string) => text.charAt(0).toUpperCase()+text.slice(1);

/** Write the setup, swap and unsetup steps of an edge path from the cube engine. */
export function executionPanels(start:string, letters:string):string {
  const swap=code(EDGE_SWAP_ALGORITHM);
  let state=start, number=0;
  const panel=(kind:string,letter:string,moves:string,title:string,body:string,result:string)=>
    `<section data-exec-step="${++number}" data-kind="${kind}" data-letter="${letter}" data-moves="${moves}">${title}${body}<p data-result hidden>${result}</p></section>`;
  const panels=[...letters].map((letter,index)=>{
    const {setup,undo}=courseSetup(letter);
    const moves=words(setup), route=setupRoute(letter,moves);
    const held=stickerColors(state,'b','edge').join('-'), replaced=stickerColors(state,letter,'edge').join('-');
    const next=letters[index+1], cornersTraded=index%2===0;
    const heading=`<h2>Letter ${index+1} of ${letters.length}: <code>${letter}</code></h2>`;
    const home=`<p><code>b</code> holds ${held}. Its home is <code>${letter}</code>, where ${replaced} is now.${hiddenFace(letter)?` <code>${letter}</code> is on the ${hiddenFace(letter)} face. Drag the cube if you want to see it.`:''}`;
    const travel=moves.map((move,i)=>`${turnName(move)} takes ${i?'it':replaced} to <code>${route[i+1]}</code>`).join(', then ');
    const after=next
      ? `The buffer now holds ${replaced}, which belongs at <code>${next}</code>, the next letter. ${cornersTraded?'Corners <code>B</code> and <code>C</code> are still swapped. The next swap puts them back.':'Corners <code>B</code> and <code>C</code> are in place.'}`
      : `${sentence(replaced)} is home in the buffer.`;
    state=applyLetter(state,letter);
    const solved=state===SOLVED_FACELETS?' The whole cube is solved.':'';
    const finish=`${sentence(held)} is home at <code>${letter}</code>. ${after}${solved}`;
    const swapResult=`${sentence(held)} is at <code>d</code>, ${replaced} is in the buffer, and corners <code>B</code> and <code>C</code> ${cornersTraded?'have traded places':'are back'}.`;
    return [
      moves.length?panel('setup',letter,setup,heading+`<h3>Setup: ${code(setup)}</h3>`,`${home} ${travel}.</p>`,`${sentence(replaced)} is at <code>d</code>. The buffer still holds ${held}, and the outlined pieces stayed put.`):'',
      panel('swap',letter,EDGE_SWAP_ALGORITHM,(moves.length?'':heading)+`<h3>Swap: ${swap}</h3>`,`${moves.length?'':home+' No setup is needed.</p>'}<p>The swap moves are always the same. They exchange ${held} and ${replaced}, and corners <code>B</code> and <code>C</code> ${cornersTraded?'trade places':'return'}.</p>`,moves.length?swapResult:finish),
      moves.length?panel('undo',letter,undo,`<h3>Unsetup: ${code(undo)}</h3>`,`<p>Reverse the setup. It carries ${held} home and restores everything else the setup moved.</p>`,finish):''
    ].join('');
  });
  return `<p class="execution-path">Path: ${[...letters].map(letter=>`<code data-path-letter="${letter}">${letter}</code>`).join(' ')}</p>${panels.join('')}`;
}

/** Walk one path on a single cube: setup, swap and undo for each letter. Writes the steps when the page has none. */
export function mountGuidedExecution(host:HTMLElement) {
  const type=typeOf(host.dataset.guidedExecution);
  const scramble=words(host.dataset.scramble??'');
  const letters=host.dataset.letters??'';
  const start=scramble.length?applyMovesToFacelets(SOLVED_FACELETS,scramble):SOLVED_FACELETS;
  const stages=executionStages(start,letters);
  if(!host.querySelector('[data-exec-step]'))host.innerHTML=`<div class="execution-cube" data-cube></div><div class="execution-copy">${executionPanels(start,letters)}</div>`;
  const panels=Array.from(host.querySelectorAll('[data-exec-step]')) as HTMLElement[];
  const cubeHost=by(host,'[data-cube]');
  cubeHost.replaceChildren();
  const cube=mountCube(cubeHost,start,'letters',type,{letters:true,hideControls:true});
  const controls=document.createElement('div');
  controls.className='execution-controls';
  controls.innerHTML='<p class="execution-moves" data-move-row aria-label="Moves for this step"></p><div class="guided-actions"><button type="button" data-apply>Apply setup</button><button type="button" data-reset>Reset</button><button type="button" data-continue>Continue</button></div><div class="guided-actions"><button type="button" data-restart></button></div><p role="status" aria-live="polite"></p>';
  button(controls,'[data-restart]').innerHTML=`Back to before ${code(letters[0])}`;
  cubeHost.append(controls);

  let step=0, applied=0, run=0, busy=false;
  const panel=()=>panels[step];
  const moves=()=>words(panel().dataset.moves??'');
  const letter=()=>panel().dataset.letter??'';
  const stepStart=()=>stages[step]?.state??start;
  const stateNow=()=>applyMovesToFacelets(stepStart(),moves().slice(0,applied));
  const letterStartMoves=()=>{
    const current=letter();
    const earlier=panels.slice(0,step).filter(item=>item.dataset.letter===current).flatMap(item=>words(item.dataset.moves??''));
    return earlier.concat(moves().slice(0,applied));
  };
  const rolesNow=():Record<string,StickerRole>=>{
    const roles=protectedRoles(type);
    const target=letter();
    if(target)roles[stickerAfter(target,letterStartMoves())]='target';
    return roles;
  };
  const swapDone=()=>!busy&&panel().dataset.kind==='swap'&&applied===moves().length&&step<panels.length-1;
  const paint=(announce=false)=>{
    const current=panel();
    panels.forEach(item=>item.hidden=item!==current);
    (Array.from(host.querySelectorAll('[data-path-letter]')) as HTMLElement[]).forEach(item=>{
      if(item.dataset.pathLetter===letter())item.setAttribute('aria-current','step');
      else item.removeAttribute('aria-current');
    });
    const row=moves();
    by(host,'[data-move-row]').innerHTML=row.map((move,index)=>`<code${index===applied?' class="is-current"':index<applied?' class="is-done"':''}>${move}</code>`).join(' ')||'No turns';
    button(host,'[data-apply]').textContent=applyLabel(swapDone()?'undo':current.dataset.kind??'setup');
    const done=applied===row.length;
    button(host,'[data-apply]').disabled=busy||(done&&!swapDone());
    button(host,'[data-continue]').classList.toggle('is-secondary',!done||swapDone());
    button(host,'[data-continue]').hidden=step===panels.length-1&&!host.dataset.continueTo;
    button(host,'[data-continue]').textContent=step===panels.length-1?(host.dataset.continueLabel??'Finish'):'Continue';
    const result=current.querySelector<HTMLElement>('[data-result]');
    if(result)result.hidden=!done;
    cube.update(stateNow(),rolesNow());
    if(announce&&done)by(host,'[role=status]').textContent=result?.textContent?.trim()||`${current.dataset.kind} finished.`;
    else if(!done)by(host,'[role=status]').textContent='';
  };
  const show=(next:number,focusHeading=false)=>{
    if(next<0||next>=panels.length)return;
    run++;busy=false;step=next;applied=0;paint();
    if(focusHeading){
      const heading=panel().querySelector('h2, h3');
      if(heading instanceof HTMLElement){heading.tabIndex=-1;heading.focus({preventScroll:true});}
    }
  };
  const playStep=async()=>{
    const sequence=moves().slice(applied);
    if(busy||!sequence.length)return;
    const mine=++run;
    busy=true;paint();
    for(const move of sequence){
      await cube.turn(move);
      if(mine!==run)return;
      applied++;
      paint();
    }
    if(mine!==run)return;
    busy=false;paint(true);
  };
  button(host,'[data-apply]').onclick=()=>{
    // A finished swap turns this button into the unsetup, so one click moves on and plays it.
    if(swapDone())show(step+1);
    void playStep();
  };
  button(host,'[data-reset]').onclick=()=>{
    show(panels.findIndex(item=>item.dataset.letter===letter()));
    cube.home();
  };
  button(host,'[data-restart]').onclick=()=>{show(0);cube.home();};
  button(host,'[data-continue]').onclick=()=>{
    if(step===panels.length-1){
      const next=document.getElementById(host.dataset.continueTo??'');
      if(next instanceof HTMLDetailsElement)next.open=true;
      next?.scrollIntoView({block:'start'});
      return;
    }
    show(step+1,true);
  };
  const openHash=()=>{
    const linked=document.getElementById(location.hash.slice(1));
    const index=linked?panels.findIndex(item=>item.contains(linked)):-1;
    if(index>=0){show(index,true);host.scrollIntoView({block:'start'});}
  };
  window.addEventListener('hashchange',openHash);
  show(0);
  openHash();
}
