// Effect op place-on-control-card (ADR-0027): gaining control of the pawn places its printed number of control
// markers on its physical control card, counting toward victory (Idoru one, Deviser C two). Control-marker kind place-on-control-card (T-DATA-022).
// Catalog: spec/engine/ops.json (place-on-control-card). Mirror: impl/go/internal/engine/op_place_on_control_card.go.
import {defineOp,type OpContext,type OpEffect} from "./ops-define.ts";
import {playerById} from "../domain/types.ts";
import {checkWin} from "./win.ts";

/**
 * Allocates the printed markers, or all that remain, of the new controller's markers to the pawn's control card and declares victory when that was the
 * player's last marker. gainPawnControl has already checked the single control card, the zone synchronization, the
 * previous allocation and the controller's marker supply, and changed control.
 */
function placeOnControlCard(ctx:OpContext,e:OpEffect):undefined {
  const s=ctx.state,{cardId,effect}=e.controlMarker!,player=playerById(s,ctx.actor)!,amount=Math.min(effect.amount,player.controlMarkersTotal-player.controlMarkersPlaced);
  (s.controlCardMarkers??=[]).push({playerId:ctx.actor,cardId,amount});
  player.controlMarkersPlaced+=amount;
  ctx.events.push({type:"control-marker-placed",playerId:ctx.actor,cardId,element:"control-card",elementId:cardId,...(amount>1?{amount}:{})});
  checkWin(s);
  return undefined;
}

export const op=defineOp({
  id:"place-on-control-card",status:"implemented",class:"primitive",suspends:"never",params:["amount"],
  bindings:[{surface:"control-marker",kind:"place-on-control-card",triggers:["on-control"]}],
  resolve:placeOnControlCard,
});
