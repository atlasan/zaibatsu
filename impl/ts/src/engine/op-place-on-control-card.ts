// Effect op place-on-control-card (ADR-0027): gaining control of the pawn places one control marker on its physical
// control card, counting toward victory (Idoru). Control-marker kind place-on-control-card (T-DATA-022).
// Catalog: spec/engine/ops.json (place-on-control-card). Mirror: impl/go/internal/engine/op_place_on_control_card.go.
import {defineOp,type OpContext,type OpEffect} from "./ops-define.ts";
import {playerById} from "../domain/types.ts";
import {checkWin} from "./win.ts";

/**
 * Allocates one of the new controller's markers to the pawn's control card and declares victory when it was that
 * player's last marker. gainPawnControl has already checked the single control card, the zone synchronization, the
 * previous allocation and the controller's marker supply, and changed control.
 */
function placeOnControlCard(ctx:OpContext,e:OpEffect):undefined {
  const s=ctx.state,cardId=e.controlMarker!.cardId;
  (s.controlCardMarkers??=[]).push({playerId:ctx.actor,cardId,amount:1});
  playerById(s,ctx.actor)!.controlMarkersPlaced++;
  ctx.events.push({type:"control-marker-placed",playerId:ctx.actor,cardId,element:"control-card",elementId:cardId});
  checkWin(s);
  return undefined;
}

export const op=defineOp({
  id:"place-on-control-card",status:"implemented",class:"primitive",suspends:"never",params:["amount"],
  bindings:[{surface:"control-marker",kind:"place-on-control-card",triggers:["on-control"]}],
  resolve:placeOnControlCard,
});
