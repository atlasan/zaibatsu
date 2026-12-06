// Effect op steal-random-card (ADR-0027): at turn beginning the source pawn's controller may steal one random hand
// card from another pawn's controller in the Cybernet, or decline (Gynoid). Pawn-phase kind steal-random-card; it
// opens and answers choice steal-card (T-DATA-018).
// Catalog: spec/engine/ops.json (steal-random-card). Mirror: impl/go/internal/engine/op_steal_random_card.go.
import {defineOp,type OpChoiceOutcome,type OpContext,type OpEffect} from "./ops-define.ts";
import type {PendingChoice} from "../domain/types.ts";
import type {Action} from "./index.ts";
import {openPhaseChoice} from "./phase-effects.ts";
import {pawnTheftResponses} from "./pawn-phase-effects.ts";
import {controllerHandRevealed} from "./player-view.ts";

/** Answers the open steal-card choice: decline, or take one seeded-random card from the chosen pawn's controller. Previews and a decline read no randomness. */
function resolveStealCard(ctx:OpContext,_e:OpEffect,choice:PendingChoice,a:Action):OpChoiceOutcome{
  const s=ctx.state,gd=ctx.data,events=ctx.events;
  if(a.cardId || a.cardIds?.length || a.targetIds?.length || a.coord || a.spaceId || a.path?.length || a.pawnId && a.pawnId!==choice.pawnId || (a.movementIndex??0)!==0 || (a.dir??0)!==0 || (a.rotation??0)!==0 || (a.extraSkulls??0)!==0 || (a.extraRollDice??0)!==0 || a.joint)throw new Error("a pawn theft cannot spend cards, move or change its source");
  if(!pawnTheftResponses(s,gd).some(r=>r.optionId===a.optionId && r.targetId===a.targetId))throw new Error("select a current pawn theft target or decline");
  if(a.optionId==="steal") {
    const target=s.cybernet.pawnById(a.targetId!)!,from=s.players.find(p=>p.id===target.ownerId)!,to=s.players.find(p=>p.id===choice.playerId)!;
    const at=s.rng.intn(from.hand.length),cardId=from.hand.splice(at,1)[0]!;to.hand.push(cardId);
    events.push({type:"card-stolen",playerId:to.id,pawnId:choice.pawnId,element:"pawn",elementId:target.pawnId,fromOwnerId:from.id,toOwnerId:to.id,cardId,...(controllerHandRevealed(s,gd,from.id)||controllerHandRevealed(s,gd,to.id)?{cardRevealed:true}:{})});
  }
  return {};
}

export const op=defineOp({
  id:"steal-random-card",status:"implemented",class:"primitive",suspends:"pending-choice",params:["amount","optional","scope","target"],
  bindings:[{surface:"pawn-phase",kind:"steal-random-card",triggers:["begin-turn"]}],
  resolve:(ctx,e)=>{openPhaseChoice(ctx,e,"steal-card");return undefined;},
  choices:{"steal-card":{responses:(s,gd)=>pawnTheftResponses(s,gd),resolve:resolveStealCard}},
});
