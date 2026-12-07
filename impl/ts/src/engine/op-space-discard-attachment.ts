// Effect op space-discard-attachment (ADR-0027): a pawn stopping on the space may discard one of its attachments of
// the authored card type, or decline (Antro). Space-effect kind discard-attachment; it opens and answers choice
// space-discard (T-DATA-019).
// Catalog: spec/engine/ops.json (space-discard-attachment). Mirror: impl/go/internal/engine/op_space_discard_attachment.go.
import {defineOp,type OpChoiceOutcome,type OpContext,type OpEffect} from "./ops-define.ts";
import type {PendingChoice} from "../domain/types.ts";
import type {Action} from "./index.ts";
import {discardPawnAttachment} from "./attachment-slots.ts";
import {spaceEffectResponses} from "./space-effects.ts";

/**
 * Opens the space-discard choice for the stopping pawn's controller, then lists its responses so invalid physical
 * identities reject within the atomic command boundary.
 */
function openSpaceDiscard(ctx:OpContext,e:OpEffect):undefined {
  const s=ctx.state,stop=e.space!;
  s.decisionSerial=(s.decisionSerial??0)+1;const id=`space-${s.decisionSerial}`;
  s.pendingChoice={id,playerId:ctx.actor,kind:"space-discard",effectId:id,pawnId:stop.pawnId,cardId:"",blockId:ctx.sourceId,spaceId:stop.spaceId,reference:{...ctx.coord!}};
  spaceEffectResponses(s,ctx.data);
  return undefined;
}

/** Answers the open space-discard choice: decline, or discard the chosen physical attachment (with the cards in its granted slots) from the chosen pawn. */
function resolveSpaceDiscard(ctx:OpContext,_e:OpEffect,_choice:PendingChoice,a:Action):OpChoiceOutcome {
  const s=ctx.state,gd=ctx.data,events=ctx.events;
  if(a.cardId || a.cardIds?.length || a.pawnId || a.targetIds?.length || a.coord || a.spaceId || a.path?.length || a.slotRef || a.joint || a.movementIndex || a.dir || a.rotation || a.extraSkulls || a.extraRollDice) throw new Error("choose only the current optional space response");
  const response=spaceEffectResponses(s,gd).find(r=>r.optionId===a.optionId && r.targetId===(a.targetId||undefined) && r.attachmentId===(a.attachmentId||undefined));if(!response) throw new Error("choose a current physical attachment or decline the space effect");
  if(response.optionId==="discard") {const target=s.cybernet.pawnById(response.targetId!)!,index=target.attachments!.findIndex(att=>att.instanceId===response.attachmentId);discardPawnAttachment(s,gd,target,index,events);}
  return {};
}

export const op=defineOp({
  id:"space-discard-attachment",status:"implemented",class:"primitive",suspends:"pending-choice",params:["cardType","optional","scope"],
  bindings:[{surface:"space-effect",kind:"discard-attachment",triggers:["on-stop"]}],
  resolve:openSpaceDiscard,
  choices:{"space-discard":{responses:(s,gd)=>spaceEffectResponses(s,gd),resolve:resolveSpaceDiscard}},
});
