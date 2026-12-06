// Effect op place-pawn (ADR-0027): the named pawn enters the first open space under the actor's control.
// Catalog: spec/engine/ops.json (place-pawn). Mirror: impl/go/internal/engine/op_place_pawn.go.
import {defineOp,opTarget} from "./ops-define.ts";
import {placePawnEffect} from "./effects.ts"; // read only inside the resolver (cycle-safe)

export const op=defineOp({
  id:"place-pawn",status:"implemented",class:"primitive",suspends:"never",params:["target","text"],
  actorScoped:true,
  bindings:[
    {surface:"block",kind:"place-pawn",triggers:["inCybernet","underControl"]},
    {surface:"card",kind:"place-pawn",triggers:["on-play","begin-turn","end-turn","on-control","on-icebreak","continuous","on-attach"]},
  ],
  // Block: the placed block is uncontrolled (or absent) -> actor "" -> undefined, as before the registry.
  // Card: no caller coord -> undefined; an unknown player ("") already returned undefined inside placePawnEffect.
  resolve:(ctx,e)=>ctx.coord && ctx.actor ? placePawnEffect(ctx.state,ctx.data,ctx.actor,ctx.coord,opTarget(e)) : undefined,
});
