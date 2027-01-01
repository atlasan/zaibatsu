// Mercenary control (Shadowraiders rulebook p.11): hire a free mercenary for its printed cost, or steal one for one
// counter more than its control card holds. Losing control by any means returns the counters (control.ts).
// Mirror: impl/go/internal/engine/mercenaries.go.
import {coordEqual} from "../domain/hex.ts";
import {pawnById,playerById,type GameData,type GameState} from "../domain/types.ts";
import type {EngineEvent} from "./index.ts";
import {detachAll} from "./board-effects.ts";
import {gainPawnControl} from "./control-markers.ts";

const controlCard=(s:GameState,pawnId:string)=>s.controlCards?.find(card=>card.subject.kind==="pawn" && card.subject.id===pawnId);

/** The counters the player must pay now, or undefined when the pawn cannot be hired. */
export function hireCost(s:GameState,gd:GameData,playerId:string,pawnId:string):number|undefined {
  const cost=pawnById(gd,pawnId)?.mercCost,pawn=s.cybernet.pawnById(pawnId),card=controlCard(s,pawnId);
  if(!s.rulesVersion || !cost || !pawn || !card || pawn.ownerId===playerId) return undefined;
  return pawn.ownerId?(card.bonusPaid??0)+1:cost;
}

export function hirePawn(s:GameState,gd:GameData,playerId:string,actorId:string,targetId:string,events:EngineEvent[]):void {
  const player=playerById(s,playerId),actor=s.cybernet.pawnById(actorId),target=s.cybernet.pawnById(targetId),cost=hireCost(s,gd,playerId,targetId);
  if(!player || !actor || actor.ownerId!==playerId || !target || !coordEqual(actor.coord,target.coord)) throw new Error("hiring needs a controlled pawn in the mercenary's block");
  if(cost===undefined) throw new Error("this pawn is not a mercenary you can hire");
  if(player.bonusCounters<cost) throw new Error(`hiring this mercenary costs ${cost} bonus counters`);
  if(target.ownerId) detachAll({state:s,events},target);
  gainPawnControl(s,gd,targetId,playerId,events);
  player.bonusCounters-=cost;controlCard(s,targetId)!.bonusPaid=cost;
}
