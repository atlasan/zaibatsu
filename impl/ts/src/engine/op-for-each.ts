// Effect op for-each (ADR-0027, T-DATA-013): a composer that resolves its `steps` child nodes once per actor its
// node `target` selects, rebinding only OpContext.actor and, per step, OpContext.address (surface, trigger, source,
// coordinate and event sink are unchanged):
//   - each-player: every player once, in s.players order;
//   - each-controlled-pawn: every player in s.players order, once per pawn they control (on the board or by a
//     control card in their control zone; controlledPawnCount).
// Steps must be actor-scoped (composerStepError); a step may suspend only on an effect choice, which asks the
// iteration's actor (a card's for-each only: on a block an effect choice asks the controller). Planning is atomic: the actors,
// every step's `when` and the reserve demand are all read from the state before anything changes, the summed
// demand of the steps that will run is checked with requireBonusReserve, and only then do the steps resolve,
// iteration by iteration. When one suspends, the remaining planned iterations are deferred on the effect continuation
// stack (T-DATA-024) and resolve, without re-planning, once the choice is answered. Its resolution lists the defined
// step resolutions in that order.
// Catalog: spec/engine/ops.json (for-each). Mirror: impl/go/internal/engine/op_for_each.go.
import {defineOp,type OpContext} from "./ops-define.ts";
import {composerSteps,nodeEffect,type EffectResolution} from "./effects.ts";
import {composerStepError,conditionHolds,registeredOp} from "./ops-registry.ts";
import {requireBonusReserve} from "./bonus-pool.ts";
import {controlledPawnCount} from "./block-discards.ts";
import {continuationDepth,resolveForEachFrom} from "./effect-continuation.ts";
import type {EffectIteration,GameState} from "../domain/types.ts";

/** The actor of each iteration a for-each selector picks, in order. Mirror: forEachActors in op_for_each.go. */
export function forEachActors(s:GameState,selector:string|undefined):string[]{
  if(selector==="each-player")return s.players.map(p=>p.id);
  if(selector==="each-controlled-pawn")return s.players.flatMap(p=>Array.from({length:controlledPawnCount(s,p.id)},()=>p.id));
  throw new Error(`composer "for-each" cannot iterate selector "${selector??""}"`);
}

export const op=defineOp({
  id:"for-each",status:"implemented",class:"composer",suspends:"never",params:["steps"],
  nodeParams:["steps"],selectors:["each-controlled-pawn","each-player"],
  bindings:[],
  resolve:(ctx,e)=>{
    if(!e.node)throw new Error(`composer "for-each" resolves only an effect node`);
    const self=registeredOp("for-each")!,steps=composerSteps(self,e.node),actors=forEachActors(ctx.state,e.node.target);
    const planned:EffectIteration[]=[];
    let demand=0;
    for(const actor of actors){
      const iteration:OpContext={...ctx,actor};
      for(const [i,step] of steps.entries()){
        const {op:child,effect}=nodeEffect(ctx.surface,step);
        const stepError=composerStepError(self,child);
        if(stepError)throw stepError;
        if(!conditionHolds(iteration,step))continue;
        if(child.demand)demand+=child.demand(ctx.state,effect);
        planned.push({actor,step:i});
      }
    }
    requireBonusReserve(ctx.state,demand);
    const out:EffectResolution[]=[];
    resolveForEachFrom(ctx,steps,planned,0,continuationDepth(ctx.state),out);
    return {kind:"for-each",steps:out};
  },
});
