// Effect op prevent-by-discarding-self (ADR-0027): the defending controller may discard this attachment to prevent its
// pawn's elimination (Dummy). Elimination-prevention kind discard-self; it opens and answers choice prevent-elimination
// (T-DATA-021).
// Catalog: spec/engine/ops.json (prevent-by-discarding-self). Mirror: impl/go/internal/engine/op_prevent_by_discarding_self.go.
import {defineOp,type OpChoiceOutcome,type OpContext,type OpEffect} from "./ops-define.ts";
import type {PendingChoice} from "../domain/types.ts";
import type {Action} from "./index.ts";
import {discardPawnAttachment} from "./attachment-slots.ts";
import {finalizePawnElimination} from "./combat.ts";
import {preventionCards,preventionResponses} from "./prevention.ts";

/**
 * Holds the pawn's cleanup and opens the prevent-elimination choice for its controller, offering every attached
 * prevention card. offerEliminationPrevention has already rejected the unresolved sacrifice and simultaneous-window
 * combinations and checked the controlling player.
 */
function openPreventElimination(ctx:OpContext,e:OpEffect):undefined {
  const s=ctx.state,p=e.prevention!;
  s.decisionSerial=(s.decisionSerial??0)+1;
  const id=`elimination:${s.turn}:${s.decisionSerial}`;
  s.pendingEliminations=[{id,pawnId:p.pawnId,playerId:ctx.actor,cause:p.cause}];
  s.pendingChoice={id,playerId:ctx.actor,kind:"prevent-elimination",effectId:id,pawnId:p.pawnId,cardId:ctx.sourceId,cardIds:[...p.cardIds]};
  return undefined;
}

/** Answers the open prevent-elimination choice: discard a chosen attached prevention card to prevent the elimination, or allow it and finish the pawn's cleanup. */
function resolvePreventElimination(ctx:OpContext,_e:OpEffect,choice:PendingChoice,action:Action):OpChoiceOutcome {
  const s=ctx.state,gd=ctx.data,events=ctx.events;
  if (action.coord || action.spaceId || action.cardIds?.length || action.targetId || action.targetIds?.length || action.path?.length || action.pawnId || action.extraSkulls || action.extraRollDice || action.joint || action.dir || action.rotation || action.movementIndex) throw new Error("prevention cannot include another payment, target or movement");
  const pawn=s.cybernet.pawnById(choice.pawnId);
  if (!pawn || pawn.ownerId!==choice.playerId) throw new Error("the threatened pawn is unavailable");
  if (action.optionId==="prevent") {
    if (!action.cardId || !preventionCards(s,gd,pawn.pawnId).includes(action.cardId)) throw new Error("choose an attached prevention card");
    const index=pawn.attachments!.findIndex(attachment=>attachment.cardId===action.cardId);
    discardPawnAttachment(s,gd,pawn,index,events);
    events.push({type:"elimination-prevented",pawnId:pawn.pawnId,playerId:choice.playerId,cardId:action.cardId});
  } else if (action.optionId==="allow") {
    if (action.cardId) throw new Error("allowing elimination does not also spend a prevention card");
    finalizePawnElimination(s,pawn.pawnId,gd,events);
  } else throw new Error("choose prevent or allow elimination");
  return {};
}

export const op=defineOp({
  id:"prevent-by-discarding-self",status:"implemented",class:"primitive",suspends:"pending-choice",params:[],
  bindings:[{surface:"elimination-prevention",kind:"discard-self",triggers:["on-elimination"]}],
  resolve:openPreventElimination,
  choices:{"prevent-elimination":{responses:(s,gd)=>preventionResponses(s,gd),resolve:resolvePreventElimination}},
});
