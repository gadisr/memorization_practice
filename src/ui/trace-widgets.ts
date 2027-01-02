import { COLORS, FACE_COLORS, POSITION_LETTERS } from '../models/cube-models.js';
import { EXAMPLES, startState, destination, guidedSteps, pieceGroup, stickerColors, gradeMemo, recallDifference, type Example, type ExampleId, type TraceStep } from '../services/course-examples.js';
import { trackEvent } from '../services/analytics.js';
import { type PieceType } from '../services/tracing-grader.js';

const faces = ['U','R','F','D','L','B'] as const;
type Face = typeof faces[number];
export type CubeCamera = {yaw:number; pitch:number};
type Point = [number,number,number];
export const HOME_CAMERA:CubeCamera = {yaw:Math.PI/5,pitch:Math.PI/6};
const coords: Record<Face,(c:number,r:number)=>Point> = {
  U:(c,r)=>[c,0,r], R:(c,r)=>[3,r,3-c], F:(c,r)=>[c,r,3],
  D:(c,r)=>[c,3,3-r], L:(c,r)=>[0,r,c], B:(c,r)=>[3-c,r,0]
};
const normals:Record<Face,Point>={U:[0,-1,0],R:[1,0,0],F:[0,0,1],D:[0,1,0],L:[-1,0,0],B:[0,0,-1]};
const rotate=([x,y,z]:Point,{yaw,pitch}:CubeCamera):Point=>{
  const h=Math.cos(yaw)*x-Math.sin(yaw)*z;
  const depth=Math.sin(yaw)*x+Math.cos(yaw)*z;
  return [h,Math.cos(pitch)*y+Math.sin(pitch)*depth,Math.cos(pitch)*depth-Math.sin(pitch)*y];
};
const project=(p:Point,camera:CubeCamera)=>{
  const [x,y]=rotate(p.map(v=>v-1.5) as Point,camera);
  return [130+45*x,130+45*y];
};
const faceVisible=(f:Face,camera:CubeCamera)=>rotate(normals[f],camera)[2]>0.005;
const letterFace=(l:string)=>faces.find(f=>POSITION_LETTERS[f].flat().some(x=>x===l));
const faceNames:Record<Face,string>={U:'top',R:'right',F:'front',D:'bottom',L:'left',B:'back'};
const focusFace=(f:Face,camera:CubeCamera):CubeCamera=>{
  if(faceVisible(f,camera)&&rotate(normals[f],camera)[2]>.24)return camera;
  switch(f){
    case 'U':return {...camera,pitch:Math.PI/3};
    case 'D':return {...camera,pitch:-Math.PI/3};
    case 'F':return {...HOME_CAMERA};
    case 'R':return {yaw:Math.PI/3,pitch:HOME_CAMERA.pitch};
    case 'B':return {yaw:Math.PI- HOME_CAMERA.yaw,pitch:HOME_CAMERA.pitch};
    case 'L':return {yaw:-Math.PI/3,pitch:HOME_CAMERA.pitch};
  }
};
export const spaced=(s:string)=>[...s].join(' ');
export const by=<T extends HTMLElement=HTMLElement>(h:HTMLElement,s:string)=>h.querySelector<T>(s)!;
export const button=(h:HTMLElement,s:string)=>by<HTMLButtonElement>(h,s);
export const allExamples=(s:string|undefined)=>(s??'').split(' ').filter(x=>x in EXAMPLES).map(x=>EXAMPLES[x as ExampleId]);
const isPieceLetter=(l:string,type:PieceType)=>l!=='*'&&(type==='edge'?l===l.toLowerCase():l===l.toUpperCase());
const bufferLetter=(type:PieceType)=>type==='edge'?'b':'A';
const pieceWord=(type:PieceType)=>type==='edge'?'edge':'corner';
const piecePlural=(type:PieceType)=>type==='edge'?'edges':'corners';

