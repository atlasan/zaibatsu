// Effect choices (ADR-0027, T-DATA-014). The composers `choice` (op-choice.ts) and `optional` (op-optional.ts)
// open a PendingChoice of kind "effect-choice" for the context actor. Its effectId is the address of the composer
// node, "<surface>:<recordId>:<trigger>#<json-pointer>" with the pointer relative to the authored record (a block
// slot is "/effects/<slot>", a card effect "/effects/<index>", a child node appends "/params/<name>/<index>"). The
// response re-resolves the node from GameData by that address, so the state gains no field. Responses are
// `option:<index>` for each offered option and, for `optional` only, `skip`. Options must never suspend (no
// continuation stack yet, T-DATA-024). Mirror: impl/go/internal/engine/effect_choice.go.
import {blockById,type EffectNode,type GameData,type GameState,type PendingChoice} from "../domain/types.ts";
import {decodeEffectNode} from "../domain/effect-node.ts";
import {cloneGameState,type Action,type EngineEvent} from "./index.ts";
import type {OpContext,OpDef,OpEffect,OpSurface} from "./ops-define.ts";
import {composerSteps,nodeEffect,resolveEffectNode,type EffectResolution} from "./effects.ts";
import {composerStepError,conditionHolds,registeredOp} from "./ops-registry.ts";

export const EFFECT_CHOICE_KIND="effect-choice";
/** The composers that open an effect choice; the value is whether the player may decline it (`skip`). */
const EFFECT_CHOICE_COMPOSERS:ReadonlyMap<string,boolean>=new Map([["choice",false],["optional",true]]);

/** The node address of a block slot effect. */
export const blockSlotAddress=(blockId:string,trigger:string):string=>`block:${blockId}:${trigger}#/effects/${trigger}`;
/** The node address of a card's effect at index, resolved for trigger. */
export const cardEffectAddress=(cardId:string,trigger:string,index:number):string=>`card:${cardId}:${trigger}#/effects/${index}`;
/** The address of child index of a composer's node param name; an unaddressed parent has unaddressed children. */
export const childNodeAddress=(parent:string|undefined,name:string,index:number):string=>parent?`${parent}/params/${name}/${index}`:"";

/** A node re-resolved from GameData by its address. */
export interface EffectNodeRef{surface:OpSurface;recordId:string;trigger:string;node:EffectNode;}

/** A canonical non-negative decimal array index ("0", "12"; never "01" or "+1"), or undefined. */
function pointerIndex(token:string|undefined):number|undefined{
  return token!==undefined && /^(0|[1-9][0-9]*)$/.test(token) && Number.isSafeInteger(Number(token))?Number(token):undefined;
}

/**
 * Re-resolves a node address against gd: the record, its slot or effect (which must be a node, on the addressed
 * trigger), then each "/params/<name>/<index>" child. Mirror: effectNodeAt in effect_choice.go.
 */
export function effectNodeAt(gd:GameData,address:string):EffectNodeRef{
  const fail=()=>new Error(`effect node address "${address}" does not name an effect node`);
  const hash=address.indexOf("#");
  if(hash<0)throw fail();
  const parts=address.slice(0,hash).split(":"),tokens=address.slice(hash+1).split("/");
  if(parts.length!==3 || tokens.length<3 || tokens[0]!=="" || tokens[1]!=="effects" || (tokens.length-3)%3!==0)throw fail();
  const [surface,recordId,trigger]=parts as [string,string,string];
  let node:EffectNode;
  if(surface==="block"){
    const block=blockById(gd,recordId);
    if(!block || tokens[2]!==trigger)throw fail();
    const slot=trigger==="inCybernet"?block.effects?.inCybernet:trigger==="underControl"?block.effects?.underControl:undefined;
    if(slot==null || typeof slot==="string" || slot.op===undefined)throw fail();
    node=slot as EffectNode;
  }else if(surface==="card"){
    const card=gd.cards.find(entry=>entry.id===recordId),index=pointerIndex(tokens[2]);
    const effect=index===undefined?undefined:card?.effects?.[index];
    if(!effect || effect.op===undefined || (effect.trigger || "on-play")!==trigger)throw fail();
    node=effect as EffectNode;
  }else throw fail();
  for(let i=3;i<tokens.length;i+=3){
    const items=node.params?.[tokens[i+1]!],index=pointerIndex(tokens[i+2]);
    if(tokens[i]!=="params" || !Array.isArray(items) || index===undefined || index>=items.length)throw fail();
    try{node=decodeEffectNode(items[index]);}catch{throw fail();}
  }
  return {surface:surface as OpSurface,recordId,trigger,node};
}

