// Effect op place-neutral-pawn (ADR-0027): the named pawn enters its printed pawn space without control.
// Catalog: spec/engine/ops.json (place-neutral-pawn). Mirror: impl/go/internal/engine/op_place_neutral_pawn.go.
import {defineOp} from "./ops-define.ts";
import {placeNeutralPawn} from "./effects.ts"; // read only inside the resolver (cycle-safe)

export const op=defineOp({
  id:"place-neutral-pawn",status:"implemented",class:"primitive",suspends:"never",params:["target","text"],
  bindings:[{surface:"block",kind:"place-neutral-pawn",triggers:["inCybernet","underControl"]}],
  // T-DATA-006: search clause moved verbatim from the supportsSearchBlockEffect whitelist: the target
  // names exactly one printed pawn space on the block (an empty target reads as absent in both mirrors; T-DATA-016).
  eligible:({block,effect})=>!!effect.target && (effect.amount===undefined || effect.amount===0) && block.spaces?.filter(space=>space.type==="pawn" && space.pawnId===effect.target).length===1,
  resolve:(ctx,e)=>placeNeutralPawn(ctx.state,ctx.data,ctx.coord!,e.block!.target),
});
