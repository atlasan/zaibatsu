import type {BlockEffect,GameData,GameState} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";
import type {Action,EngineEvent} from "./index.ts";
import {blockSacrificeChoice} from "./block-sacrifices.ts";
import {controlMarkerAllocations} from "./control-markers.ts";
import {deployThreats} from "./threats.ts";
import {returnMarkers} from "./teams.ts";

/** The pendingBlockSacrifices kind for Hacktivism's marker sacrifice (ADR-0039). */
export const MARKER_SACRIFICE_BATCH="marker" as const;

/**
 * A player's control-marker locations in the Cybernet, in allocation order: "block:q,r" for a controlled block and
 * "control-card:<id>" for a marked control card (ADR-0037 point 5). A completed mission stands in front of its player,
 * outside the Cybernet.
 */
export function placedMarkerIds(s:GameState,playerId:string):string[] {
 return controlMarkerAllocations(s).filter(a=>a.playerId===playerId && a.kind!=="mission" && a.amount>0).map(a=>`${a.kind}:${a.elementId}`);
}

/** Opens Hacktivism's batch: every player with a placed marker sacrifices one of them. */
export function beginMarkerSacrifices(s:GameState,_gd:GameData,coord:Coord,effect:Exclude<BlockEffect,string>|undefined):void {
 if(!s.rulesVersion || s.pendingChoice || s.pendingBlockDiscards || s.pendingBlockSacrifices || s.pendingAttack || s.pendingThreats)throw new Error("marker sacrifice requires an independent source resolution window");
 const blockId=s.cybernet.at(coord)?.blockId;if(!blockId)throw new Error("marker sacrifice requires a placed block");
 if(!effect || effect.kind!=="return-control-marker" || effect.amount!==1)throw new Error("unsupported control-marker sacrifice descriptor");
 const serial=(s.decisionSerial??0)+1,decisions=s.players.map(p=>({p,ids:placedMarkerIds(s,p.id)})).filter(({ids})=>ids.length).map(({p,ids})=>({id:`sacrifice:${serial}:${p.id}`,playerId:p.id,candidatePawnIds:[] as string[],submitted:false,candidateMarkerIds:ids}));
 if(!decisions.length)return;
 s.decisionSerial=serial;s.pendingBlockSacrifices={blockId,coord:{...coord},decisions,kind:MARKER_SACRIFICE_BATCH};s.pendingChoice=blockSacrificeChoice(s,decisions[0]!.id);
}

export function markerSacrificeOptions(s:GameState,choiceId:string):Action[] {
 const choice=blockSacrificeChoice(s,choiceId),d=s.pendingBlockSacrifices?.decisions.find(d=>d.id===choiceId);
 if(!choice || !d)return [];
 const current=placedMarkerIds(s,choice.playerId);
 return (d.candidateMarkerIds??[]).filter(id=>current.includes(id)).map(targetId=>({type:"resolve-choice",playerId:choice.playerId,choiceId:choice.id,optionId:"sacrifice",targetId}));
}

export function resolveMarkerSacrifice(s:GameState,gd:GameData,a:Action,events:EngineEvent[]):void {
 const batch=s.pendingBlockSacrifices,choice=blockSacrificeChoice(s,a.choiceId),playerId=a.playerId??s.players[s.currentPlayer]!.id,invalid="choose one of your placed control markers for the required sacrifice";
 if(!batch || !choice || playerId!==choice.playerId || a.optionId!=="sacrifice" || !a.targetId || a.cardId || a.cardIds?.length || a.pawnId || a.targetIds?.length || a.coord || a.spaceId || a.path?.length || a.slotRef || a.attachmentId || a.joint || a.extraSkulls || a.extraRollDice || a.movementIndex || a.dir || a.rotation)throw new Error(invalid);
 if(!markerSacrificeOptions(s,choice.id).some(r=>r.targetId===a.targetId))throw new Error(invalid);
 const d=batch.decisions.find(d=>d.id===choice.id)!;d.markerId=a.targetId;d.submitted=true;events.push({type:"marker-sacrifice-selected",playerId:d.playerId,elementId:d.markerId});
 const next=batch.decisions.find(d=>!d.submitted);if(next){s.pendingChoice=blockSacrificeChoice(s,next.id);return;}
 // Each player removes only their own marker, so the batch revalidates and then applies in seat order.
 for(const selected of batch.decisions) if(!placedMarkerIds(s,selected.playerId).includes(selected.markerId!))throw new Error("a committed control marker is no longer placed");
 for(const selected of batch.decisions)returnPlacedMarker(s,selected.playerId,selected.markerId!,events);
 delete s.pendingChoice;delete s.pendingBlockSacrifices;deployThreats(s,gd,batch.coord);
}

/**
 * Takes one marker back to its owner's supply. A block keeps its controller while an additional marker remains
 * (Freeside); its last marker leaves it uncontrolled. A control card's marker leaves pawn control as is. The transition
 * delta reports a block's control change and a card marker's return; only a block marker's return is reported here.
 */
function returnPlacedMarker(s:GameState,playerId:string,markerId:string,events:EngineEvent[]):void {
 const player=s.players.find(p=>p.id===playerId);
 if(!player || player.controlMarkersPlaced<1)throw new Error("a committed control marker is no longer placed");
 for(const b of s.cybernet.blocks) {
  const elementId=`${b.coord.q},${b.coord.r}`;if(b.ownerId!==playerId || `block:${elementId}`!==markerId)continue;
  returnMarkers(s,player,1);events.push({type:"control-marker-returned",playerId,element:"block",elementId,amount:1});
  if((b.extraMarkers??0)>0){b.extraMarkers=b.extraMarkers!-1;if(!b.extraMarkers)delete b.extraMarkers;return;}
  delete b.ownerId;return;
 }
 const markers=s.controlCardMarkers??[],at=markers.findIndex(m=>m.playerId===playerId && `control-card:${m.cardId}`===markerId && m.amount>=1);
 if(at<0)throw new Error("a committed control marker is no longer placed");
 returnMarkers(s,player,1);markers[at]!.amount--;if(!markers[at]!.amount)markers.splice(at,1);
}
