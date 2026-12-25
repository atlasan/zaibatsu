// Effect op gain-bonus (ADR-0027): the playing player takes `amount` counters (default 1) from the physical reserve.
// Catalog: spec/engine/ops.json (gain-bonus). Mirror: impl/go/internal/engine/op_gain_bonus.go.
import {defineOp} from "./ops-define.ts";
import {grantBonusCounters} from "./bonus-pool.ts";
import {playerById,type CardEffect} from "../domain/types.ts";

function amountFromCardEffect(effect:CardEffect):number{
  return Number.isInteger(effect.amount) && effect.amount!>0 ? effect.amount! : 1;
}

export const op=defineOp({
  id:"gain-bonus",status:"implemented",class:"primitive",suspends:"never",params:["amount","text"],
  actorScoped:true,
  bindings:[{surface:"card",kind:"gain-bonus",triggers:["on-play","begin-turn","end-turn","on-control","on-icebreak","continuous","on-attach"]}],
  // T-DATA-013: the counters the award asks for (a short reserve gives what it holds; ADR-0042).
  demand:(_s,e)=>amountFromCardEffect(e.card!),
  resolve:(ctx,e)=>{
    const s=ctx.state,playerId=ctx.actor;
    if(!playerById(s,playerId))return undefined;
    const amount=grantBonusCounters(s,playerId,amountFromCardEffect(e.card!));
    return {kind:"gain-bonus",playerId,amount};
  },
});
