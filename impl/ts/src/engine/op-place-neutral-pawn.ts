// Effect op place-neutral-pawn (ADR-0027): the named pawn enters its printed pawn space without control.
// Catalog: spec/engine/ops.json (place-neutral-pawn). Mirror: impl/go/internal/engine/op_place_neutral_pawn.go.
import {defineOp} from "./ops-define.ts";
import {placeNeutralPawn} from "./effects.ts"; // read only inside the resolver (cycle-safe)

export const op=defineOp({
  id:"place-neutral-pawn",status:"implemented",
  bindings:[{surface:"block",kind:"place-neutral-pawn",triggers:["inCybernet","underControl"]}],
  resolve:(ctx,e)=>placeNeutralPawn(ctx.state,ctx.data,ctx.coord!,e.block!.target),
});