/**
 * Rejects a suspending composer (an effect choice) on a block slot other than underControl: the choice asks the
 * source block's controller, whom only underControl guarantees. Mirror: effectChoiceSlotError in effect_choice.go.
 */
export function effectChoiceSlotError(op:OpDef,surface:OpSurface,trigger:string):Error|undefined{
  if(op.class==="composer" && op.suspends==="pending-choice" && surface==="block" && trigger!=="underControl")return new Error(`composer "${op.id}" asks the source block's controller, so it belongs in the underControl slot`);
  return undefined;
}

/**
 * Rejects a suspending card effect followed by another effect for the same trigger: that effect would resolve
 * before the choice is answered (no continuation stack yet, T-DATA-024).
 */
export function suspendingCardEffectError(op:OpDef,trigger:string):Error{
  return new Error(`effect op "${op.id}" suspends (${op.suspends}), so it must be the last effect for trigger "${trigger}" (no continuation stack yet, T-DATA-024)`);
}

/**
 * Rejects data pairing a block whose underControl slot opens an effect choice with any card effect on "on-icebreak":
 * a successful Icebreak resolves the block's underControl effect before the card's on-icebreak effects
 * (playIcebreakBlock), so those would resolve before the choice is answered, or, when one is itself an effect
 * choice, fail to open and reject the Icebreak. Rejected at construction until the continuation stack can defer them
 * (T-DATA-024). Mirror: effectChoiceIcebreakError in effect_choice.go.
 */
export function effectChoiceIcebreakError(gd:GameData):Error|undefined{
  for(const block of gd.blocks){
    const slot=block.effects?.underControl;
    if(slot==null || typeof slot==="string" || slot.op===undefined)continue;
    const op=registeredOp(slot.op);
    if(!op || op.suspends==="never")continue;
    for(const card of gd.cards)for(const effect of card.effects??[]){
      if(effect.trigger==="on-icebreak")return new Error(`block ${block.id} underControl: effect op "${op.id}" suspends (${op.suspends}), so no card may have an on-icebreak effect (card ${card.id} resolves one after it; no continuation stack yet, T-DATA-024)`);
    }
  }
  return undefined;
}

/**
 * An effect choice's options and, in order, the indices it offers in ctx: every option whose `when` holds and that
 * resolves without error (optionResolves), so every offered response is a legal move and a `choice` (no `skip`)
 * cannot strand its chooser. An option that can suspend throws.
 */
function effectChoiceOptions(ctx:OpContext,op:OpDef,node:EffectNode):{options:EffectNode[];offered:number[]}{
  const options=composerSteps(op,node),offered:number[]=[];
  options.forEach((option,i)=>{
    const {op:child}=nodeEffect(ctx.surface,option);
    const stepError=composerStepError(op,child);
    if(stepError)throw stepError;
    if(!conditionHolds(ctx,option))return;
    if(!optionResolves(ctx,option,i))return;
    offered.push(i);
  });
  return {options,offered};
}

/**
 * Dry-runs option index on a clone of the context state with the pending choice closed (as resolveEffectChoice
 * leaves it) and its events discarded: whether answering with it would resolve without error. The clone keeps the
 * RNG stream, so the real state, its RNG and its events are untouched. Mirror: optionResolves in effect_choice.go.
 */
function optionResolves(ctx:OpContext,option:EffectNode,index:number):boolean{
  const state=cloneGameState(ctx.state);
  delete state.pendingChoice;
  try{resolveEffectNode({...ctx,state,events:[],address:childNodeAddress(ctx.address,"options",index)},option);return true;}
  catch{return false;}
}

/**
 * The resolver of the effect-choice composer id: opens the PendingChoice for the context actor, or resolves to
 * undefined when no option is offered. Mirror: beginEffectChoice in effect_choice.go.
 */
