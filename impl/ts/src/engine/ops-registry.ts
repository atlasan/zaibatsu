// Effect-op registry (ADR-0027). Each content effect discriminator (surface, kind) that the
// engine executes is bound to one op from its own op-<id>.ts file, listed in ops-index.ts. The
// registry must equal spec/engine/ops.json (impl/ts/test/ops-catalog.test.ts); the engine never
// reads that catalog at runtime. Mirror: impl/go/internal/engine/ops_registry.go.
import type {EffectNode,GameData} from "../domain/types.ts";
import type {OpDef,OpSurface} from "./ops-define.ts";
import {builtinOps} from "./ops-index.ts";
import {BLOCK_CONTENT_VALIDATORS} from "./block-validation.ts";
import {composerSteps,nodeEffect} from "./effects.ts";

export interface OpIndex{readonly ops:ReadonlyMap<string,OpDef>;readonly bindings:ReadonlyMap<string,OpDef>;}
const bindingKey=(surface:OpSurface,kind:string):string=>`${surface}/${kind}`;

/** Pure: builds an index or throws (same messages as Go opIndex.add). */
export function indexOps(list:readonly OpDef[]):OpIndex{
  const ops=new Map<string,OpDef>(),bindings=new Map<string,OpDef>();
  for(const op of list){
    if(!op.id || !op.resolve || (op.class!=="composer" && !op.bindings.length)) throw new Error(`op "${op.id}" needs an id, a resolver and at least one binding`);
    if(op.status!=="implemented" && op.status!=="blocked") throw new Error(`op "${op.id}" has unsupported status "${String(op.status)}"`);
    if(op.class!=="primitive" && op.class!=="composer") throw new Error(`op "${op.id}" has unsupported class "${String(op.class)}"`);
    if(!["never","pending-choice","batch"].includes(op.suspends)) throw new Error(`op "${op.id}" has unsupported suspension "${String(op.suspends)}"`);
    if(op.class==="composer" && (op.bindings.length || !op.nodeParams?.length)) throw new Error(`op "${op.id}" is a composer: it takes node params and no bindings`);
    if(op.class==="primitive" && op.nodeParams?.length) throw new Error(`op "${op.id}" is a primitive and cannot take node params`);
    if(ops.has(op.id)) throw new Error(`duplicate op "${op.id}"`);
    for(const b of op.bindings) if(bindings.has(bindingKey(b.surface,b.kind))) throw new Error(`op "${op.id}" rebinds ${b.surface}/${b.kind}`);
    for(const b of op.bindings) bindings.set(bindingKey(b.surface,b.kind),op);
    ops.set(op.id,op);
  }
  return {ops,bindings};
}

