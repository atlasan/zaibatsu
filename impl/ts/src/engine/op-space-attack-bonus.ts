// Effect op space-attack-bonus (ADR-0027): an attack amount on a space adds skulls to attacks by a pawn occupying it.
// Space-modifier kind attack; it answers the attack-skulls query (T-DATA-020).
// Catalog: spec/engine/ops.json (space-attack-bonus). Mirror: impl/go/internal/engine/op_space_attack_bonus.go.
import {UNANSWERED,defineOp,resolveQueryOp,type OpQuery,type OpQueryResult} from "./ops-define.ts";

/** Answers the skulls the space adds to the occupying pawn's attack. */
function querySpaceAttackBonus(q:OpQuery):OpQueryResult {
  return q.name==="attack-skulls" ? {answered:true,amount:q.modifier.amount ?? 0} : UNANSWERED;
}

export const op=defineOp({
  id:"space-attack-bonus",status:"implemented",class:"primitive",suspends:"never",params:["amount"],
  bindings:[{surface:"space-modifier",kind:"attack",triggers:["continuous"]}],
  resolve:resolveQueryOp,
  query:querySpaceAttackBonus,
});
