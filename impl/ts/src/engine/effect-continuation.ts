// Effect continuation stack (ADR-0027, T-DATA-024). An effect choice (`choice`, `optional`) may open inside a
// composer (`sequence` steps, `for-each` steps, effect-choice options), before later effects of the same card
// trigger, or in a block's underControl slot before an Icebreak card's on-icebreak effects. What remains of each
// enclosing resolution is deferred as an EffectContinuation frame on GameState.effectContinuations, innermost frame
// last, so it is serialized and snapshotted with the state and needs no closure. A resolver records the stack depth
// when it starts (its base) and, when a child suspends with work left, inserts its own frame at that base: the frames
// its children pushed stay above it, so the innermost remainder resumes first. Once the effect choice is answered,
// resumeEffectContinuations pops and resumes frames until another decision opens or the stack is empty. Frames hold
// node addresses, re-resolved from GameData like an effect choice's effectId, plus the context actor and coordinate;
// resumption draws no randomness of its own, so it stays deterministic under the seeded RNG. Only an effect choice
// suspends inside a composer (composerStepError). Mirror: impl/go/internal/engine/effect_continuation.go.
import type {Coord} from "../domain/hex.ts";
import type {CardEffectTrigger,EffectContinuation,EffectIteration,EffectNode,GameData,GameState} from "../domain/types.ts";
import type {EngineEvent} from "./index.ts";
import type {OpContext,OpDef} from "./ops-define.ts";
import {applyCardEffect,cardEffectsForTrigger,composerSteps,nodeEffect,resolveEffectNode,type EffectResolution} from "./effects.ts";
import {composerStepError,registeredOp} from "./ops-registry.ts";
import {EFFECT_CHOICE_KIND,childNodeAddress,effectNodeAt} from "./effect-choice.ts";

/** Composed resolution kinds, which carry steps. */
const COMPOSED_KINDS=new Set(["sequence","for-each"]);

/**
 * Whether a resolution stopped on an open effect choice: it is the choice's own pending resolution, or a composed
 * resolution whose last step suspended. Mirror: effectSuspended in effect_continuation.go.
 */
export function effectSuspended(r:EffectResolution|undefined):boolean{
  if(!r)return false;
  if(r.kind==="pending-effect-choice")return true;
  const steps=COMPOSED_KINDS.has(r.kind)?(r as {steps?:EffectResolution[]}).steps:undefined;
  return !!steps?.length && effectSuspended(steps[steps.length-1]);
}

/** Whether any decision or batch is open, so no effect may resume or open. Mirror: effectResolutionPending. */
export function effectResolutionPending(s:GameState):boolean{
  return !!(s.pendingChoice || s.pendingAttack || s.pendingThreats || s.pendingEliminations?.length || s.pendingBlockSacrifices || s.pendingBlockDiscards);
}

/** Inserts frame at depth base, below every frame pushed since that depth was recorded. */
function deferContinuation(s:GameState,base:number,frame:EffectContinuation):void{
  const stack=s.effectContinuations??[];
  stack.splice(base,0,{...frame,...(frame.coord?{coord:{...frame.coord}}:{})});
  s.effectContinuations=stack;
}

/** The address of a card's effect list for trigger, a card-effects frame's address. */
const cardEffectsAddress=(cardId:string,trigger:string):string=>`card:${cardId}:${trigger}#/effects`;

/** The current stack depth. */
export const continuationDepth=(s:GameState):number=>s.effectContinuations?.length??0;

/**
 * Resolves steps[from..] of the sequence node at ctx.address into out. When a step suspends with steps left, it
 * defers a sequence frame at base and stops. Mirror: resolveSequenceFrom in effect_continuation.go.
 */
export function resolveSequenceFrom(ctx:OpContext,op:OpDef,steps:EffectNode[],from:number,base:number,out:EffectResolution[]):void{
  for(let i=from;i<steps.length;i++){
    const step=steps[i]!,child=registeredOp(step.op),stepError=child?composerStepError(op,child):undefined;
    if(stepError)throw stepError;
    const resolution=resolveEffectNode({...ctx,address:childNodeAddress(ctx.address,"steps",i)},step);
    if(resolution)out.push(resolution);
    if(effectSuspended(resolution)){
      if(i+1<steps.length)deferContinuation(ctx.state,base,{kind:"sequence",address:ctx.address??"",actor:ctx.actor??"",...(ctx.coord?{coord:ctx.coord}:{}),next:i+1});
      return;
    }
  }
}

/**
 * Resolves the planned iterations[from..] of the for-each node at ctx.address into out. When an iteration suspends
 * with iterations left, it defers a for-each frame (every planned iteration and the next one) at base and stops.
 * Mirror: resolveForEachFrom in effect_continuation.go.
 */
