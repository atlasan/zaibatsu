// Effect op attack-chosen-block (ADR-0027): the controller chooses one placed block; the attachment carrying this
// phase effect is discarded, then one seeded roll of `amount` skulls applies to every pawn on that block (Rods from
// God, beginning of the turn, SR-CARD-024; area attacks, rulebook p.23). Attach-phase kind attack-chosen-block; it
// opens the attack-block choice, answered with one placed block.
// Catalog: spec/engine/ops.json (attack-chosen-block). Mirror: impl/go/internal/engine/op_attack_chosen_block.go.
import {defineOp,type OpChoiceOutcome,type OpContext,type OpEffect} from "./ops-define.ts";
import type {GameState,PendingChoice} from "../domain/types.ts";
import type {Action} from "./index.ts";
import {discardSource,openPhaseChoice} from "./phase-effects.ts";
import {withAttackCredit} from "./missions.ts";
import {phaseAreaAttack} from "./op-attack-cybernet.ts";

/** One attack per placed block, in board order. */
function attackBlockResponses(s:GameState):Action[]{
  const choice=s.pendingChoice!;
  return s.cybernet.blocks.map(placed=>({type:"resolve-choice",playerId:choice.playerId,choiceId:choice.id,optionId:"attack",coord:{...placed.coord}}));
}

function resolveAttackBlock(ctx:OpContext,e:OpEffect,_choice:PendingChoice,a:Action):OpChoiceOutcome{
  if(a.optionId!=="attack" || !a.coord || a.spaceId || a.cardIds?.length)throw new Error("choose one placed block to attack");
  if(!ctx.state.cybernet.at(a.coord))throw new Error(`no block is placed at ${a.coord.q},${a.coord.r}`);
  discardSource(ctx.state,ctx.data,e.phase!,ctx.events);
  const cardId=e.phase!.cardId,coord=a.coord;
  withAttackCredit(ctx.state,ctx.data,{playerId:ctx.actor,pawnIds:[]},()=>phaseAreaAttack(ctx,cardId,e.phase!.amount!,coord,false,ctx.data.cards.find(c=>c.id===cardId)?.class));
  return {};
}

export const op=defineOp({
  id:"attack-chosen-block",status:"implemented",class:"primitive",suspends:"pending-choice",params:["amount"],
  bindings:[{surface:"attach-phase",kind:"attack-chosen-block",triggers:["begin-turn"]}],
  resolve:(ctx,e)=>{openPhaseChoice(ctx,e,"attack-block");return undefined;},
  // responses is wrapped: an op module never reads an imported value at module top level (ADR-0027).
  choices:{"attack-block":{responses:(s)=>attackBlockResponses(s),resolve:resolveAttackBlock}},
});
