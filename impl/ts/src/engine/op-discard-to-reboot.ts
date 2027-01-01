// Effect op discard-to-reboot (ADR-0027): at the beginning of their turn the holder of the source control card may
// discard one hand card to Reboot an eliminated pawn they control, or declines (Maas Biolabs, SH-BOARD-004).
// Catalog: spec/engine/ops.json (discard-to-reboot). Mirror: impl/go/internal/engine/op_discard_to_reboot.go.
import {defineOp,type OpChoiceOutcome,type OpContext,type OpEffect} from "./ops-define.ts";
import {playerById,type GameData,type GameState,type PendingChoice} from "../domain/types.ts";
import type {Action} from "./index.ts";
import {discardChosen,openPhaseChoice} from "./phase-effects.ts";
import {reboot} from "./abilities.ts";
import {findAbility} from "./combat.ts";
import {rebootDestinations} from "./reboot-destinations.ts";

/** Decline, then one response per distinct hand card, eliminated pawn and destination. */
function responses(s:GameState,gd:GameData):Action[] {
 const choice=s.pendingChoice,player=playerById(s,choice?.playerId??"");
 if(choice?.kind!=="discard-to-reboot" || !player)return [];
 const base={type:"resolve-choice" as const,choiceId:choice.id,playerId:player.id},out:Action[]=[{...base,optionId:"skip"}];
 for(const pawnId of s.eliminated) {
  const pawn=gd.pawns.find(p=>p.id===pawnId);
  if(!pawn || !findAbility(pawn,"reboot") || !(s.controlCards??[]).some(c=>c.subject.kind==="pawn" && c.subject.id===pawnId && c.ownerId===player.id))continue;
  for(const at of rebootDestinations(s,gd,player.id,pawnId))for(const cardId of [...new Set(player.hand)].sort())out.push({...base,optionId:"discard",cardId,pawnId,coord:at.coord,spaceId:at.spaceId});
 }
 return out;
}
function resolve(ctx:OpContext,_e:OpEffect,choice:PendingChoice,a:Action):OpChoiceOutcome {
 const match=responses(ctx.state,ctx.data).some(r=>r.optionId===a.optionId && r.cardId===a.cardId && r.pawnId===a.pawnId && r.spaceId===a.spaceId && r.coord?.q===a.coord?.q && r.coord?.r===a.coord?.r);
 if(!match)throw new Error("discard one hand card to Reboot an eliminated pawn, or decline");
 if(a.optionId==="skip")return {};
 discardChosen(ctx.state,choice.playerId,[a.cardId!],1,ctx.events);
 reboot(ctx.state,ctx.data,a.pawnId!,choice.playerId,{coord:a.coord!,spaceId:a.spaceId!});
 return {};
}

export const op=defineOp({
  id:"discard-to-reboot",status:"implemented",class:"primitive",suspends:"pending-choice",params:["optional"],
  bindings:[{surface:"control-card-phase",kind:"discard-to-reboot",triggers:["begin-turn"]}],
  resolve:(ctx,e)=>{openPhaseChoice(ctx,e,"discard-to-reboot");return undefined;},
  choices:{"discard-to-reboot":{responses,resolve}},
});
