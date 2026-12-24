import type {Block,BlockEffect,GameState} from "../domain/types.ts";
import {markersRemaining} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";
import type {EngineEvent} from "./index.ts";
import {checkWin} from "./win.ts";

/** Freeside's printed under-control instruction only: exactly one additional control marker, with no target, scope, threshold or option (SR-BOARD-027). */
export function validateExtraControlMarker(block:Block):void {
 for(const trigger of ["inCybernet","underControl"] as const) {
  const e=block.effects?.[trigger];if(!e || typeof e==="string" || e.kind!=="place-additional-control-marker")continue;
  if(trigger!=="underControl" || e.amount!==1 || !!e.target || e.scope!==undefined || e.optional!==undefined || e.minimumControlledPawns!==undefined || e.markerThreshold!==undefined)throw new Error("an additional block control marker requires under-control timing and amount 1 without targets or options");
 }
}

/** Puts `amount` more of the controller's markers on the source block. The ordinary marker is already placed and victory checked, so a marker remains; extra markers count for victory and thresholds and return to their owner on takeover. */
export function placeAdditionalControlMarker(s:GameState,coord:Coord,e:Exclude<BlockEffect,string>,events:EngineEvent[]):void {
 const placed=s.cybernet.at(coord);
 if(!s.rulesVersion || !placed?.ownerId)throw new Error("an additional control marker requires a controlled source block");
 const owner=s.players.find(p=>p.id===placed.ownerId),amount=e.amount??0;
 if(!owner || markersRemaining(owner)<amount)throw new Error("no control marker remains for the additional block marker");
 placed.extraMarkers=(placed.extraMarkers??0)+amount;owner.controlMarkersPlaced+=amount;
 events.push({type:"control-marker-placed",playerId:owner.id,element:"block",elementId:`${coord.q},${coord.r}`,amount});
 checkWin(s);
}