export function beginEffectChoice(ctx:OpContext,e:OpEffect,id:string):EffectResolution|undefined{
  if(!e.node)throw new Error(`composer "${id}" resolves only an effect node`);
  const op=registeredOp(id)!,slotError=effectChoiceSlotError(op,ctx.surface,ctx.trigger);
  if(slotError)throw slotError;
  const s=ctx.state;
  if(!s.players.some(p=>p.id===ctx.actor))throw new Error(`composer "${id}" needs a choosing player`);
  if(!ctx.address)throw new Error(`composer "${id}" needs an addressable effect node (a block slot or card effect)`);
  if(!effectChoiceOptions(ctx,op,e.node).offered.length)return undefined;
  if(s.pendingChoice || s.pendingAttack || s.pendingThreats || s.pendingEliminations?.length || s.pendingBlockSacrifices || s.pendingBlockDiscards)throw new Error("finish pending resolution before opening an effect choice");
  s.decisionSerial=(s.decisionSerial??0)+1;
  const choice:PendingChoice={id:`effect-choice-${s.decisionSerial}`,playerId:ctx.actor,kind:EFFECT_CHOICE_KIND,effectId:ctx.address,pawnId:"",cardId:ctx.surface==="card"?ctx.sourceId:""};
  if(ctx.surface==="block")choice.blockId=ctx.sourceId;
  if(ctx.coord)choice.reference={...ctx.coord};
  s.pendingChoice=choice;
  return {kind:"pending-effect-choice"};
}

/**
 * Re-resolves the open effect choice's composer node from gd and rebuilds the context its options resolve in (the
 * chooser is the actor). A block source must still be the chooser's block at the recorded coordinate.
 */
function effectChoiceContext(s:GameState,gd:GameData,events:EngineEvent[]):{ctx:OpContext;op:OpDef;node:EffectNode}{
  const c=s.pendingChoice;
  if(c?.kind!==EFFECT_CHOICE_KIND)throw new Error("no effect choice is pending");
  const ref=effectNodeAt(gd,c.effectId),op=registeredOp(ref.node.op);
  if(!EFFECT_CHOICE_COMPOSERS.has(ref.node.op) || !op)throw new Error(`effect node address "${c.effectId}" does not name an effect choice`);
  const ctx:OpContext={state:s,data:gd,surface:ref.surface,trigger:ref.trigger,sourceId:ref.recordId,actor:c.playerId,...(c.reference?{coord:{...c.reference}}:{}),address:c.effectId,events};
  if(ref.surface==="block"){
    const placed=c.reference?s.cybernet.at(c.reference):undefined;
    if(c.blockId!==ref.recordId || !placed || placed.blockId!==ref.recordId || placed.ownerId!==c.playerId)throw new Error("the effect choice's source block is unavailable");
  }else if(c.cardId!==ref.recordId)throw new Error("the effect choice's source card is unavailable");
  return {ctx,op,node:ref.node};
}

/**
 * The open effect choice's responses: `skip` first when it may be declined (`optional`), then `option:<index>` for
 * each offered option. Empty when the choice is not current. Mirror: EffectChoiceResponses in effect_choice.go.
 */
export function effectChoiceResponses(s:GameState,gd:GameData):Action[]{
  try{
    const {ctx,op,node}=effectChoiceContext(s,gd,[]),{offered}=effectChoiceOptions(ctx,op,node),c=s.pendingChoice!;
    const base={type:"resolve-choice" as const,playerId:c.playerId,choiceId:c.id};
    return [...(EFFECT_CHOICE_COMPOSERS.get(op.id)?[{...base,optionId:"skip" as const}]:[]),...offered.map(i=>({...base,optionId:`option:${i}` as const}))];
  }catch{return [];}
}

/**
 * Answers the open effect choice: `skip` closes it; `option:<index>` closes it and resolves that option node in the
 * rebuilt context (its address is the option's own), on the state the opening left. Mirror: ResolveEffectChoice.
 */
export function resolveEffectChoice(s:GameState,gd:GameData,a:Action,events:EngineEvent[]):void{
  const c=s.pendingChoice;
  if(c?.kind!==EFFECT_CHOICE_KIND || a.choiceId!==c.id || a.cardId || a.cardIds?.length || a.targetId || a.targetIds?.length || a.pawnId || a.coord || a.spaceId || a.path?.length || a.attachmentId || a.slotRef || a.joint || a.movementIndex || a.dir || a.rotation || a.extraSkulls || a.extraRollDice)throw new Error("choose a current effect option without another action, target or cost");
  if(!effectChoiceResponses(s,gd).some(r=>r.optionId===a.optionId))throw new Error("choose one of the current effect options");
  const {ctx,op,node}=effectChoiceContext(s,gd,events);
  delete s.pendingChoice;
  if(a.optionId==="skip")return;
  const options=composerSteps(op,node),index=pointerIndex(a.optionId!.slice("option:".length))!;
  resolveEffectNode({...ctx,address:childNodeAddress(ctx.address,"options",index)},options[index]!);
}
