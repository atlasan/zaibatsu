import { pawnById, playerById, type GameData, type GameState } from "../domain/types.ts";
import { setPawnControl } from "./control.ts";
import type {EngineEvent} from "./index.ts";
import { boundOp } from "./ops-registry.ts";
import {returnMarkers} from "./teams.ts";

/** Public, detached locations of physical markers; block ownership already records its marker. */
export interface ControlMarkerAllocation {playerId:string;kind:"block"|"control-card"|"mission";elementId:string;amount:number;}
export function controlMarkerAllocations(s: GameState):ControlMarkerAllocation[] {
  return [
    ...s.cybernet.blocks.filter(b => b.ownerId).map(b => ({playerId:b.ownerId!,kind:"block" as const,elementId:`${b.coord.q},${b.coord.r}`,amount:1+(b.extraMarkers??0)})),
    ...(s.controlCardMarkers ?? []).map(m => ({playerId:m.playerId,kind:"control-card" as const,elementId:m.cardId,amount:m.amount})),
    ...(s.completedMissions ?? []).filter(m => m.markers).map(m => ({playerId:m.ownerId,kind:"mission" as const,elementId:m.cardId,amount:m.markers})),
  ];
}

/**
 * A real gain of control, distinct from synchronizing a card's zone during Reboot. It is the control-marker surface
 * shell (T-DATA-022): a pawn's control-marker effect must have an op bound on that surface, and once every check
 * passes, any previous allocation is returned and control changes, that op places the new controller's marker.
 */
export function gainPawnControl(s: GameState, gd: GameData, pawnId: string, ownerId: string, events?:EngineEvent[]): void {
  const previous=s.cybernet.pawnById(pawnId)?.ownerId??s.controlCards?.find(c=>c.subject.kind==="pawn" && c.subject.id===pawnId)?.ownerId??"";
  const changed=()=>{if(previous!==ownerId) events?.push({type:"control-changed",element:"pawn",elementId:pawnId,...(previous || !s.rulesVersion?{fromOwnerId:previous}:{}),toOwnerId:ownerId});};
  if (!s.rulesVersion) { setPawnControl(s,pawnId,ownerId);changed();return; }
  const owner=playerById(s,ownerId);
  if(!owner) throw new Error("pawn control requires a registered player");
  const effect=pawnById(gd,pawnId)?.controlMarkerEffect;
  const cards=(s.controlCards??[]).filter(c=>c.subject.kind==="pawn" && c.subject.id===pawnId);
  const marked=(s.controlCardMarkers??[]).filter(m=>cards.some(c=>c.cardId===m.cardId));
  const op=effect && boundOp("control-marker",effect.kind);
  if(effect && (!op || ![1,2].includes(effect.amount))) throw new Error("unsupported control-marker effect");
  if(marked.length>1) throw new Error("duplicate control-card marker allocation");
  if(effect && cards.length!==1) throw new Error("control-marker effect requires one physical control card");
  if(effect && cards[0]!.ownerId===ownerId) return; // zone synchronization never repeats the instruction
  // The card still bears this player's marker (ADR-0037): it keeps counting and no second marker is placed.
  if(marked.some(m=>m.playerId===ownerId)) {setPawnControl(s,pawnId,ownerId);changed();return;}
  if(marked.some(m=>m.amount<1 || !playerById(s,m.playerId) || playerById(s,m.playerId)!.controlMarkersPlaced<m.amount)) throw new Error("invalid control-card marker allocation");
  if(effect && owner.controlMarkersPlaced>=owner.controlMarkersTotal) throw new Error("no control marker remains for the control card");
  for(const marker of marked) {returnMarkers(s,playerById(s,marker.playerId)!,marker.amount);events?.push({type:"control-marker-returned",playerId:marker.playerId,cardId:marker.cardId,element:"control-card",elementId:marker.cardId});}
  if(marked.length) s.controlCardMarkers=s.controlCardMarkers!.filter(m=>!marked.includes(m));
  setPawnControl(s,pawnId,ownerId);changed();
  // a caller without a sink reads the placement from the state delta
  if(effect) op!.resolve({state:s,data:gd,surface:"control-marker",trigger:"on-control",sourceId:pawnId,actor:ownerId,events:events??[]},{controlMarker:{effect,cardId:cards[0]!.cardId}});
}
