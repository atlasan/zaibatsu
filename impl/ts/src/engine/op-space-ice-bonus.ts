// Effect op space-ice-bonus (ADR-0027): an ICE amount on a space changes the effective ICE dice an Icebreaker attempt
// faces (a target pawn's on its own space; a block's on the attacking pawn's space). Space-modifier kind ice; it
// answers the ice-dice query (T-DATA-020).
// Catalog: spec/engine/ops.json (space-ice-bonus). Mirror: impl/go/internal/engine/op_space_ice_bonus.go.
import {UNANSWERED,defineOp,resolveQueryOp,type OpQuery,type OpQueryResult} from "./ops-define.ts";

/** Answers the ICE dice change the space gives the Icebreaker target. */
function querySpaceIceBonus(q:OpQuery):OpQueryResult {
  return q.name==="ice-dice" ? {answered:true,amount:q.modifier.amount ?? 0} : UNANSWERED;
}

export const op=defineOp({
  id:"space-ice-bonus",status:"implemented",class:"primitive",suspends:"never",params:["amount"],
  bindings:[{surface:"space-modifier",kind:"ice",triggers:["continuous"]}],
  resolve:resolveQueryOp,
  query:querySpaceIceBonus,
});
