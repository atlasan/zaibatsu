// Effect op place-controlled-pawn (ADR-0027): the named pawn enters its printed space under the block controller.
// Catalog: spec/engine/ops.json (place-controlled-pawn). Mirror: impl/go/internal/engine/op_place_controlled_pawn.go.
import {defineOp} from "./ops-define.ts";
import {placeControlledPawn} from "./controlled-placement.ts";

export const op=defineOp({
  id:"place-controlled-pawn",status:"implemented",class:"primitive",suspends:"never",params:["target","text"],validatesNodes:true,
  bindings:[{surface:"block",kind:"place-controlled-pawn",triggers:["underControl"]}],
  resolve:(ctx,e)=>({kind:"place-pawn",pawn:placeControlledPawn(ctx.state,ctx.data,ctx.coord!,e.block!.target,ctx.events)}),
});
