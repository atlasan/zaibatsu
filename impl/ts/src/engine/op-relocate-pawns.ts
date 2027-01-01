// Effect op relocate-pawns (ADR-0027): every pawn of class `target` moves to this block (SRONA Corp).
// Catalog: spec/engine/ops.json (relocate-pawns). Mirror: impl/go/internal/engine/op_relocate_pawns.go.
import {defineOp} from "./ops-define.ts";
import {boardEffectMatches,relocateToBlock} from "./board-effects.ts";

export const op=defineOp({
  id:"relocate-pawns",status:"implemented",class:"primitive",suspends:"never",params:["target","text"],
  bindings:[{surface:"block",kind:"relocate-pawns",triggers:["inCybernet"]}],
  eligible:({block,effect})=>boardEffectMatches(block,effect,"inCybernet"),
  resolve:(ctx,e)=>{relocateToBlock(ctx,e.block!.target!);return {kind:"relocate-pawns"};},
});
