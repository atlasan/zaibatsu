// Effect op discard-cards (ADR-0027): the controller chooses and discards exactly `amount` physical hand cards
// (Insider Trading). A smaller hand discards every card it holds (ADR-0030). Attach-phase kind discard-cards; it opens the choice of the same kind (T-DATA-017).
// Catalog: spec/engine/ops.json (discard-cards). Mirror: impl/go/internal/engine/op_discard_cards.go.
import {defineOp} from "./ops-define.ts";
import {discardChosen,openPhaseChoice} from "./phase-effects.ts";

export const op=defineOp({
  id:"discard-cards",status:"implemented",class:"primitive",suspends:"pending-choice",params:["amount"],
  bindings:[{surface:"attach-phase",kind:"discard-cards",triggers:["begin-turn","end-action"]}],
  resolve:(ctx,e)=>{
    openPhaseChoice(ctx,e,"discard-cards");
    ctx.state.pendingChoice!.amount=Math.min(e.phase!.amount!,ctx.state.players.find(p=>p.id===ctx.actor)!.hand.length);
    return undefined;
  },
  choices:{"discard-cards":{resolve:(ctx,_e,choice,a)=>{
    if (a.optionId !== "discard" || a.coord || a.spaceId) throw new Error("choose the required hand cards to discard");
    discardChosen(ctx.state,choice.playerId,a.cardIds??[],choice.amount!,ctx.events);
    return {};
  }}},
});
