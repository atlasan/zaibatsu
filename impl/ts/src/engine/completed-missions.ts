// Completed Mission cards in front of their owners (Shadowraiders rulebook pp.5, 19): the control markers they hold,
// and the NORAD instruction that moves one. Mirror: impl/go/internal/engine/completed_missions.go.
import {playerById,type CompletedMission,type GameData,type GameState} from "../domain/types.ts";
import type {Action,EngineEvent} from "./index.ts";
import type {OpContext} from "./ops-define.ts";
import {returnMarkers} from "./teams.ts";
import {checkWin} from "./win.ts";

/** Places up to amount of the player's remaining control markers on a mission and returns how many it placed. */
function placeMarkers(s:GameState,mission:CompletedMission,amount:number,events:EngineEvent[]):number{
  const p=playerById(s,mission.ownerId)!,placed=Math.min(amount,p.controlMarkersTotal-p.controlMarkersPlaced);
  p.controlMarkersPlaced+=placed;mission.markers=placed;
  if(placed)events.push({type:"control-marker-placed",playerId:p.id,cardId:mission.cardId,element:"mission",elementId:mission.cardId,amount:placed});
  return placed;
}

/** Puts a completed mission in front of its player with one marker per medal earned (p.19). */
export function completeMission(s:GameState,playerId:string,cardId:string,medals:number,events:EngineEvent[]):void{
  if(!playerById(s,playerId))throw new Error("a completed mission needs a player");
  const mission:CompletedMission={cardId,ownerId:playerId,markers:0};
  (s.completedMissions??=[]).push(mission);
  events.push({type:"mission-completed",playerId,cardId,...(medals?{amount:medals}:{})});
  placeMarkers(s,mission,medals,events);checkWin(s);
}

/** Opens the controller's choice of another player's completed mission; without one the effect does nothing. */
export function beginTakeMission(ctx:OpContext):void{
  const s=ctx.state;
  if(!playerById(s,ctx.actor))throw new Error("taking a mission requires a controlled source block");
  if(!(s.completedMissions??[]).some(m=>m.ownerId!==ctx.actor))return;
  if(s.pendingChoice || s.pendingAttack || s.pendingThreats || s.pendingEliminations?.length)throw new Error("finish pending resolution before taking a mission");
  s.decisionSerial=(s.decisionSerial??0)+1;const id=`take-mission-${s.decisionSerial}`;
  s.pendingChoice={id,playerId:ctx.actor,kind:"take-mission",effectId:id,pawnId:"",cardId:"",blockId:ctx.sourceId,reference:{...ctx.coord!}};
}
export function takeMissionResponses(s:GameState):Action[]{
  const c=s.pendingChoice;if(c?.kind!=="take-mission")return [];
  return (s.completedMissions??[]).filter(m=>m.ownerId!==c.playerId).map(m=>({type:"resolve-choice",playerId:c.playerId,choiceId:c.id,optionId:"take",cardId:m.cardId}));
}
/**
 * The chosen card moves with as many of the new owner's markers as it held; a player with fewer markers left places
 * all of them, which wins (SH-MODE-002).
 */
export function resolveTakeMission(s:GameState,_gd:GameData,a:Action,events:EngineEvent[]):void{
  const c=s.pendingChoice;
  if(c?.kind!=="take-mission" || a.choiceId!==c.id || a.cardIds?.length || a.targetId || a.targetIds?.length || a.pawnId || a.coord || a.spaceId || a.path?.length || a.attachmentId || a.slotRef || a.joint || a.movementIndex || a.dir || a.rotation || a.extraSkulls || a.extraRollDice)throw new Error("choose one completed mission without another action, target or cost");
  if(!takeMissionResponses(s).some(r=>r.optionId===a.optionId && r.cardId===a.cardId))throw new Error("choose a completed mission of another player");
  const mission=s.completedMissions!.find(m=>m.cardId===a.cardId && m.ownerId!==c.playerId)!,from=mission.ownerId,markers=mission.markers;
  returnMarkers(s,playerById(s,from)!,markers);
  if(markers)events.push({type:"control-marker-returned",playerId:from,cardId:mission.cardId,element:"mission",elementId:mission.cardId,amount:markers});
  mission.ownerId=c.playerId;
  events.push({type:"control-changed",element:"mission",elementId:mission.cardId,cardId:mission.cardId,fromOwnerId:from,toOwnerId:c.playerId});
  delete s.pendingChoice;
  placeMarkers(s,mission,markers,events);checkWin(s);
}
