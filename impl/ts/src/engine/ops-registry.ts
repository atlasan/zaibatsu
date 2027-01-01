// Effect-op registry (ADR-0027). Each content effect discriminator (surface, kind) that the
// engine executes is bound to one op from its own op-<id>.ts file, listed in ops-index.ts. The
// registry must equal spec/engine/ops.json (impl/ts/test/ops-catalog.test.ts); the engine never
// reads that catalog at runtime. Mirror: impl/go/internal/engine/ops_registry.go.
import type {DefenseDie,EffectCondition,EffectNode,GameData,SpaceModifier} from "../domain/types.ts";
import {UNANSWERED,type OpChoice,type OpContext,type OpDef,type OpQueryName,type OpQueryResult,type OpSurface,type PredicateDef} from "./ops-define.ts";
import {builtinOps,builtinPredicates} from "./ops-index.ts";
import {BLOCK_CONTENT_VALIDATORS} from "./block-validation.ts";
import {composerSteps,nodeEffect} from "./effects.ts";
import {effectChoiceSlotError,isEffectChoiceOp} from "./effect-choice.ts";

/** choices: PendingChoice kind to the op whose choices answer it (T-DATA-017). */
export interface OpIndex{readonly ops:ReadonlyMap<string,OpDef>;readonly bindings:ReadonlyMap<string,OpDef>;readonly choices:ReadonlyMap<string,OpDef>;}
const bindingKey=(surface:OpSurface,kind:string):string=>`${surface}/${kind}`;

/** Pure: builds an index or throws (same messages as Go opIndex.add). */
export function indexOps(list:readonly OpDef[]):OpIndex{
  const ops=new Map<string,OpDef>(),bindings=new Map<string,OpDef>(),choices=new Map<string,OpDef>();
  for(const op of list){
    if(!op.id || !op.resolve || (op.class!=="composer" && !op.bindings.length)) throw new Error(`op "${op.id}" needs an id, a resolver and at least one binding`);
    if(op.status!=="implemented" && op.status!=="blocked") throw new Error(`op "${op.id}" has unsupported status "${String(op.status)}"`);
    if(op.class!=="primitive" && op.class!=="composer") throw new Error(`op "${op.id}" has unsupported class "${String(op.class)}"`);
    if(!["never","pending-choice","batch"].includes(op.suspends)) throw new Error(`op "${op.id}" has unsupported suspension "${String(op.suspends)}"`);
    if(op.class==="composer" && (op.bindings.length || !op.nodeParams?.length)) throw new Error(`op "${op.id}" is a composer: it takes node params and no bindings`);
    if(op.class==="primitive" && op.nodeParams?.length) throw new Error(`op "${op.id}" is a primitive and cannot take node params`);
    if(op.class==="primitive" && op.selectors?.length) throw new Error(`op "${op.id}" is a primitive and cannot take target selectors`);
    if(op.query && (op.class!=="primitive" || op.suspends!=="never" || Object.keys(op.choices??{}).length)) throw new Error(`op "${op.id}" answers queries: it must be a primitive that never suspends and opens no choice`);
    if(ops.has(op.id)) throw new Error(`duplicate op "${op.id}"`);
    for(const b of op.bindings){
      if((b.surface==="space-modifier")!==!!op.query) throw new Error(`op "${op.id}" binds ${b.surface}/${b.kind}: space-modifier kinds bind only query ops, and query ops bind only space-modifier kinds`);
      if(bindings.has(bindingKey(b.surface,b.kind))) throw new Error(`op "${op.id}" rebinds ${b.surface}/${b.kind}`);
    }
    const kinds=Object.keys(op.choices??{}).sort();
    for(const kind of kinds){
      if(!kind || !op.choices?.[kind]?.resolve) throw new Error(`op "${op.id}" choice "${kind}" needs a kind and a resolver`);
      if(choices.has(kind)) throw new Error(`op "${op.id}" reopens choice "${kind}"`);
    }
    for(const b of op.bindings) bindings.set(bindingKey(b.surface,b.kind),op);
    for(const kind of kinds) choices.set(kind,op);
    ops.set(op.id,op);
  }
  return {ops,bindings,choices};
}