export function resolveForEachFrom(ctx:OpContext,steps:EffectNode[],iterations:EffectIteration[],from:number,base:number,out:EffectResolution[]):void{
  for(let k=from;k<iterations.length;k++){
    const it=iterations[k]!,{op:child,effect}=nodeEffect(ctx.surface,steps[it.step]!);
    const resolution=child.resolve({...ctx,actor:it.actor,address:childNodeAddress(ctx.address,"steps",it.step)},effect);
    if(resolution)out.push(resolution);
    if(effectSuspended(resolution)){
      if(k+1<iterations.length)deferContinuation(ctx.state,base,{kind:"for-each",address:ctx.address??"",actor:ctx.actor??"",...(ctx.coord?{coord:ctx.coord}:{}),next:k+1,iterations:iterations.map(i=>({...i}))});
      return;
    }
  }
}

/**
 * Resolves the card's effects for trigger from position from of that trigger's effect list (their op events are
 * discarded, as for every card effect; callers report state deltas). When one suspends with effects left, it defers a
 * card-effects frame at the stack depth it started at and stops. Mirror: applyCardEffectsFrom in effect_continuation.go.
 */
export function applyCardEffectsFrom(s:GameState,gd:GameData,playerId:string,cardId:string,trigger:CardEffectTrigger,coord:Coord|undefined,from:number):EffectResolution[]{
  const base=continuationDepth(s),indices=cardEffectsForTrigger(gd,cardId,trigger),out:EffectResolution[]=[];
  for(let k=from;k<indices.length;k++){
    const index=indices[k]!,effect=gd.cards.find(entry=>entry.id===cardId)!.effects![index]!;
    const resolution=applyCardEffect(s,gd,playerId,cardId,trigger,coord,index,effect);
    if(resolution)out.push(resolution);
    if(effectSuspended(resolution)){
      if(k+1<indices.length)deferContinuation(s,base,{kind:"card-effects",address:cardEffectsAddress(cardId,trigger),actor:playerId,...(coord?{coord}:{}),next:k+1});
      break;
    }
  }
  return out;
}

/**
 * Resumes deferred effect remainders, innermost first, until a decision opens, the game is won (the stack is then
 * dropped) or the stack is empty. The pending-choice reducer calls it after an effect choice is answered, before
 * phase effects resume. Mirror: ResumeEffectContinuations in effect_continuation.go.
 */
export function resumeEffectContinuations(s:GameState,gd:GameData,events:EngineEvent[]=[]):void{
  while(s.effectContinuations?.length && !effectResolutionPending(s) && !s.winnerId){
    const frame=s.effectContinuations.pop()!;
    resumeEffectContinuation(s,gd,frame,events);
  }
  if(s.winnerId || !s.effectContinuations?.length)delete s.effectContinuations;
}

/** Resumes one frame: a composer's remaining steps or iterations in the context rebuilt from its node address, or a card trigger's remaining effects. */
function resumeEffectContinuation(s:GameState,gd:GameData,frame:EffectContinuation,events:EngineEvent[]):void{
  const fail=()=>new Error(`effect continuation "${frame.kind}" at "${frame.address}" cannot resume`);
  const base=continuationDepth(s),coord=frame.coord?{...frame.coord}:undefined;
  if(frame.kind==="card-effects"){
    const hash=frame.address.indexOf("#"),parts=hash<0?[]:frame.address.slice(0,hash).split(":");
    if(hash<0 || frame.address.slice(hash+1)!=="/effects" || parts.length!==3 || parts[0]!=="card" || !gd.cards.some(c=>c.id===parts[1]) || frame.next<0)throw fail();
    applyCardEffectsFrom(s,gd,frame.actor,parts[1]!,parts[2]! as CardEffectTrigger,coord,frame.next);
    return;
  }
  let ref;
  try{ref=effectNodeAt(gd,frame.address);}catch{throw fail();}
  if(ref.node.op!==frame.kind || (frame.kind!=="sequence" && frame.kind!=="for-each"))throw fail();
  const op=registeredOp(frame.kind)!,steps=composerSteps(op,ref.node);
  const ctx:OpContext={state:s,data:gd,surface:ref.surface,trigger:ref.trigger,sourceId:ref.recordId,actor:frame.actor,...(coord?{coord}:{}),address:frame.address,events};
  if(frame.kind==="sequence"){
    if(frame.next<0 || frame.next>steps.length)throw fail();
    resolveSequenceFrom(ctx,op,steps,frame.next,base,[]);
    return;
  }
  const iterations=frame.iterations??[];
  if(iterations.some(it=>it.step<0 || it.step>=steps.length) || frame.next<0 || frame.next>iterations.length)throw fail();
  resolveForEachFrom(ctx,steps,iterations,frame.next,base,[]);
}

/**
 * Defers a successful Icebreak's on-icebreak card effects when the block's underControl effect opened an effect
 * choice: a card-effects frame at base (the stack depth before the Icebreak), below the frames the underControl effect
 * pushed, so they resolve after its remainder. Returns whether it deferred them. Mirror: deferIcebreakCardEffects.
 */
export function deferIcebreakCardEffects(s:GameState,gd:GameData,base:number,playerId:string,cardId:string,coord:Coord):boolean{
  if(s.pendingChoice?.kind!==EFFECT_CHOICE_KIND)return false;
  if(cardEffectsForTrigger(gd,cardId,"on-icebreak").length)deferContinuation(s,base,{kind:"card-effects",address:cardEffectsAddress(cardId,"on-icebreak"),actor:playerId,coord:{...coord},next:0});
  return true;
}
