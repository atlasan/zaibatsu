// Effect op area-attack (ADR-0027): roll the source block's skulls once against every pawn on it.
// Catalog: spec/engine/ops.json (area-attack). Mirror: impl/go/internal/engine/op_area_attack.go.
import {defineOp,type TypedBlockEffect} from "./ops-define.ts";
import {resolveDeleteAreaAtCoord} from "./combat.ts";

function skullsFromEffect(effect:TypedBlockEffect):number{
  return Number.isInteger(effect.amount) && effect.amount!>0 ? effect.amount! : 1;
}

export const op=defineOp({
  id:"area-attack",status:"implemented",class:"primitive",suspends:"never",params:["amount","text"],
  bindings:[{surface:"block",kind:"area-attack",triggers:["inCybernet","underControl"]}],
  // T-DATA-006: search clause moved verbatim from the supportsSearchBlockEffect whitelist.
  eligible:({effect})=>effect.target===undefined && (effect.amount===undefined || Number.isInteger(effect.amount) && effect.amount>=0),
  resolve:(ctx,e)=>({kind:"area-attack",result:resolveDeleteAreaAtCoord(ctx.state,ctx.data,ctx.coord!,skullsFromEffect(e.block!))}),
});
