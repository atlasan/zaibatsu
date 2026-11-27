// Effect op discard-per-controlled-pawn (ADR-0027): every player discards one card per controlled pawn.
// Catalog: spec/engine/ops.json (discard-per-controlled-pawn). Mirror: impl/go/internal/engine/op_discard_per_controlled_pawn.go.
import {defineOp} from "./ops-define.ts";
import {beginBlockDiscards} from "./block-discards.ts";

export const op=defineOp({
  id:"discard-per-controlled-pawn",status:"implemented",
  bindings:[{surface:"block",kind:"discard-per-controlled-pawn",triggers:["inCybernet","underControl"]}],
  resolve:(ctx)=>{beginBlockDiscards(ctx.state,ctx.data,ctx.coord!);return {kind:"pending-discard"};},
});
