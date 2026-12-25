// Effect op gain-bonus-all-players (ADR-0027): every player takes counters from the physical reserve.
// Catalog: spec/engine/ops.json (gain-bonus-all-players). Mirror: impl/go/internal/engine/op_gain_bonus_all_players.go.
import {defineOp} from "./ops-define.ts";
import {grantBonusCounters} from "./bonus-pool.ts";

export const op=defineOp({
  id:"gain-bonus-all-players",status:"implemented",class:"primitive",suspends:"never",params:["amount","text"],
  bindings:[{surface:"block",kind:"gain-bonus-all-players",triggers:["inCybernet"]}],
  // T-DATA-006: search clause moved verbatim from the supportsSearchBlockEffect whitelist (an empty target reads as absent in both mirrors; T-DATA-016).
  eligible:({effect})=>Number.isInteger(effect.amount) && effect.amount!>=1 && !effect.target,
  // T-DATA-006: every player takes amount counters (moved from bonusPlacementError).
  demand:(s,e)=>s.players.length*e.block!.amount!,
  resolve:(ctx,e)=>{
    const s=ctx.state,effect=e.block!;
    if(!Number.isInteger(effect.amount) || effect.amount!<1 || !!effect.target)throw new Error("unsupported all-player bonus award descriptor");
    // From the active player in turn order, each player takes the full amount while the reserve lasts (ADR-0042).
    const order=s.players.map((_,i)=>s.players[(s.currentPlayer+i)%s.players.length]!);
    for(const p of order)grantBonusCounters(s,p.id,effect.amount!);return {kind:"gain-bonus-all-players",playerIds:order.map(p=>p.id),amount:effect.amount!};
  },
});
