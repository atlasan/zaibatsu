// Effect-op registry (ADR-0027). Each content effect discriminator (surface, kind) that the
// engine executes is bound to one op from its own op-<id>.ts file, listed in ops-index.ts. The
// registry must equal spec/engine/ops.json (impl/ts/test/ops-catalog.test.ts); the engine never
// reads that catalog at runtime. Mirror: impl/go/internal/engine/ops_registry.go.
import type {GameData} from "../domain/types.ts";
import type {OpDef,OpSurface} from "./ops-define.ts";
import {builtinOps} from "./ops-index.ts";

export interface OpIndex{readonly ops:ReadonlyMap<string,OpDef>;readonly bindings:ReadonlyMap<string,OpDef>;}
const bindingKey=(surface:OpSurface,kind:string):string=>`${surface}/${kind}`;

/** Pure: builds an index or throws (same messages as Go opIndex.add). */
export function indexOps(list:readonly OpDef[]):OpIndex{
  const ops=new Map<string,OpDef>(),bindings=new Map<string,OpDef>();
  for(const op of list){
    if(!op.id || !op.resolve || !op.bindings.length) throw new Error(`op "${op.id}" needs an id, a resolver and at least one binding`);
    if(op.status!=="implemented" && op.status!=="blocked") throw new Error(`op "${op.id}" has unsupported status "${String(op.status)}"`);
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
      if(typeof effect==="string" || !effect.kind)throw new Error(`legacy block effect id "${typeof effect==="string"?effect:""}" on ${block.id} is supported only by the provisional-v1 fixture`);
      const op=boundOp("block",effect.kind);
      if(!op || !opBindingAllows(op,"block",effect.kind,trigger))throw new Error(`unsupported block effect "${effect.kind}" on ${trigger}`);
    }
  }
  for(const card of gd.cards)for(const effect of card.effects??[]){
    if(!boundOp("card",effect.kind) && !DELEGATED_OP_KINDS.get(bindingKey("card",effect.kind)))throw new Error(`unsupported card effect "${effect.kind??""}"`);
  }
}
