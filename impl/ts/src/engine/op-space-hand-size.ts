// Effect op space-hand-size (ADR-0027): a signed hand-size amount applies to the controller of a pawn stopped on the
// space at recycling. Space-modifier kind hand-size; it answers the hand-size query (T-DATA-020).
// Catalog: spec/engine/ops.json (space-hand-size). Mirror: impl/go/internal/engine/op_space_hand_size.go.
import {UNANSWERED,defineOp,resolveQueryOp,type OpQuery,type OpQueryResult} from "./ops-define.ts";

/** Answers the space's signed hand-size amount; handSizeProfile validates the block first. */
function querySpaceHandSize(q:OpQuery):OpQueryResult {
  return q.name==="hand-size" ? {answered:true,amount:q.modifier.amount!} : UNANSWERED;
}

export const op=defineOp({
  id:"space-hand-size",status:"implemented",class:"primitive",suspends:"never",params:["amount"],
  bindings:[{surface:"space-modifier",kind:"hand-size",triggers:["continuous"]}],
  resolve:resolveQueryOp,
  query:querySpaceHandSize,
});
