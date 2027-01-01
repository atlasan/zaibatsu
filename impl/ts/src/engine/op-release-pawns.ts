// Effect op release-pawns (ADR-0027): pawns with an ICE value leave player control (Synthetic Sunrise).
// Catalog: spec/engine/ops.json (release-pawns). Mirror: impl/go/internal/engine/op_release_pawns.go.
import {defineOp} from "./ops-define.ts";
import {boardEffectMatches,pawnsMatching,releasePawn} from "./board-effects.ts";

export const op=defineOp({
  id:"release-pawns",status:"implemented",class:"primitive",suspends:"never",params:["scope","text"],
  bindings:[{surface:"block",kind:"release-pawns",triggers:["inCybernet"]}],
  eligible:({block,effect})=>boardEffectMatches(block,effect,"inCybernet"),
  resolve:(ctx,e)=>{
    for(const pawn of pawnsMatching(ctx.state,ctx.data,{scope:e.block!.scope!}))releasePawn(ctx,pawn);
    return {kind:"release-pawns"};
  },
});
