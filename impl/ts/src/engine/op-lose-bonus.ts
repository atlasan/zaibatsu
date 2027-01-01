// Effect op lose-bonus (ADR-0027): every player loses `amount` free counters; a collected threat token returns to its pile (Reset).
// Catalog: spec/engine/ops.json (lose-bonus). Mirror: impl/go/internal/engine/op_lose_bonus.go.
import {defineOp} from "./ops-define.ts";
import {boardEffectMatches,fromActivePlayer,loseCounters} from "./board-effects.ts";

export const op=defineOp({
  id:"lose-bonus",status:"implemented",class:"primitive",suspends:"never",params:["amount","scope","text"],
  bindings:[{surface:"block",kind:"lose-bonus",triggers:["inCybernet"]}],
  eligible:({block,effect})=>boardEffectMatches(block,effect,"inCybernet"),
  resolve:(ctx,e)=>{
    for(const p of fromActivePlayer(ctx.state)){
      const lost=loseCounters(ctx.state,p.id,e.block!.amount!);
      if(lost)ctx.events.push({type:"bonus-withdrawn",playerId:p.id,amount:lost,element:"block",elementId:ctx.sourceId});
    }
    return {kind:"lose-bonus"};
  },
});
