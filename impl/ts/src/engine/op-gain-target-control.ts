// Effect op gain-target-control (ADR-0027): attaching the card discards every attachment of the target pawn,
// including itself, and transfers the pawn's control to the attaching player (Virus). Card-attach kind
// gain-target-control (T-DATA-023). It is also bound on the card surface, where it resolves nothing: the effect takes
// place only when the card is attached. Catalog: spec/engine/ops.json (gain-target-control).
// Mirror: impl/go/internal/engine/op_gain_target_control.go.
import {defineOp,type OpContext,type OpEffect} from "./ops-define.ts";
import {discardAttachments} from "./attach.ts";
import {gainPawnControl} from "./control-markers.ts";

/**
 * Journals and discards every attachment of the target pawn (the card just attached included, refunding paid counters
 * to the pawn's current owner), then the attaching player gains control of the pawn (gainPawnControl, the
 * control-marker shell). The attach path has already checked and paid for the attachment. On the card surface (no
 * cardAttach) it resolves nothing, as the delegated card binding did before T-DATA-023.
 */
function gainTargetControl(ctx:OpContext,e:OpEffect):undefined {
  if(!e.cardAttach) return undefined;
  const s=ctx.state,tgt=s.cybernet.pawnById(e.cardAttach.pawnId)!;
  for(const attached of tgt.attachments??[]) ctx.events.push({type:"card-discarded",cardId:attached.cardId});
  discardAttachments(s,tgt);gainPawnControl(s,ctx.data,tgt.pawnId,ctx.actor,ctx.events);
  return undefined;
}

export const op=defineOp({
  id:"gain-target-control",status:"implemented",class:"primitive",suspends:"never",params:["text"],
  bindings:[{surface:"card",kind:"gain-target-control",triggers:["on-attach"]},{surface:"card-attach",kind:"gain-target-control",triggers:["on-attach"]}],
  resolve:gainTargetControl,
});
