// Effect op discard-per-controlled-pawn (ADR-0027): every player discards one card per controlled pawn.
// Catalog: spec/engine/ops.json (discard-per-controlled-pawn). Mirror: impl/go/internal/engine/op_discard_per_controlled_pawn.go.
import {defineOp} from "./ops-define.ts";
import {beginBlockDiscards} from "./block-discards.ts";

export const op=defineOp({
  id:"discard-per-controlled-pawn",status:"implemented",class:"primitive",suspends:"batch",params:["text"],
  bindings:[{surface:"block",kind:"discard-per-controlled-pawn",triggers:["inCybernet","underControl"]}],
  // T-DATA-006: search clause moved verbatim from the supportsSearchBlockEffect whitelist (an empty target reads as absent in both mirrors; T-DATA-016).
  eligible:({effect})=>!effect.target && (effect.amount===undefined || effect.amount===0),
  resolve:(ctx)=>{beginBlockDiscards(ctx.state,ctx.data,ctx.coord!);return {kind:"pending-discard"};},
});
