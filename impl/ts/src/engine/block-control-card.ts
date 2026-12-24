import type {Block,GameData,GameState} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";
import type {EngineEvent} from "./index.ts";

/** The printed "Place the <block> card under your control" instruction only: under-control timing, no amount, target, scope, threshold or option, and exactly one control card whose subject is the block (SR-BOARD-028). */
export function validateBlockControlCard(block:Block,gd?:GameData):void {
 for(const trigger of ["inCybernet","underControl"] as const) {
  const e=block.effects?.[trigger];if(!e || typeof e==="string" || e.kind!=="gain-control-card")continue;
  if(trigger!=="underControl" || e.amount!==undefined || !!e.target || e.scope!==undefined || e.optional!==undefined || e.minimumControlledPawns!==undefined || e.markerThreshold!==undefined)throw new Error("a block control card requires under-control timing without amounts, targets or options");
  if(gd && (gd.controlCards??[]).filter(c=>c.subject.kind==="block" && c.subject.id===block.id).length!==1)throw new Error(`block ${block.id} needs exactly one control card for its gain-control-card effect`);
 }
}

/** Moves the source block's one physical control card into its controller's control zone; a takeover resolves the effect again, so the card follows control of the block. */
export function gainBlockControlCard(s:GameState,coord:Coord,events:EngineEvent[]):void {
 const placed=s.cybernet.at(coord);
 if(!s.rulesVersion || !placed?.ownerId || !s.players.some(p=>p.id===placed.ownerId))throw new Error("a block control card requires a controlled source block");
 const cards=(s.controlCards??[]).filter(c=>c.subject.kind==="block" && c.subject.id===placed.blockId);
 if(cards.length!==1)throw new Error("a block control card requires exactly one physical card for the block");
 const card=cards[0]!,previous=card.ownerId;
 card.ownerId=placed.ownerId;card.zone="control";
 if(previous!==placed.ownerId)events.push({type:"control-changed",element:"control-card",elementId:card.cardId,cardId:card.cardId,...(previous?{fromOwnerId:previous}:{}),toOwnerId:placed.ownerId});
}

/** Sums the printed hand-size amounts of the block control cards in the player's control zone. */
export function controlCardHandSize(s:GameState,gd:GameData,playerId:string):number {
 let total=0;
 for(const card of s.controlCards??[])if(card.ownerId===playerId && card.zone==="control")total+=gd.controlCards?.find(c=>c.id===card.cardId)?.handSize??0;
 return total;
}