/** Orthographic 3D projection of one immutable facelet state. Camera rotation never twists layers. */
export function renderTracePerspective(state:string, camera:CubeCamera=HOME_CAMERA, current='', target='', letters=false, type:PieceType='edge'):string {
  const visible=faces.filter(f=>faceVisible(f,camera));
  const group=current?pieceGroup(current,type):[];
  const descriptions:string[]=[];
  const polygons=visible.map(f=>{
    const face=f as Face;
    const offset=faces.indexOf(face)*9;
    const labels=POSITION_LETTERS[face].flat();
    return labels.map((l,i)=>{
      const c=i%3,r=Math.floor(i/3);
      const at=(dx:number,dy:number)=>project(coords[face](c+dx,r+dy),camera);
      const points=[[0,0],[1,0],[1,1],[0,1]].map(([dx,dy])=>at(dx,dy).join(',')).join(' ');
      const [x,y]=at(.5,.5);
      const color=FACE_COLORS[state[offset+i] as Face];
      const piece=isPieceLetter(l,type);
      const stickerLetter=piece&&letters?destination(state,l,type):'';
      if(piece)descriptions.push('position '+l+' '+color+(stickerLetter?' sticker '+stickerLetter:''));
      const marked=group.includes(l), isTarget=l===target, isCurrent=l===current;
      return `<g data-sticker="${face}${i}" data-color="${color}" ${piece?'data-letter="'+l+'"':''}><polygon points="${points}" fill="${COLORS[color]}" stroke="#18202b" stroke-width="3" stroke-linejoin="round"/>${marked?'<polygon points="'+points+'" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="5 3"/>':''}${isTarget?'<circle cx="'+x+'" cy="'+y+'" r="11" fill="none" stroke="#111" stroke-width="5"/><circle cx="'+x+'" cy="'+y+'" r="11" fill="none" stroke="#67e8f9" stroke-width="3"/>':''}${isCurrent&&!letters?'<circle cx="'+x+'" cy="'+y+'" r="9" fill="#111" stroke="#fff" stroke-width="2"/>':''}${piece&&letters?'<text x="'+x+'" y="'+(y+4)+'" text-anchor="middle" font-size="12" font-weight="700" fill="'+(isTarget?'#111':color==='white'||color==='yellow'?'#111':'#fff')+'" '+(isTarget&&!isCurrent?'paint-order="stroke" stroke="#fff" stroke-width="2"':'')+'>'+stickerLetter+'</text>':''}</g>`;
    }).join('');
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${visible.map(f=>faceNames[f]).join(', ')}: ${descriptions.join(', ')}" viewBox="0 0 260 260">${polygons}</svg>`;
}

export function renderEdgePerspective(state:string, camera:CubeCamera=HOME_CAMERA, current='', target='', letters=false):string {
  return renderTracePerspective(state,camera,current,target,letters,'edge');
}

export function mountCube(host:HTMLElement,state:string, label='hints', type:PieceType='edge') {
  host.innerHTML='<div class="trace-viewport" data-views tabindex="0" role="group" aria-label="Interactive cube. Drag or use arrow keys to rotate."></div><p class="trace-instruction">Drag the cube to look around. You can also use the arrow keys.</p><div class="guided-actions trace-controls"><button type="button" data-home>Reset view</button><button type="button" data-letters aria-pressed="false">Show letters</button><button type="button" data-focus-current hidden>Show current sticker</button><button type="button" data-focus-target hidden>Show home</button></div>';
  let camera={...HOME_CAMERA}, letters=false, current='',target='';
  const viewport=by(host,'[data-views]');
  const draw=()=>{viewport.innerHTML=renderTracePerspective(state,camera,current,target,letters,type);};
  function render(){
    draw();
    button(host,'[data-letters]').textContent=(letters?'Hide ':'Show ')+label;
    button(host,'[data-letters]').setAttribute('aria-pressed',String(letters));
    button(host,'[data-focus-current]').hidden=!current||!target;
    button(host,'[data-focus-target]').hidden=!target||target===current;
  }
  const turn=(dx:number,dy:number)=>{
    camera={yaw:(camera.yaw+dx)%(2*Math.PI),pitch:Math.max(-Math.PI/2+.015,Math.min(Math.PI/2-.015,camera.pitch+dy))};
    draw();
  };
  let dragging:number|null=null, x=0,y=0;
  viewport.addEventListener('pointerdown',e=>{
    if(dragging!==null||e.button!==0)return;
    dragging=e.pointerId;x=e.clientX;y=e.clientY;
    viewport.setPointerCapture(e.pointerId);viewport.classList.add('is-dragging');
  });
  viewport.addEventListener('pointermove',e=>{
    if(dragging!==e.pointerId)return;
    const dx=e.clientX-x,dy=e.clientY-y;x=e.clientX;y=e.clientY;
    turn(-dx*.012,dy*.012);
  });
  const stop=(e:PointerEvent)=>{if(dragging===e.pointerId){dragging=null;viewport.classList.remove('is-dragging');}};
  viewport.addEventListener('pointerup',stop);
  viewport.addEventListener('pointercancel',stop);
  viewport.addEventListener('lostpointercapture',stop);
  viewport.addEventListener('keydown',e=>{
    const d=.22;
    const moves:Record<string,[number,number]>={ArrowLeft:[d,0],ArrowRight:[-d,0],ArrowUp:[0,-d],ArrowDown:[0,d]};
    if(moves[e.key]){e.preventDefault();turn(...moves[e.key]);}
    else if(e.key==='Home'){e.preventDefault();camera={...HOME_CAMERA};draw();}
  });
  button(host,'[data-home]').onclick=()=>{camera={...HOME_CAMERA};draw();};
  button(host,'[data-letters]').onclick=()=>{letters=!letters;render();};
  const focus=(l:string)=>{const f=letterFace(l);if(f){camera=focusFace(f,camera);draw();}};
  button(host,'[data-focus-current]').onclick=()=>focus(current);
  button(host,'[data-focus-target]').onclick=()=>focus(target);
  render();
  return {mark(source:string,dest='',auto=false){current=source;target=dest;if(auto)focus(dest||source);render();}};
}

function cycleStart(steps:TraceStep[], at:number, type:PieceType):string {
  for(let i=at;i>=0;i--) if(steps[i].kind==='break') return steps[i].at;
  return bufferLetter(type);
}

function otherBufferStickers(type:PieceType):string[] {
  return pieceGroup(bufferLetter(type),type).filter(l=>l!==bufferLetter(type));
}

function replayMessage(state:string, steps:TraceStep[], at:number, reveal:boolean, type:PieceType):string {
  const s=steps[at];
  const colors=stickerColors(state,s.at,type);
  const dest=s.kind==='break'?s.at:destination(state,s.at,type);
  const next=steps[at+1];
  const buffer=bufferLetter(type);
  const others=otherBufferStickers(type);
  const more=next?' Other '+piecePlural(type)+' remain, so start another cycle.':' All '+piecePlural(type)+' are accounted for.';
  const join=colors.length===2?colors.join(' and '):colors.slice(0,-1).join(', ')+' and '+colors.at(-1);
  switch(s.kind){
    case 'break':
      return reveal?'Write '+s.at+' to start this cycle. Now follow the sticker currently at '+s.at+'.':'The remaining '+piecePlural(type)+' form another cycle. Start at '+s.at+', an unsolved '+pieceWord(type)+'.';
    case 'close':
    case 'follow':
      if(!reveal)return 'Look at position '+s.at+'. Where does the marked '+colors[0]+' sticker belong?';
      if(s.kind==='close'){
        if(s.at===buffer&&dest===buffer)return 'The buffer is already home. Do not record a buffer letter.'+more;
        if(s.at===buffer&&others.includes(dest)){
          if(type==='edge')return 'The buffer is flipped. Do not record a buffer letter, because solving the other cycle flips it back.'+more;
          return 'The buffer is twisted. Do not record a buffer letter, because solving the other cycle twists it back.'+more;
        }
        if(others.includes(dest))return 'The '+join+' '+pieceWord(type)+' brings you back to the other buffer sticker, '+dest+'. Do not record a buffer letter.'+more;
        return 'The '+join+' '+pieceWord(type)+' belongs at '+dest+', the buffer. Do not record a buffer letter.'+more;
      }
      {
        const opening=cycleStart(steps,at,type);
        const closes=next?.kind!=='follow'&&next?.kind!=='close'&&pieceGroup(dest,type).includes(opening);
        const twisted=pieceGroup(s.at,type).includes(dest)&&dest!==s.at;
        if(closes)return 'The '+join+' '+pieceWord(type)+' belongs at '+dest+' on the '+colors[0]+' face. Write '+dest+'. '+(dest===opening?'This closes the cycle.':'This cycle returns to the other sticker of the starting piece.');
        if(twisted){
          if(type==='edge')return 'The '+join+' edge is flipped in place. Write '+dest+'. Which sticker is sitting at position '+dest+' now?';
          return 'The '+join+' corner is twisted in place. Write '+dest+'. Which sticker is sitting at position '+dest+' now?';
        }
        return 'The '+join+' '+pieceWord(type)+' belongs at '+dest+' on the '+colors[0]+' face. Write '+dest+'. Which sticker is sitting at position '+dest+' now?';
      }
    default:{
      const exhaustive:never=s.kind;
      return exhaustive;
    }
  }
}

export function traceCycles(example:Example, type:PieceType):string[][] {
  const state=startState(example);
  const cycles:string[][]=[];
  let path:string[]=[];
  for(const step of guidedSteps(example,type)){
    if(step.kind==='break'||!path.length){
      path=[step.at];
      cycles.push(path);
      if(step.kind==='break')continue;
    }
    path.push(destination(state,step.at,type));
  }
  return cycles.filter(cycle=>!(cycle.length===2&&cycle[0]===cycle[1]));
}

function answerNote(cycles:string[][], type:PieceType):string {
  const buffer=bufferLetter(type);
  const away=cycles.some(cycle=>!pieceGroup(cycle[0],type).includes(buffer));
  const other=type==='edge'?'the other buffer sticker':'another buffer sticker';
  return 'Record the destinations. Leave out buffer letters, including '+other+' when the first cycle ends there.'+(away?' For a cycle that starts away from the buffer, record its opening and closing letters.':'');
}

export function mountReplay(host:HTMLElement,e:Example,type:PieceType) {
  const state=startState(e),steps=guidedSteps(e,type);
  host.innerHTML='<div data-cube-view></div><div class="trace-explanation"><div data-pair></div><p data-question aria-live="polite"></p><p data-memo></p></div><div class="guided-actions"><button data-prev>Back</button><button data-next>Find its home</button><button data-reset>Restart walkthrough</button></div>';
  const cube=mountCube(by(host,'[data-cube-view]'),state,'hints',type);
  let at=0,reveal=false;
  function render(){
    const s=steps[at], done=!s;
    const memo=steps.slice(0,at+(reveal?1:0)).map(step=>step.append).join('');
    by(host,'[data-memo]').textContent='Memo: '+(spaced(memo)||'—');
    button(host,'[data-prev]').disabled=at===0&&!reveal;
    button(host,'[data-next]').disabled=done;
    if(done){cube.mark(bufferLetter(type),'',true);by(host,'[data-pair]').replaceChildren();by(host,'[data-question]').textContent='Trace complete. All '+pieceWord(type)+' pieces have been accounted for.';button(host,'[data-next]').textContent='Complete';return;}
    const colors=stickerColors(state,s.at,type) as (keyof typeof COLORS)[];
    const dest=s.kind==='break'?s.at:destination(state,s.at,type);
    by(host,'[data-pair]').innerHTML='<div class="trace-pair">'+colors.map((c,i)=>'<span><span class="trace-color" style="background:'+COLORS[c]+';color:'+(c==='white'||c==='yellow'?'#111':'#fff')+'">'+(i===0?'●':'')+'</span>'+c+'</span>').join('')+'</div>';
    cube.mark(s.at,reveal?dest:'',true);
    const next=steps[at+1];
    by(host,'[data-question]').textContent=replayMessage(state,steps,at,reveal,type);
    button(host,'[data-next]').textContent=reveal?(next?'Continue':'Finish'):(s.kind==='break'?'Start cycle':'Find its home');
  }
  button(host,'[data-next]').onclick=()=>{if(reveal){at++;reveal=false;}else reveal=true;render();};
  button(host,'[data-prev]').onclick=()=>{if(reveal)reveal=false;else if(at>0){at--;reveal=true;}render();};
  button(host,'[data-reset]').onclick=()=>{at=0;reveal=false;render();};
  render();
}

export function mountLessonSteps(host:HTMLElement, attr:string, count:number, nextLabel:(step:number)=>string, onShow?:(step:number)=>void){
  let step=1;
  const showStep=(next:number,scroll=false)=>{
    if(next<1||next>count)return;
    step=next;
    onShow?.(step);
    host.querySelectorAll<HTMLElement>(`[data-${attr}-step]`).forEach(panel=>panel.hidden=Number(panel.getAttribute(`data-${attr}-step`))!==step);
    host.querySelectorAll<HTMLButtonElement>(`[data-${attr}-nav]`).forEach(b=>{
      if(Number(b.getAttribute(`data-${attr}-nav`))===step)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');
    });
    button(host,`[data-${attr}-prev]`).hidden=step===1;
    const advance=button(host,`[data-${attr}-next]`);
    advance.hidden=step===count;
    if(step<count)advance.textContent=nextLabel(step);
    if(scroll){
      const heading=by(host,`[data-${attr}-step="${step}"] h2`);
      heading.tabIndex=-1;
      heading.focus({preventScroll:true});
      host.scrollIntoView({block:'start'});
    }
  };
  host.querySelectorAll<HTMLButtonElement>(`[data-${attr}-nav]`).forEach(b=>b.onclick=()=>showStep(Number(b.getAttribute(`data-${attr}-nav`)),true));
  button(host,`[data-${attr}-prev]`).onclick=()=>showStep(step-1,true);
  button(host,`[data-${attr}-next]`).onclick=()=>showStep(step+1,true);
  showStep(1);
}

export function mountWalkthrough(host:HTMLElement, exampleIds:string|undefined, type:PieceType, hideScramble=false){
  const examples=allExamples(exampleIds);
  host.innerHTML=(examples.length>1?'<label>Example <select>'+examples.map(e=>'<option value="'+e.id+'">'+e.title+'</option>').join('')+'</select></label>':'')+(hideScramble?'':'<p data-scramble></p>')+'<div data-replay></div>';
  const draw=(e:Example)=>{if(!hideScramble)by(host,'[data-scramble]').textContent='Scramble: '+e.moves.join(' ');mountReplay(by(host,'[data-replay]'),e,type);};
  const select=host.querySelector<HTMLSelectElement>('select');if(select)select.onchange=()=>draw(examples.find(e=>e.id===select.value)!);
  draw(examples[0]);
}

export type PracticeCopy = {titles:Record<string,string>; descriptions:Record<string,string>; hideScramble?:string[]};

export function mountPractice(host:HTMLElement, exampleIds:string|undefined, type:PieceType, copy:PracticeCopy){
  const examples=allExamples(exampleIds);
  let index=0;
  const memos=examples.map(()=>'');
  const exercise=type==='edge'?'independent-edge':'independent-corner';
  host.innerHTML='<div class="trace-example-nav" role="group" aria-label="Choose an example">'+examples.map((_,i)=>'<button type="button" data-example-index="'+i+'">Example '+(i+1)+'</button>').join('')+'</div><h3 data-exercise aria-live="polite"></h3><p data-description></p><p data-scramble></p><div data-cube-view></div><label>Your memo (optional)<input autocomplete="off" spellcheck="false"></label><div data-solution></div><div class="guided-actions trace-example-actions"><button type="button" data-prev-example>Previous example</button><button type="button" data-retry>Try again</button><button type="button" data-next>Next example</button></div>';
  const input=by<HTMLInputElement>(host,'input'),solution=by(host,'[data-solution]');
  function reset(){
    const e=examples[index],state=startState(e);
    const expected=type==='edge'?e.edges:e.corners;
    let revealed=false;
    by(host,'[data-exercise]').textContent='Example '+(index+1)+' of '+examples.length+' — '+(copy.titles[e.id]??e.title);
    by(host,'[data-description]').textContent=copy.descriptions[e.id]??'';
    by(host,'[data-description]').hidden=!copy.descriptions[e.id];
    const hideScramble=copy.hideScramble?.includes(e.id)??false;
    by(host,'[data-scramble]').hidden=hideScramble;
    by(host,'[data-scramble]').textContent=hideScramble?'':'Scramble: '+e.moves.join(' ');
    mountCube(by(host,'[data-cube-view]'),state,'hints',type).mark(bufferLetter(type));
    input.value=memos[index];
    host.querySelectorAll<HTMLButtonElement>('[data-example-index]').forEach((b,i)=>{
      if(i===index)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');
    });
    solution.innerHTML='<details class="trace-answer" data-answer><summary>Show the answer</summary><div data-answer-content></div><p role="status" aria-live="polite"></p></details>';
    const answer=by<HTMLDetailsElement>(solution,'[data-answer]');
    const status=by(answer,'[role=status]');
    const grade=()=>{
      if(input.value.trim()){try{const result=gradeMemo(state,input.value,type);status.textContent=result.isSolved?'Correct! Your memo solves every '+pieceWord(type)+'.':'Check letter '+(recallDifference(expected,result.memo)+1)+' against the trace above.';}catch(err){status.textContent=(err as Error).message;}}
      else status.textContent='Compare with your own trace.';
    };
    answer.ontoggle=()=>{
      if(!answer.isConnected||!answer.open)return;
      if(!revealed){
        revealed=true;
        const cycles=traceCycles(e,type);
        by(answer,'[data-answer-content]').innerHTML='<p><strong>Full trace</strong> '+cycles.map(c=>c.join(' → ')).join(' / ')+'</p><p><strong>Memo</strong> <code>'+spaced(expected)+'</code></p><p>'+answerNote(cycles,type)+'</p><details><summary>Walk through the trace</summary><div data-replay></div></details>';
        const replay=by<HTMLDetailsElement>(answer,'[data-answer-content] details');
        replay.ontoggle=()=>{if(replay.open&&!by(replay,'[data-replay]').hasChildNodes())mountReplay(by(replay,'[data-replay]'),e,type);};
        trackEvent('guided_exercise_complete',{exercise,example:e.id,assisted:true});
      }
      grade();
    };
    input.oninput=()=>{memos[index]=input.value;if(answer.open&&revealed)grade();};
    button(host,'[data-prev-example]').disabled=index===0;
    button(host,'[data-next]').disabled=index===examples.length-1;
    trackEvent('guided_exercise_start',{exercise,example:e.id,assisted:false});
  }
  const select=(next:number)=>{if(next!==index&&next>=0&&next<examples.length){index=next;reset();}};
  host.querySelectorAll<HTMLButtonElement>('[data-example-index]').forEach((b,i)=>b.onclick=()=>select(i));
  button(host,'[data-retry]').onclick=()=>{memos[index]='';reset();};
  button(host,'[data-prev-example]').onclick=()=>select(index-1);
  button(host,'[data-next]').onclick=()=>select(index+1);
  reset();
}
