// Effect op eliminate-pawns (ADR-0027): every pawn with an attached card is eliminated (Hot-Zone).
// Catalog: spec/engine/ops.json (eliminate-pawns). Mirror: impl/go/internal/engine/op_eliminate_pawns.go.
import {defineOp} from "./ops-define.ts";
import {boardEffectMatches,eliminateTogether,pawnsMatching} from "./board-effects.ts";

export const op=defineOp({
  id:"eliminate-pawns",status:"implemented",class:"primitive",suspends:"never",params:["scope","text"],
  bindings:[{surface:"block",kind:"eliminate-pawns",triggers:["inCybernet"]}],
  eligible:({block,effect})=>boardEffectMatches(block,effect,"inCybernet"),
  resolve:(ctx,e)=>{
    eliminateTogether(ctx,pawnsMatching(ctx.state,ctx.data,{scope:e.block!.scope!}).map(p=>p.pawnId));
    return {kind:"eliminate-pawns"};
  },
});
