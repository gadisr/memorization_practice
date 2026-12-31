import { applyMovesToFacelets, faceletsToCubeState, SOLVED_FACELETS } from './cube-facelets.js';
import { applyLetter, CORNER_LETTERS, EDGE_LETTERS, getLetterMoves } from './execution-tracker.js';
import { MoveApplier, EDGE_SWAP_ALGORITHM, CORNER_SWAP_ALGORITHM, PARITY_ALGORITHM } from './move-applier.js';
import { EDGE_PIECES, CORNER_PIECES, FACE_COLORS, POSITION_LETTERS } from '../models/cube-models.js';
import { applyTrace, inspectPieces, type PieceType } from './tracing-grader.js';

export interface Example {
  id: string; title: string; moves: string[]; edges: string; corners: string; parity: boolean;
}
const words = (s: string) => s.split(/\s+/).filter(Boolean);
const expand = (s: string) => [...s].flatMap(letter => letter === '!' ? words(PARITY_ALGORITHM) : getLetterMoves(letter));
function example(id: string, title: string, scramble: string, edges: string, corners: string, parity = false, ops = false): Example {
  return {id,title,moves:ops ? expand(scramble) : words(scramble),edges,corners,parity};
}
export const EXAMPLES = {
  'edge-3': example('edge-3','Three edges',"F D B U R U' B' D' F' R'",'cj',''),
  'edge-5': example('edge-5','Five edges',"R F D R D' U F' U' F' R'",'jvkc',''),
  'corner-3': example('corner-3','Three corners','KN','','NK',false,true),
  combined: example('combined','Edges and corners','KNjc','cj','NK',false,true),
  'short-odd': example('short-odd','A short solve with parity','P!d','d','P',true,true),
  'full-even': example('full-even','Even full solve',"F R2 B' D2 F' B",'vxcnpc','BVMDOB'),
  'full-odd': example('full-odd','Odd full solve',"F R2 B D' F' B'",'vhxpcnc','KNCSDOD',true),
  flipped: example('flipped','Flipped edge and buffer','ic','ci','',false,true),
  'twist-one': example('twist-one','First twist direction','JC','','CJ',false,true),
  'twist-two': example('twist-two','Other twist direction','MC','','CM',false,true),
  'break-only': example('break-only','A solved buffer with a separate cycle','cnc','cnc','',false,true),
  'break-other': example('break-other','Break returns to another sticker','inc','cni','',false,true),
} as const;
export type ExampleId = keyof typeof EXAMPLES;
export const startState = (e: Example) => applyMovesToFacelets(SOLVED_FACELETS,e.moves);
export function solvePlan(state: string, edges: string, corners: string, parity: boolean) {
  state = [...edges].reduce(applyLetter,state);
  if (parity) state = applyMovesToFacelets(state,words(PARITY_ALGORITHM));
  return [...corners].reduce(applyLetter,state);
}
export function normalizeMemo(value: string, type: PieceType): string {
  const compact=value.replace(/\s/g,'');
  const memo=type==='edge'?compact.toLowerCase():compact.toUpperCase();
  const allowed=type==='edge'?EDGE_LETTERS:CORNER_LETTERS;
  for(const letter of memo) if(!allowed.includes(letter)) throw new Error(letter+' is not a '+type+' target. Do not execute buffer letters.');
  return memo;
}
export function gradeMemo(state:string,value:string,type:PieceType) {
  const memo=normalizeMemo(value,type);
  const result=inspectPieces(applyTrace(faceletsToCubeState(state),[...memo].join(' '),type),type);
  return {memo,...result};
}
export function parityDecision(edges:number,corners:number): 'odd'|'even'|'mismatch' {
  return edges%2!==corners%2?'mismatch':edges%2?'odd':'even';
}
export function recallDifference(expected:string,actual:string):number {
  const input=actual.replace(/\s/g,'').toUpperCase();
  for(let i=0;i<Math.max(expected.length,input.length);i++) if(expected[i]?.toUpperCase()!==input[i]) return i;
  return -1;
}
const faces=['U','R','F','D','L','B'] as const;
const index=new Map(faces.flatMap((face,f)=>POSITION_LETTERS[face].flat().map((l,i)=>[l,f*9+i] as const)).filter(([l])=>l!=='*'));
const table=(type:PieceType):Record<string,readonly string[]>=>type==='edge'?EDGE_PIECES:CORNER_PIECES;
export function pieceGroup(letter:string,type:PieceType):string[] {
  const entries=table(type), key=[...entries[letter]].sort().join('/');
  return Object.keys(entries).filter(l=>[...entries[l]].sort().join('/')===key);
}
export function stickerColors(state:string,letter:string,type:PieceType):string[] {
  return [letter,...pieceGroup(letter,type).filter(l=>l!==letter)].map(l=>FACE_COLORS[state[index.get(l as never)!] as keyof typeof FACE_COLORS]);
}
export function destination(state:string,letter:string,type:PieceType):string {
  const [first,...rest]=stickerColors(state,letter,type);
  const key=[...rest].sort().join('/');
  const result=Object.entries(table(type)).find(([,colors])=>colors[0]===first&&colors.slice(1).sort().join('/')===key);
  if(!result) throw new Error('Invalid sticker state');
  return result[0];
}
export interface TraceStep { at:string; answer:string; append:string; kind:'follow'|'close'|'break'; }
export function guidedSteps(e:Example,type:PieceType):TraceStep[] {
  const state=startState(e), ref=type==='edge'?e.edges:e.corners;
  const buffer=type==='edge'?'b':'A';
  const same=(a:string,b:string)=>pieceGroup(a,type).includes(b);
  const steps:TraceStep[]=[];
  let cursor=0, at=buffer, opening=buffer;
  // Reference chooses the break location; destinations are independently derived.
  for(let guard=0;guard<60;guard++){
    const dest=destination(state,at,type);
    if(same(dest,opening)) {
      if(opening===buffer) {
        steps.push({at,answer:'buffer',append:'',kind:'close'});
      } else {
        if(ref[cursor++]!==dest) throw new Error('Invalid break closure '+e.id);
        steps.push({at,answer:dest,append:dest,kind:'follow'});
      }
      if(cursor===ref.length) return steps;
      opening=ref[cursor++];
      steps.push({at:opening,answer:opening,append:opening,kind:'break'});
      at=opening;
    } else {
      if(ref[cursor++]!==dest) throw new Error('Invalid guided path '+e.id+' '+at+' '+dest);
      steps.push({at,answer:dest,append:dest,kind:'follow'});
      at=dest;
    }
  }
  throw new Error('Trace did not close');
}
export interface MoveStage { label:string; moves:string[]; state:string; highlight:string[]; }
export function executionStages(start:string,targets:string):MoveStage[] {
  const applier=new MoveApplier();
  const stages:MoveStage[]=[{label:'Start',moves:[],state:start,highlight:[]}];
  let state=start;
  for(const letter of targets){
    const corner=letter===letter.toUpperCase();
    const setup=(corner?applier.cornerSetupMoves:applier.setupMoves).get(letter)??'';
    const groups=[['Setup for '+letter,setup],['Swap for '+letter,corner?CORNER_SWAP_ALGORITHM:EDGE_SWAP_ALGORITHM],['Undo for '+letter,setup?applier.getInverseMove(setup):'']];
    for(const [label,group] of groups) if(group) {
      const moves=words(group); state=applyMovesToFacelets(state,moves);
      stages.push({label,moves,state,highlight:label.startsWith('Undo')?[letter]:corner?['A','P','a','d']:['b','d','B','C']});
    }
  }
  return stages;
}
