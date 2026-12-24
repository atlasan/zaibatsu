// Effect op place-pawn (ADR-0027): the named pawn enters the first open space under the actor's control.
// Catalog: spec/engine/ops.json (place-pawn). Mirror: impl/go/internal/engine/op_place_pawn.go.
import {defineOp,opTarget} from "./ops-define.ts";
import {placePawnEffect} from "./effects.ts"; // read only inside the resolver (cycle-safe)
import {blockAttachmentSpaceId} from "./block-attachment-space.ts";

export const op=defineOp({
  id:"place-pawn",status:"implemented",class:"primitive",suspends:"never",params:["target","text"],
  actorScoped:true,
  bindings:[
    {surface:"block",kind:"place-pawn",triggers:["inCybernet","underControl"]},
    {surface:"card",kind:"place-pawn",triggers:["on-play","begin-turn","end-turn","on-control","on-icebreak","continuous","on-attach"]},
  ],
  // Block: the placed block is uncontrolled (or absent) -> actor "" -> undefined, as before the registry.
  // Card: no caller coord -> undefined; an unknown player ("") already returned undefined inside placePawnEffect.
  // A block attachment's on-attach placement uses the space the card adds (ADR-0035).
  resolve:(ctx,e)=>{
    if(!ctx.coord || !ctx.actor)return undefined;
    const sided=ctx.trigger==="on-attach" && ctx.state.cybernet.at(ctx.coord)?.attachments?.some(att=>att.cardId===ctx.sourceId && att.side!==undefined);
    return placePawnEffect(ctx.state,ctx.data,ctx.actor,ctx.coord,opTarget(e),sided?blockAttachmentSpaceId(ctx.sourceId):undefined);
  },
});