let builtin:OpIndex|undefined;
/** Lazy: op modules are evaluated before the first lookup, never while effects.ts initialises (no TDZ). */
const index=():OpIndex=>builtin??=indexOps(builtinOps());
/** The op bound to (surface, kind), or undefined for reserved, delegated and unknown kinds. */
export const boundOp=(surface:OpSurface,kind:string):OpDef|undefined=>index().bindings.get(bindingKey(surface,kind));
/**
 * The op whose choices answer PendingChoice kind and that choice, or undefined for a kind no op answers (still
 * resolved by its legacy path in applyActionWithEvents). Mirror: choiceOp in ops_registry.go.
 */
export function choiceOp(kind:string):{op:OpDef;choice:OpChoice}|undefined{
  const op=index().choices.get(kind),choice=op?.choices?.[kind];
  return op && choice ? {op,choice} : undefined;
}
/**
 * Asks the op bound to modifier's kind on the space-modifier surface the query name (T-DATA-020), passing dice for
 * "defense-profile". UNANSWERED means no modifier, a kind with no bound op, or an op that answers another query.
 * Mirror: querySpaceModifier in ops_registry.go.
 */
export function querySpaceModifier(name:OpQueryName,modifier:SpaceModifier|undefined,dice?:DefenseDie[]):OpQueryResult{
  if(!modifier)return UNANSWERED;
  const op=boundOp("space-modifier",modifier.kind);
  return op?.query ? op.query({name,modifier,...(dice?{dice}:{})}) : UNANSWERED;
}
/** The registered op with id, or undefined (vocabulary nodes name ops by id). */
export const registeredOp=(id:string):OpDef|undefined=>index().ops.get(id);
/** Every registered op sorted by id. */
export const registeredOps=():OpDef[]=>[...index().ops.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
/** Pure: indexes predicates by id or throws (same messages as Go addPredicate). */
export function indexPredicates(list:readonly PredicateDef[]):ReadonlyMap<string,PredicateDef>{
  const out=new Map<string,PredicateDef>();
  for(const p of list){
    if(!p.id || !p.check || !p.test)throw new Error(`predicate "${p.id}" needs an id, a check and a test`);
    if(out.has(p.id))throw new Error(`duplicate predicate "${p.id}"`);
    out.set(p.id,p);
  }
  return out;
}
let builtinPredicateIndex:ReadonlyMap<string,PredicateDef>|undefined;
/** Lazy, as index(): predicate modules are evaluated before the first lookup. */
const predicateIndex=():ReadonlyMap<string,PredicateDef>=>builtinPredicateIndex??=indexPredicates(builtinPredicates());
/** The registered predicate with id, or undefined (node conditions name predicates by id, T-DATA-013). */
export const registeredPredicate=(id:string):PredicateDef|undefined=>predicateIndex().get(id);
/** Every registered predicate sorted by id. */
export const registeredPredicates=():PredicateDef[]=>[...predicateIndex().values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);

/**
 * Rejects a `when` condition on a node naming op that the engine cannot evaluate: an unregistered predicate,
 * a param it does not take (sorted), or an invalid param value (its check). Mirror: checkCondition in ops_registry.go.
 */
export function checkCondition(op:string,cond:EffectCondition):PredicateDef{
  const p=registeredPredicate(cond.test);
  if(!p)throw new Error(`effect node op "${op}" has a when condition "${cond.test}", but no such predicate is registered`);
  const params=cond.params??{};
  for(const name of Object.keys(params).sort())if(!p.params.includes(name))throw new Error(`effect node op "${op}" when "${p.id}" takes no param "${name}"`);
  try{p.check(params);}catch(error){throw new Error(`effect node op "${op}" when "${p.id}" ${(error as Error).message}`);}
  return p;
}

/** Evaluates node's `when` in ctx; a node without one always holds. Mirror: conditionHolds in ops_registry.go. */
export function conditionHolds(ctx:OpContext,node:EffectNode):boolean{
  if(node.when===undefined)return true;
  return checkCondition(node.op,node.when).test(ctx,node.when.params??{});
}

/**
 * Rejects a composer step op the composer cannot run: one that can suspend other than through an effect choice
 * (`choice`, `optional`), whose remainder the effect continuation stack resumes (T-DATA-024; no other suspension
 * resumes a composer), or, under a composer that iterates a selector and rebinds the actor per iteration (for-each),
 * one that is not actor-scoped (T-DATA-013). Mirror: composerStepError in ops_registry.go.
 */
export function composerStepError(parent:OpDef,step:OpDef):Error|undefined{
  if(step.suspends!=="never" && !isEffectChoiceOp(step.id))return new Error(`composer "${parent.id}" step op "${step.id}" suspends (${step.suspends}); a composer step may suspend only through an effect choice`);
  if(parent.selectors?.length && !step.actorScoped)return new Error(`composer "${parent.id}" step op "${step.id}" is not actor-scoped; its steps run once per selected actor`);
  return undefined;
}

/**
 * Catalog bindings with disposition "delegated": resolved by another engine path (the value names it), never by the op
 * registry. Empty since T-DATA-023: card gain-target-control, the last one, is bound to its op.
 */
export const DELEGATED_OP_KINDS:ReadonlyMap<string,string>=new Map<string,string>();

/** Whether op's (surface, kind) binding lists trigger. */
export function opBindingAllows(op:OpDef,surface:OpSurface,kind:string,trigger:string):boolean{
  const binding=op.bindings.find(b=>b.surface===surface && b.kind===kind);
  return !!binding && binding.triggers.includes(trigger);
}

/**
 * Fails closed on content the engine cannot execute (T-DATA-009): a block slot whose kind has no
 * bound op (reserved or unknown) or whose binding does not list that slot, a legacy string-form
 * block effect id (supported only by the provisional-v1 fixture), and a card effect kind that is
 * neither bound nor delegated. A suspending card effect node may precede other effects for its trigger, and a block
 * underControl effect choice may coexist with card on-icebreak effects: the effect continuation stack defers what
 * follows (T-DATA-024). Card triggers are not checked here: attachment timing stays governed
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
 * a composer step the composer cannot run (composerStepError: it can suspend, or it is not actor-scoped under
 * for-each); a trigger on a block slot node or on a composer step; an effect choice (`choice`, `optional`) on a
 * block slot other than underControl (effectChoiceSlotError, T-DATA-014) or, on a block, under a for-each (it would
 * ask each selected actor instead of the block's controller, T-DATA-024); a `when` the engine cannot evaluate or a
 * `target` outside the op's selectors (nodeEffect, T-DATA-013); a primitive not bound on the surface, or
 * (block) not bound on the slot; a primitive owned by a whole-block constructor validator, which reads the
 * legacy slot descriptor and so cannot police a node (the ops it owns re-read that descriptor when they
 * resolve); a primitive bound on card-attach (gain-target-control, T-DATA-023), whose effect resolves only through
 * the attach path, which reads the legacy card kind, so a node would pass construction and then silently do nothing;
 * and params the descriptor adapter (nodeEffect) rejects. Throws the same messages as Go
 * validateEffectNode (impl/go/internal/engine/ops_registry.go).
 */
export function validateEffectNode(surface:OpSurface,trigger:string,node:EffectNode,parent?:OpDef):void{
  const op=registeredOp(node.op);
  if(!op)throw new Error(`unsupported effect op "${node.op}"`);
  const stepError=parent?composerStepError(parent,op):undefined;
  if(stepError)throw stepError;
  if(parent && node.trigger)throw new Error(`composer "${parent.id}" step op "${op.id}" must not carry a trigger`);
  if(!parent && surface==="block" && node.trigger)throw new Error(`block slot effect node op "${op.id}" must not carry a trigger`);
  const slotError=effectChoiceSlotError(op,surface,trigger);
  if(slotError)throw slotError;
  if(isEffectChoiceOp(op.id) && surface==="block" && parent?.selectors?.length)throw new Error(`composer "${op.id}" under "${parent.id}" would ask each selected actor, but a block effect choice asks the source block's controller`);
  nodeEffect(surface,node);
  if(op.class==="composer"){
    for(const step of composerSteps(op,node))validateEffectNode(surface,trigger,step,op);
    return;
  }
  const kind=op.bindings.find(b=>b.surface===surface)?.kind??"";
  if(surface==="block" && !opBindingAllows(op,surface,kind,trigger))throw new Error(`unsupported block effect op "${op.id}" on ${trigger}`);
  const owner=blockValidatorOwning(op.id);
  if(owner && !op.validatesNodes)throw new Error(`op "${op.id}" is policed by the whole-block validator ${owner} and cannot be authored as an effect node yet`);
  if(op.bindings.some(b=>b.surface==="card-attach"))throw new Error(`op "${op.id}" resolves only when its card is attached and cannot be authored as an effect node`);
}