let builtin:OpIndex|undefined;
/** Lazy: op modules are evaluated before the first lookup, never while effects.ts initialises (no TDZ). */
const index=():OpIndex=>builtin??=indexOps(builtinOps());
/** The op bound to (surface, kind), or undefined for reserved, delegated and unknown kinds. */
export const boundOp=(surface:OpSurface,kind:string):OpDef|undefined=>index().bindings.get(bindingKey(surface,kind));
/** The registered op with id, or undefined (vocabulary nodes name ops by id). */
export const registeredOp=(id:string):OpDef|undefined=>index().ops.get(id);
/** Every registered op sorted by id. */
export const registeredOps=():OpDef[]=>[...index().ops.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
/** Catalog bindings with disposition "delegated": resolved by another engine path (the value names it), never by the op registry. */
export const DELEGATED_OP_KINDS:ReadonlyMap<string,string>=new Map([["card/gain-target-control","attach"]]);

/** Whether op's (surface, kind) binding lists trigger. */
export function opBindingAllows(op:OpDef,surface:OpSurface,kind:string,trigger:string):boolean{
  const binding=op.bindings.find(b=>b.surface===surface && b.kind===kind);
  return !!binding && binding.triggers.includes(trigger);
}

/**
 * Fails closed on content the engine cannot execute (T-DATA-009): a block slot whose kind has no
 * bound op (reserved or unknown) or whose binding does not list that slot, a legacy string-form
 * block effect id (supported only by the provisional-v1 fixture), and a card effect kind that is
 * neither bound nor delegated. Card triggers are not checked here: attachment timing stays governed
 * by supportsAttachmentTiming. newGame calls it outside the regression fixture, in every mode.
 * Throws the same messages as Go validateDeclaredOps (impl/go/internal/engine/ops_registry.go).
 */
export function validateDeclaredOps(gd:GameData):void{
  for(const block of gd.blocks){
    for(const [trigger,effect] of [["inCybernet",block.effects?.inCybernet],["underControl",block.effects?.underControl]] as const){
      if(effect==null)continue;
      if(typeof effect!=="string" && effect.op!==undefined){
        try{validateEffectNode("block",trigger,effect);}catch(error){throw new Error(`block ${block.id} ${trigger}: ${(error as Error).message}`);}
        continue;
      }
      if(typeof effect==="string" || !effect.kind)throw new Error(`legacy block effect id "${typeof effect==="string"?effect:""}" on ${block.id} is supported only by the provisional-v1 fixture`);
      const op=boundOp("block",effect.kind);
      if(!op || !opBindingAllows(op,"block",effect.kind,trigger))throw new Error(`unsupported block effect "${effect.kind}" on ${trigger}`);
    }
  }
  for(const card of gd.cards)for(const effect of card.effects??[]){
    if(effect.op!==undefined){
      try{validateEffectNode("card",effect.trigger??"",effect);}catch(error){throw new Error(`card ${card.id}: ${(error as Error).message}`);}
      continue;
    }
    if(!boundOp("card",effect.kind) && !DELEGATED_OP_KINDS.get(bindingKey("card",effect.kind)))throw new Error(`unsupported card effect "${effect.kind??""}"`);
  }
}

/** The whole-block constructor validator that owns op id, or undefined. */
function blockValidatorOwning(id:string):string|undefined{
  return BLOCK_CONTENT_VALIDATORS.find(v=>v.ops.includes(id))?.name;
}

/**
 * Fails closed on a vocabulary node the engine cannot execute (T-DATA-011), on a surface in slot trigger
 * (a card node's own trigger; card triggers are not checked, as for legacy card effects). parent is the
 * composer whose step the node is, or undefined for a slot or card effect. It rejects: an unregistered op;
 * a `when` or `target` (Phase 4); a trigger on a block slot node or on a composer step; a composer step
 * that can suspend (no continuation stack yet, T-DATA-024); a primitive not bound on the surface, or
 * (block) not bound on the slot; a primitive owned by a whole-block constructor validator, which reads the
 * legacy slot descriptor and so cannot police a node (the ops it owns re-read that descriptor when they
 * resolve); and params the descriptor adapter (nodeEffect) rejects. Throws the same messages as Go
 * validateEffectNode (impl/go/internal/engine/ops_registry.go).
 */
export function validateEffectNode(surface:OpSurface,trigger:string,node:EffectNode,parent?:OpDef):void{
  const op=registeredOp(node.op);
  if(!op)throw new Error(`unsupported effect op "${node.op}"`);
  if(parent && op.suspends!=="never")throw new Error(`composer "${parent.id}" step op "${op.id}" suspends (${op.suspends}); composer steps must never suspend`);
  if(parent && node.trigger)throw new Error(`composer "${parent.id}" step op "${op.id}" must not carry a trigger`);
  if(!parent && surface==="block" && node.trigger)throw new Error(`block slot effect node op "${op.id}" must not carry a trigger`);
  nodeEffect(surface,node);
  if(op.class==="composer"){
    for(const step of composerSteps(op,node))validateEffectNode(surface,trigger,step,op);
    return;
  }
  const kind=op.bindings.find(b=>b.surface===surface)?.kind??"";
  if(surface==="block" && !opBindingAllows(op,surface,kind,trigger))throw new Error(`unsupported block effect op "${op.id}" on ${trigger}`);
  const owner=blockValidatorOwning(op.id);
  if(owner)throw new Error(`op "${op.id}" is policed by the whole-block validator ${owner} and cannot be authored as an effect node yet`);
}
