import { EXAMPLES, type Example, type ExampleId, startState, guidedSteps, gradeMemo, pieceGroup, stickerColors, destination, executionStages, solvePlan, parityDecision, recallDifference } from '../services/course-examples.js';
import { renderCubeDiagram } from './cube-diagram.js';
import { applyLetter, CORNER_LETTERS, EDGE_LETTERS } from '../services/execution-tracker.js';
import { SOLVED_FACELETS, applyMovesToFacelets } from '../services/cube-facelets.js';
import { generate_scramble_sequence } from '../services/cube-scrambler.js';
import { type PieceType } from '../services/tracing-grader.js';
import { PARITY_ALGORITHM } from '../services/move-applier.js';
import { trackEvent } from '../services/analytics.js';
import { recordAttempt, readAttempts } from '../storage/attempt-journal-local.js';
import { recordAttemptMeasurement } from '../services/measurement.js';
import { readActiveAccountId } from '../storage/course-progress-local.js';

const by = <T extends HTMLElement>(host: HTMLElement, selector:string) => host.querySelector<T>(selector)!;
const choose = (host:HTMLElement) => by<HTMLSelectElement>(host,'select');
const status = (host:HTMLElement,message:string) => {by(host,'[role=status]').textContent=message;};
const spaced = (s:string) => [...s].join(' ');
const ids = (value:string|undefined):ExampleId[] => (value??'').split(' ').filter(id=>id in EXAMPLES) as ExampleId[];
function selectExamples(list:ExampleId[]) {return '<label>Example <select>'+list.map(id=>'<option value="'+id+'">'+EXAMPLES[id].title+'</option>').join('')+'</select></label>';}
const selected = (host:HTMLElement) => EXAMPLES[choose(host).value as ExampleId];
function event(name:'start'|'complete',kind:string,example:string,assisted=false) {
  trackEvent('guided_exercise_'+name,{exercise:kind,example,assisted});
}
function diagram(host:HTMLElement,state:string,highlight:string[]=[],letters:'off'|'edges'|'corners'|'all'='all') {
  by(host,'[data-diagram]').innerHTML=renderCubeDiagram({facelets:state,highlight,letters,fadeOthers:false});
}
function traceWidget(host:HTMLElement) {
  const type=host.dataset.type as PieceType;
  const list=ids(host.dataset.guidedTrace);
  host.innerHTML=selectExamples(list)+`
    <div data-diagram></div><p data-question></p><p data-memo></p><p data-visited></p>
    <form><label>Destination <select data-answer aria-label="Destination"></select></label> <button type="submit">Check destination</button></form>
    <div class="guided-actions"><button data-hint>Hint</button><button data-reveal>Reveal step</button><button data-back>Back</button><button data-reset>Reset</button></div>
    <p role="status" aria-live="polite"></p>`;
  let e:Example,steps:ReturnType<typeof guidedSteps>,at=0,assisted=false,completed=false;
  const answer=by<HTMLSelectElement>(host,'[data-answer]');
  answer.innerHTML='<option value="">Choose a destination</option>'+[...(type==='edge'?'abcdefghijklmnopqrstuvwx':'ABCDEFGHIJKLMNOPQRSTUVWX')].map(l=>'<option>'+l+'</option>').join('')+'<option value="buffer">Back to the buffer</option>';
  function render() {
    const step=steps[at],done=!step;
    const memo=steps.slice(0,at).map(s=>s.append).join('');
    const visited=new Set(steps.slice(0,at).flatMap(s=>[s.at,...(s.append?[s.append]:[])]).map(l=>pieceGroup(l,type).sort().join('/')));
    const groups=[...new Set([...(type==='edge'?'abcdefghijklmnopqrstuvwx':'ABCDEFGHIJKLMNOPQRSTUVWX')].map(l=>pieceGroup(l,type).sort().join('/')))];
    diagram(host,startState(e),step?[step.at]:[],type==='edge'?'edges':'corners');
    by(host,'[data-question]').textContent=done?'Path complete. Check for any remaining misplaced pieces.':step.kind==='break'?'Other pieces remain. For this example start a new cycle at '+step.at+'. Write that opening target.':'Look at '+step.at+': '+stickerColors(startState(e),step.at,type).join(' / ')+'. Where does the first sticker belong?';
    by(host,'[data-memo]').textContent='Memo: '+(spaced(memo)||'—');
    by(host,'[data-visited]').textContent='Visited '+visited.size+' / '+groups.length+' physical pieces: '+([...visited].join(', ')||'none')+'. Other pieces may already be solved.';
    by<HTMLFormElement>(host,'form').hidden=done; by<HTMLButtonElement>(host,'[data-hint]').disabled=done; by<HTMLButtonElement>(host,'[data-reveal]').disabled=done;
    by<HTMLButtonElement>(host,'[data-back]').disabled=at===0; answer.value='';
  }
  function reset(){e=selected(host);steps=guidedSteps(e,type);at=0;assisted=false;completed=false;status(host,'');render();event('start','trace',e.id);}
  function advance(reveal=false) {
    const step=steps[at]; if(!step)return;
    if(!reveal && answer.value!==step.answer && !(step.kind==='close'&&answer.value===destination(startState(e),step.at,type))){status(host,'Try again. Match the outlined sticker and its other color'+(type==='corner'?'s':'')+' to the centers.');return;}
    if(reveal)assisted=true;
    const message=step.kind==='close'?'The path reaches the buffer piece. Do not append a buffer letter. Scan for any remaining pieces.':step.kind==='break'?'Write the opening letter; trace until this physical piece is reached again.':'Write '+step.append+'. Follow that sticker next.';
    at++;render();status(host,message);
    if(at===steps.length&&!completed){completed=true;event('complete','trace',e.id,assisted);}
    else answer.focus();
  }
  by(host,'form').addEventListener('submit',ev=>{ev.preventDefault();advance();});
  by(host,'[data-reveal]').onclick=()=>advance(true);
  by(host,'[data-hint]').onclick=()=>{assisted=true;const s=steps[at];if(s)status(host,s.kind==='break'?'Choose the opening position named above.':'Start with '+stickerColors(startState(e),s.at,type)[0]+'. Find the face with that center.');};
  by(host,'[data-back]').onclick=()=>{if(at>0){at--;assisted=true;render();status(host,'Previous step restored.');}};
  choose(host).onchange=reset;by(host,'[data-reset]').onclick=reset;reset();
}
function independent(host:HTMLElement) {
  const type=host.dataset.type as PieceType;
  let state:string;
  host.innerHTML='<p data-scramble></p><div data-diagram></div><form><label>Your memo <input autocomplete="off" spellcheck="false" aria-label="Your memo"></label> <button>Check trace</button></form><button data-new>New scramble</button><p role="status"></p>';
  function reset(){const scramble=generate_scramble_sequence(12);state=applyMovesToFacelets(SOLVED_FACELETS,scramble.split(' '));by(host,'[data-scramble]').textContent='Scramble: '+scramble;diagram(host,state,[],type==='edge'?'edges':'corners');by<HTMLInputElement>(host,'input').value='';status(host,'');event('start','independent-'+type,'random');}
  by(host,'form').onsubmit=ev=>{ev.preventDefault();try{const result=gradeMemo(state,by<HTMLInputElement>(host,'input').value,type);status(host,result.isSolved?'Correct! Every '+type+' is home and oriented.':'Some pieces are still unsolved. Check orientation and any missed cycles.');if(result.isSolved)event('complete','independent-'+type,'random');}catch(err){status(host,(err as Error).message);}};
  by(host,'[data-new]').onclick=reset;reset();
}
function letterReveal(host:HTMLElement) {
  const type=host.dataset.letterReveal==='corners'?'corners':'edges';
  const groups=type==='edges'?['abcd','efgh','ijkl','mnop','qrst','uvwx']:['ABCD','EFGH','IJKL','MNOP','QRST','UVWX'];
  const names=['White / top','Orange / left','Green / front','Red / right','Blue / back','Yellow / bottom'];
  host.innerHTML='<div data-diagram></div><p role="status"></p><div class="guided-actions"><button data-prev>Previous face</button><button data-next>Next face</button><button data-all>Show all</button></div>';
  let face=0;function draw(){diagram(host,SOLVED_FACELETS,face===6?[]:[...groups[face]],type);const labels=by(host,'[data-diagram]').querySelectorAll('text');if(face!==6)labels.forEach(t=>{if(t.textContent?.length===1&&!groups[face].includes(t.textContent))t.setAttribute('visibility','hidden');});status(host,face===6?'All six faces':names[face]+' — '+spaced(groups[face]));by<HTMLButtonElement>(host,'[data-prev]').disabled=face===0;by<HTMLButtonElement>(host,'[data-next]').disabled=face===6;}
  by(host,'[data-prev]').onclick=()=>{face--;draw();};by(host,'[data-next]').onclick=()=>{face++;draw();};by(host,'[data-all]').onclick=()=>{face=6;draw();};draw();
}
function viewer(host:HTMLElement) {
  const type=host.dataset.execution==='corners'?'corner':'edge';
  const list=ids(host.dataset.examples);
  const targets=type==='edge'?EDGE_LETTERS:CORNER_LETTERS;
  host.innerHTML='<label>Practice <select><option value="single">One letter from solved</option>'+list.map(id=>'<option value="'+id+'">'+EXAMPLES[id].title+'</option>').join('')+'</select></label><label data-target>Target <select aria-label="Target letter">'+targets.map(l=>'<option>'+l+'</option>').join('')+'</select></label><div data-viewer></div>';
  const letter=by<HTMLSelectElement>(host,'[data-target] select');letter.value=type==='edge'?'d':'P';
  const draw=()=>{const id=choose(host).value;by(host,'[data-target]').hidden=id!=='single';const e=id==='single'?null:EXAMPLES[id as ExampleId];let state=e?startState(e):SOLVED_FACELETS;if(e&&type==='corner')state=[...e.edges].reduce(applyLetter,state);mountViewer(by(host,'[data-viewer]'),state,e?(type==='edge'?e.edges:e.corners):letter.value.repeat(2));};
  choose(host).onchange=draw;letter.onchange=draw;draw();
}
function mountViewer(host:HTMLElement,start:string,targets:string) {
  host.innerHTML='<div data-diagram></div><p role="status"></p><p data-moves></p><div class="guided-actions"><button data-prev>Previous</button><button data-next>Next</button><button data-reset>Reset</button><button data-play>Play steps</button></div>';
  const stages=executionStages(start,targets);const playButton=by(host,"[data-play]");let step=0,timer:number|undefined;
  const stop=()=>{if(timer!==undefined)window.clearInterval(timer);timer=undefined;by(host,'[data-play]').textContent='Play steps';};
  const draw=()=>{const s=stages[step];diagram(host,s.state,s.highlight);status(host,s.label+' ('+(step+1)+' of '+stages.length+')');by(host,'[data-moves]').textContent=s.moves.join(' ')||'Starting position';by<HTMLButtonElement>(host,'[data-prev]').disabled=step===0;by<HTMLButtonElement>(host,'[data-next]').disabled=step===stages.length-1;if(step===stages.length-1)stop();};
  by(host,'[data-prev]').onclick=()=>{stop();step--;draw();};by(host,'[data-next]').onclick=()=>{stop();step++;draw();};by(host,'[data-reset]').onclick=()=>{stop();step=0;draw();};by(host,'[data-play]').onclick=()=>{if(timer!==undefined){stop();return;}if(step===stages.length-1)step=0;draw();by(host,'[data-play]').textContent='Pause';timer=window.setInterval(()=>{if(!host.isConnected||host.querySelector('[data-play]')!==playButton){window.clearInterval(timer);return;}step=Math.min(step+1,stages.length-1);draw();},1300);};draw();
}
function parityWidget(host:HTMLElement) {
  const examples=[[2,4],[3,5],[6,8],[7,7],[5,4]];let i=0,solved=false;
  host.innerHTML='<div data-diagram></div><p data-count></p><div class="guided-actions"><button data-choice="even">No fix</button><button data-choice="odd">Run the fix</button><button data-choice="mismatch">Check both traces</button><button data-next>Next question</button></div><p role="status"></p>';
  function draw(){const [e,c]=examples[i];by(host,'[data-count]').textContent='Edge targets: '+e+' · Corner targets: '+c;diagram(host,Array.from({length:e},()=> 'd').reduce(applyLetter,SOLVED_FACELETS),['B','C'],'off');solved=false;by<HTMLButtonElement>(host,'[data-next]').disabled=true;status(host,'');}
  host.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach(b=>b.onclick=()=>{const [e,c]=examples[i],expected=parityDecision(e,c);if(b.dataset.choice!==expected){status(host,'Count both lists. If their parity differs, recheck the traces.');return;}status(host,expected==='mismatch'?'Correct. The totals must have the same parity.':expected==='odd'?'Correct. An odd number of edge swaps leaves the extra corner swap.':'Correct. The extra corner swaps cancel.');if(!solved){solved=true;by<HTMLButtonElement>(host,'[data-next]').disabled=false;if(i===examples.length-1)event('complete','parity','counts');}});
  by(host,'[data-next]').onclick=()=>{i=(i+1)%examples.length;draw();};draw();event('start','parity','counts');
}
function recallWidget(host:HTMLElement) {
  const lists=['vhxpcnc','KNCSDOD','cjvknx','BQMD'];let i=0,hidden=false,timer:number|undefined;
  host.innerHTML='<p data-list></p><label>Your image or story (optional)<textarea rows="2"></textarea></label><div class="guided-actions"><button data-hide>Hide letters</button><button data-timer>Hide after 15 seconds</button><button data-new>Another list</button></div><form><label>Recall <input autocomplete="off" spellcheck="false"></label> <button>Check recall</button></form><p role="status"></p>';
  const listElement=by(host,'[data-list]');
  const draw=()=>{by(host,'[data-list]').textContent=hidden?'Letters hidden':(lists[i].match(/.{1,2}/g)??[]).join(' · ');by(host,'[data-hide]').textContent=hidden?'Reveal letters':'Hide letters';};
  const setHidden=(value:boolean)=>{hidden=value;by<HTMLTextAreaElement>(host,'textarea').hidden=value;draw();};
  const clear=()=>{window.clearTimeout(timer);timer=undefined;};
  by(host,'[data-hide]').onclick=()=>{clear();setHidden(!hidden);status(host,'');};
  by(host,'[data-timer]').onclick=()=>{clear();setHidden(false);status(host,'Letters will hide after 15 seconds.');timer=window.setTimeout(()=>{if(host.querySelector('[data-list]')!==listElement)return;setHidden(true);status(host,'Recall the list now.');},15000);};
  by(host,'[data-new]').onclick=()=>{clear();i=(i+1)%lists.length;setHidden(false);by<HTMLInputElement>(host,'input').value='';by<HTMLTextAreaElement>(host,'textarea').value='';status(host,'');event('start','recall','short-list');};
  by(host,'form').onsubmit=ev=>{ev.preventDefault();if(!hidden){status(host,'Hide the letters before checking your recall.');return;}const diff=recallDifference(lists[i],by<HTMLInputElement>(host,'input').value);status(host,diff===-1?'Correct, including the order!':'Check letter '+(diff+1)+', in pair '+(Math.floor(diff/2)+1)+'. Reveal the list and try again.');if(diff===-1)event('complete','recall','short-list');};draw();
}
function firstSolve(host:HTMLElement,sync:()=>Promise<boolean>) {
  const stages:ExampleId[]=['edge-3','corner-3','combined','short-odd','full-odd','full-even'];
  host.innerHTML='<label>Challenge <select>'+stages.map((id,i)=>'<option value="'+id+'">'+(i+1)+'. '+EXAMPLES[id].title+'</option>').join('')+'<option value="random">Fresh random scramble</option></select></label><div data-work></div><p role="status"></p>';
  const work=by(host,'[data-work]');let e:Example,state:string,edges='',corners='',active=false,assisted=false,blind=false,hidden:HTMLElement[]=[];
  let lastChoice=choose(host).value;
  function showPage(){hidden.forEach(el=>el.hidden=false);hidden=[];blind=false;host.closest('main')?.classList.remove('guided-blind');}
  function concealPage(){const section=host.closest('section');if(section)for(const child of Array.from(section.parentElement!.children))if(child!==section&&child instanceof HTMLElement&&!child.hidden){child.hidden=true;hidden.push(child);}choose(host).parentElement!.hidden=true;blind=true;host.closest('main')?.classList.add('guided-blind');}
  function begin(same=false) {
    showPage();choose(host).parentElement!.hidden=false;active=false;assisted=false;edges='';corners='';
    if(!same){const id=choose(host).value;e=id==='random'?{id:'random',title:'Fresh scramble',moves:generate_scramble_sequence(20).split(' '),edges:'',corners:'',parity:false}:EXAMPLES[id as ExampleId];}
    state=startState(e);lastChoice=choose(host).value;active=true;
    const partialEdge=e.id==='edge-3',partialCorner=e.id==='corner-3';
    work.innerHTML='<p data-scramble></p><div data-diagram></div><div class="guided-actions"><button data-scramble-prev>Previous turn</button><button data-scramble-next>Next turn</button><button data-scramble-start>Show solved start</button></div><p data-scramble-status></p><p>Trace both lists from this unchanged cube. Use white up, green front.</p><form><label '+(partialCorner?'hidden':'')+'>Edge memo <input data-edge autocomplete="off" spellcheck="false"></label><label '+(partialEdge?'hidden':'')+'>Corner memo <input data-corner autocomplete="off" spellcheck="false"></label><button>Check traces</button></form><div class="guided-actions"><button data-hint>Show reference memo</button><button data-restart>Restart same scramble</button></div><p data-hint-text></p>';
    by(work,'[data-scramble]').textContent='Scramble from solved: '+e.moves.join(' ');
    let turn=e.moves.length;
    const preview=()=>{diagram(work,applyMovesToFacelets(SOLVED_FACELETS,e.moves.slice(0,turn)),[],'off');by(work,'[data-scramble-status]').textContent=turn===e.moves.length?'Final position':turn===0?'Solved start':'Turn '+turn+' of '+e.moves.length+': '+e.moves[turn-1];by<HTMLButtonElement>(work,'[data-scramble-prev]').disabled=turn===0;by<HTMLButtonElement>(work,'[data-scramble-next]').disabled=turn===e.moves.length;};
    by(work,'[data-scramble-prev]').onclick=()=>{turn--;preview();};by(work,'[data-scramble-next]').onclick=()=>{turn++;preview();};by(work,'[data-scramble-start]').onclick=()=>{turn=0;preview();};preview();status(host,'');
    by(work,'[data-hint]').hidden=e.id==='random';
    by(work,'[data-hint]').onclick=()=>{assisted=true;by(work,'[data-hint-text]').textContent='Edges: '+(spaced(e.edges)||'none')+' · Corners: '+(spaced(e.corners)||'none');};
    by(work,'[data-restart]').onclick=()=>begin(true);
    by(work,'form').onsubmit=ev=>{ev.preventDefault();if(turn!==e.moves.length){status(host,'Finish the scramble before tracing.');return;}try{const a=gradeMemo(state,by<HTMLInputElement>(work,'[data-edge]').value,'edge'),b=gradeMemo(state,by<HTMLInputElement>(work,'[data-corner]').value,'corner');if(!a.isSolved||!b.isSolved){status(host,'Recheck '+[!a.isSolved?'edges':'',!b.isSolved?'corners':''].filter(Boolean).join(' and ')+'. All pieces must be in place and oriented.');return;}edges=a.memo;corners=b.memo;decide();}catch(err){status(host,(err as Error).message);}};
    event('start','first-solve',e.id);
  }
  function decide(){
    const p=parityDecision(edges.length,corners.length);
    work.innerHTML='<p>Edge targets: '+edges.length+' · Corner targets: '+corners.length+'</p><div class="guided-actions"><button data-choice="even">No fix</button><button data-choice="odd">Run the parity fix</button><button data-choice="mismatch">Recheck traces</button></div><button data-back>Back to tracing</button>';
    status(host,'Which decision is correct?');
    by(work,'[data-back]').onclick=()=>begin(true);
    work.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach(b=>b.onclick=()=>{if(p==='mismatch'){status(host,'The totals have different parity. Recheck both traces.');return;}if(b.dataset.choice!==p){status(host,'Check the number of individual targets.');return;}if(solvePlan(state,edges,corners,p==='odd')!==SOLVED_FACELETS){status(host,'This plan does not solve the cube. Recheck the traces.');return;}rehearse();});
  }
  function rehearse(){
    work.innerHTML='<p data-memos></p><p>Remember the corners and then refresh the edges. Keep the parity marker separate.</p><button data-hide>Hide memos</button><form><label>Recall edges <input data-edge autocomplete="off"></label><label>Recall corners <input data-corner autocomplete="off"></label><button>Check recall</button></form><div data-reference hidden></div><div class="guided-actions"><button data-sighted>Show sighted walkthrough</button><button data-blind disabled>Start blind attempt</button><button data-back>Restart trace</button></div>';
    let memoHidden=false;const memos=by(work,'[data-memos]');memos.textContent='Edges: '+spaced(edges)+' · Corners: '+spaced(corners)+' · '+(edges.length%2?'Parity fix':'No parity fix');
    status(host,'The plan solves the virtual cube. Rehearse it before trying with your real cube.');
    by(work,'[data-hide]').onclick=()=>{memoHidden=!memoHidden;memos.hidden=memoHidden;by(work,'[data-hide]').textContent=memoHidden?'Reveal memos':'Hide memos';};
    by(work,'form').onsubmit=ev=>{ev.preventDefault();if(!memoHidden){status(host,'Hide the memos first.');return;}const a=recallDifference(edges,by<HTMLInputElement>(work,'[data-edge]').value),b=recallDifference(corners,by<HTMLInputElement>(work,'[data-corner]').value);status(host,a===-1&&b===-1?'Recall correct. Start from the same scramble.':'Recheck '+(a!==-1?'edge letter '+(a+1):'corner letter '+(b+1))+'.');by<HTMLButtonElement>(work,'[data-blind]').disabled=a!==-1||b!==-1;};
    by(work,'[data-sighted]').onclick=()=>{assisted=true;const ref=by(work,'[data-reference]');ref.hidden=false;ref.innerHTML='<h3>Edges</h3><div data-edge-view></div><p data-fix></p><h3>Corners</h3><div data-corner-view></div>';mountViewer(by(ref,'[data-edge-view]'),state,edges);let after=[...edges].reduce(applyLetter,state);if(edges.length%2){by(ref,'[data-fix]').textContent='Parity: '+PARITY_ALGORITHM;after=applyMovesToFacelets(after,PARITY_ALGORITHM.split(' '));}mountViewer(by(ref,'[data-corner-view]'),after,corners);};
    by(work,'[data-blind]').onclick=()=>{concealPage();work.innerHTML='<p>Put the blindfold on. Execute your memorized plan.</p><div class="guided-actions"><button data-finish>Finish attempt</button><button data-stop>Stop / reveal help</button></div>';status(host,'');by(work,'[data-finish]').focus();by(work,'[data-finish]').onclick=()=>result();by(work,'[data-stop]').onclick=()=>{assisted=true;showPage();choose(host).parentElement!.hidden=false;rehearse();status(host,'Unaided attempt ended. Re-scramble before trying again.');};};
    by(work,'[data-back]').onclick=()=>begin(true);
  }
  function result(){
    const owner=readActiveAccountId();
    let reported=false;
    const full=['full-even','full-odd','random'].includes(e.id);
    const report=(solved:boolean)=>{
      if(reported||readActiveAccountId()!==owner)return false;
      if(full){
        const mode=e.id==='random'&&!assisted?'independent':'guided';
        const prior=readAttempts(owner,undefined,{includeAll:true}).filter(a=>a.mode==='independent');
        const stored=recordAttempt(owner,{mode,outcome:solved?'solved':'unsuccessful',symptom:solved?null:'unsure'});
        if(!stored.isStored){status(host,'Could not save the attempt. Try again.');return false;}
        recordAttemptMeasurement(stored.attempt,owner,undefined,{firstAttempt:mode==='independent'&&!prior.length,recovery:mode==='independent'&&prior.some(a=>a.outcome!=='solved')});
        document.dispatchEvent(new Event('guided-attempt-saved'));
        if(owner)void sync().then(()=>document.dispatchEvent(new Event('guided-attempt-saved')));
      }
      reported=true;return true;
    };
    showPage();choose(host).parentElement!.hidden=false;active=false;work.innerHTML='<p>How did your physical cube turn out?</p><div class="guided-actions"><button data-success>Solved</button><button data-failed>Not solved</button><button data-retry>Retry same scramble</button></div><p data-result></p>';
    by(work,'[data-success]').onclick=()=>{if(!report(true))return;event('complete','first-solve',e.id,assisted);by(work,'[data-result]').textContent='Well done! You completed this challenge.';by<HTMLButtonElement>(work,'[data-success]').disabled=true;by<HTMLButtonElement>(work,'[data-failed]').disabled=true;if(['full-even','full-odd','random'].includes(e.id)){by(work,'[data-result]').append(' If this was your first complete blind solve, use the first-solve report below.');document.getElementById('first-blind-solve-report')?.focus();}};
    by(work,'[data-failed]').onclick=()=>{if(!report(false))return;by<HTMLButtonElement>(work,'[data-success]').disabled=true;by<HTMLButtonElement>(work,'[data-failed]').disabled=true;by(work,'[data-result]').innerHTML='Try the same scramble again or <a href="/guides/practice-and-troubleshooting.html">diagnose the failure</a>.';};
    by(work,'[data-retry]').onclick=()=>begin(true);
  }
  choose(host).onchange=()=>{if(active&&!window.confirm('Discard this attempt and change challenge?')){choose(host).value=lastChoice;return;}begin();};
  host.addEventListener('guided-reset',()=>{if(blind)showPage();begin(true);});
  begin();
}
function introSwaps(host:HTMLElement){
  const e=EXAMPLES['edge-3'];let step=0;const states=[startState(e),applyLetter(startState(e),'c'),solvePlan(startState(e),'cj','',false)];
  const captions=['Three edges out of place.','White-green is home; green-red is in the holding spot. The real swap also exchanges two corners temporarily.','All three edges and the temporary corner swap are restored.'];
  host.innerHTML='<div data-diagram></div><p role="status"></p><div class="guided-actions"><button data-prev>Previous</button><button data-next>Next swap</button></div>';
  function draw(){diagram(host,states[step],step===0?['b','c','j']:step===1?['b','j']:[],'off');status(host,captions[step]);by<HTMLButtonElement>(host,'[data-prev]').disabled=step===0;by<HTMLButtonElement>(host,'[data-next]').disabled=step===2;}
  by(host,'[data-prev]').onclick=()=>{step--;draw();};by(host,'[data-next]').onclick=()=>{step++;draw();};draw();
}
function diagnostic(host:HTMLElement){
  const options=[['Sticker letters','/lettering-system.html'],['Cycle or orientation','/guides/tracing-edges.html'],['Corner tracing','/guides/tracing-corners.html'],['Missing images or recall order','/guides/improve-visualization-memory.html'],['Setup or undo','/guides/solving-edges.html'],['Parity decision','/guides/parity.html#parity-decision'],['Cube orientation','/guides/solving-corners.html']];
  host.innerHTML='<label>What needs practice? <select>'+options.map(([l],i)=>'<option value="'+i+'">'+l+'</option>').join('')+'</select></label><p><a data-recommendation>Review this skill</a></p>';const draw=()=>{const [label,href]=options[Number(choose(host).value)];const a=by<HTMLAnchorElement>(host,'[data-recommendation]');a.href=href;a.textContent='Practice: '+label;};choose(host).onchange=draw;draw();
}
export function mountGuidedLessons(sync:()=>Promise<boolean>) {
  const widgets:[string,(h:HTMLElement)=>void][]=[['[data-guided-trace]',traceWidget],['[data-independent-trace]',independent],['[data-letter-reveal]',letterReveal],['[data-execution]',viewer],['[data-parity-quiz]',parityWidget],['[data-recall]',recallWidget],['[data-guided-solve]',h=>firstSolve(h,sync)],['[data-intro-swaps]',introSwaps],['[data-diagnostic]',diagnostic]];
  const mount=(host:HTMLElement,fn:(h:HTMLElement)=>void)=>{host.dataset.guidedMounted='1';fn(host);};
  for(const [selector,fn] of widgets)document.querySelectorAll<HTMLElement>(selector).forEach(host=>{if(!host.dataset.guidedMounted)mount(host,fn);});
  let identity=readActiveAccountId();
  const resetOnIdentity=()=>{const next=readActiveAccountId();if(next===identity)return;identity=next;for(const [selector,fn] of widgets)document.querySelectorAll<HTMLElement>(selector).forEach(host=>{if(host.hasAttribute('data-guided-solve'))host.dispatchEvent(new Event('guided-reset'));else mount(host,fn);});};
  window.addEventListener('storage',resetOnIdentity);window.addEventListener('pageshow',resetOnIdentity);window.addEventListener('focus',resetOnIdentity);window.addEventListener('identity-changed',resetOnIdentity);
}
