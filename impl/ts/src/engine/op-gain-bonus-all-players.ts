// Effect op gain-bonus-all-players (ADR-0027): every player takes counters from the physical reserve.
// Catalog: spec/engine/ops.json (gain-bonus-all-players). Mirror: impl/go/internal/engine/op_gain_bonus_all_players.go.
import {defineOp} from "./ops-define.ts";
import {grantBonusCounters,requireBonusReserve} from "./bonus-pool.ts";

export const op=defineOp({
  id:"gain-bonus-all-players",status:"implemented",class:"primitive",suspends:"never",params:["amount","text"],
  bindings:[{surface:"block",kind:"gain-bonus-all-players",triggers:["inCybernet"]}],
  // T-DATA-006: search clause moved verbatim from the supportsSearchBlockEffect whitelist (TS presence semantics kept; T-DATA-016).
  eligible:({effect})=>Number.isInteger(effect.amount) && effect.amount!>=1 && effect.target===undefined,
  // T-DATA-006: every player takes amount counters (moved from bonusPlacementError).
  demand:(s,effect)=>s.players.length*effect.amount!,
  resolve:(ctx,e)=>{
    const s=ctx.state,effect=e.block!;
    if(!Number.isInteger(effect.amount) || effect.amount!<1 || effect.target!==undefined)throw new Error("unsupported all-player bonus award descriptor");
    requireBonusReserve(s,s.players.length*effect.amount!);for(const p of s.players)grantBonusCounters(s,p.id,effect.amount!);return {kind:"gain-bonus-all-players",playerIds:s.players.map(p=>p.id),amount:effect.amount!};
  },
});
