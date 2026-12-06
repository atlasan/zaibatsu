// Effect op discard-or-sacrifice (ADR-0027): the controller discards one physical hand card or sacrifices the pawn
// (Toxin); an empty hand must sacrifice. Attach-phase kind discard-or-sacrifice; it opens the choice of the same
// kind (T-DATA-017).
// Catalog: spec/engine/ops.json (discard-or-sacrifice). Mirror: impl/go/internal/engine/op_discard_or_sacrifice.go.
import {defineOp} from "./ops-define.ts";
import {discardChosen,openPhaseChoice,sacrifice} from "./phase-effects.ts";

export const op=defineOp({
  id:"discard-or-sacrifice",status:"implemented",class:"primitive",suspends:"pending-choice",params:[],
  bindings:[{surface:"attach-phase",kind:"discard-or-sacrifice",triggers:["begin-turn","end-action"]}],
  resolve:(ctx,e)=>{openPhaseChoice(ctx,e,"discard-or-sacrifice");return undefined;},
  choices:{"discard-or-sacrifice":{resolve:(ctx,_e,choice,a)=>{
    if (a.coord || a.spaceId) throw new Error("discard or sacrifice cannot also relocate a pawn");
    if (a.optionId === "discard") discardChosen(ctx.state,choice.playerId,a.cardIds??[],1,ctx.events);
    else if (a.optionId === "sacrifice") {
      if (a.cardIds?.length) throw new Error("sacrifice cannot also discard hand cards");
      sacrifice(ctx.state,ctx.data,choice.pawnId,ctx.events);
    } else throw new Error("choose discard or sacrifice");
    return {};
  }}},
});
