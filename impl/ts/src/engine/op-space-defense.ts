// Effect op space-defense (ADR-0027): printed defense dice on a space set the shielding of the named faces for a pawn
// occupying it. Space-modifier kind defense; it answers the defense-profile query (T-DATA-020).
// Catalog: spec/engine/ops.json (space-defense). Mirror: impl/go/internal/engine/op_space_defense.go.
import {UNANSWERED,defineOp,resolveQueryOp,type OpQuery,type OpQueryResult} from "./ops-define.ts";

/**
 * Applies the printed space faces after the pawn/armor profile: a printed face sets the shielding of the same face,
 * or is added when the profile lacks it; the profile is then sorted by face.
 */
function querySpaceDefense(q:OpQuery):OpQueryResult {
  if(q.name!=="defense-profile") return UNANSWERED;
  const dice=q.dice!;
  for(const printed of q.modifier.dice!) {const face=dice.find(d=>d.value===printed.value);if(face) face.shielded=printed.shielded;else dice.push({...printed});}
  dice.sort((a,b)=>a.value-b.value);
  return {answered:true,amount:0,dice};
}

export const op=defineOp({
  id:"space-defense",status:"implemented",class:"primitive",suspends:"never",params:["amount","dice"],
  bindings:[{surface:"space-modifier",kind:"defense",triggers:["continuous"]}],
  resolve:resolveQueryOp,
  query:querySpaceDefense,
});
