// Effect op ban-target-add-ons (ADR-0032): attaching the card discards every attachment of the target pawn, the card
// itself included, refunding paid counters, and bars that pawn from attaching Add-on cards while it stays on the board
// (Spammer, SR-CARD-016). Card-attach kind ban-target-add-ons; on the card surface it resolves nothing.
// Catalog: spec/engine/ops.json (ban-target-add-ons). Mirror: impl/go/internal/engine/op_ban_target_add_ons.go.
import {defineOp} from "./ops-define.ts";
import {discardAttachments} from "./attach.ts";

export const op=defineOp({
  id:"ban-target-add-ons",status:"implemented",class:"primitive",suspends:"never",params:["text"],
  bindings:[{surface:"card",kind:"ban-target-add-ons",triggers:["on-attach"]},{surface:"card-attach",kind:"ban-target-add-ons",triggers:["on-attach"]}],
  resolve:(ctx,e)=>{
    if(!e.cardAttach) return undefined;
    const tgt=ctx.state.cybernet.pawnById(e.cardAttach.pawnId)!;
    for(const attached of tgt.attachments??[]) ctx.events.push({type:"card-discarded",cardId:attached.cardId});
    discardAttachments(ctx.state,tgt);tgt.addOnsBanned=true;
    return undefined;
  },
});
