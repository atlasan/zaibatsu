import {pawnById,type Block,type BlockEffectDescriptor,type EffectNode,type GameData,type GameState} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";
import {discardAttachments} from "./attach.ts";
import {gainPawnControl} from "./control-markers.ts";
import {canEndOn,firstOpenSpace} from "./movement.ts";
import type {EngineEvent} from "./index.ts";

export function validateControlledPlacement(block:Block,gd:GameData):void {
 for(const trigger of ["inCybernet","underControl"] as const) {
  const authored=block.effects?.[trigger];if(typeof authored!=="object")continue;
  for(const e of authored.op!==undefined?nodePlacements(authored):authored.kind==="place-controlled-pawn"?[authored]:[])if(trigger!=="underControl" || !e.target || !pawnById(gd,e.target) || (e.amount??0)!==0 || (e.minimumControlledPawns??0)!==0 || block.spaces?.filter(s=>s.type==="pawn" && s.pawnId===e.target).length!==1 || gd.controlCards?.filter(c=>c.subject.kind==="pawn" && c.subject.id===e.target).length!==1)throw new Error("controlled placement requires under-control timing, a known pawn, one matching space and physical control card");
 }
}

/** The place-controlled-pawn nodes of a slot's effect node, composer steps included (Landfill). */
function nodePlacements(node:EffectNode):BlockEffectDescriptor[] {
 if(node.op==="place-controlled-pawn")return [(node.params??{}) as BlockEffectDescriptor];
 return Object.values(node.params??{}).flatMap(value=>Array.isArray(value)?value.filter((step):step is EffectNode=>typeof step==="object" && step!==null && "op" in step).flatMap(nodePlacements):[]);
}

export function placeControlledPawn(s:GameState,gd:GameData,coord:Coord,pawnId:string|undefined,events:EngineEvent[]) {
 return placePawnUnderControl(s,gd,coord,s.cybernet.at(coord)?.ownerId??"",pawnId,events);
}

/** Puts the pawn on its printed icon space under the player's control, whoever controls the block (Shadowraiders p.19).
 *  With elsewhere, a full icon space sends it to the block's first open space instead of failing. */
export function placePawnUnderControl(s:GameState,gd:GameData,coord:Coord,playerId:string,pawnId:string|undefined,events:EngineEvent[],elsewhere=false) {
 const placed=s.cybernet.at(coord),block=gd.blocks.find(b=>b.id===placed?.blockId),owner=s.players.find(p=>p.id===playerId),definition=pawnId&&pawnById(gd,pawnId);
 const spaces=block?.spaces?.filter(sp=>sp.pawnId===pawnId)??[],cards=s.controlCards?.filter(c=>c.subject.kind==="pawn" && c.subject.id===pawnId)??[];
 if(!placed)throw new Error("controlled placement needs a controlled block");
 if(!s.rulesVersion || !block || !owner || !definition)throw new Error("controlled placement needs a controlled block and matching physical pawn/card");
 if(spaces.length!==1 || cards.length!==1)throw new Error("controlled placement needs a matching physical pawn/card");
 const existing=s.cybernet.pawnById(pawnId!),card=cards[0]!,reserve=(s.reserve??[]).filter(id=>id===pawnId).length,retained=s.eliminated.filter(id=>id===pawnId).length;
 if(s.outOfGame?.includes(pawnId!) || s.cybernet.pawns.filter(p=>p.pawnId===pawnId).length+reserve+retained!==1 || (reserve && (card.zone!=="common" || card.ownerId)) || (existing && (card.ownerId!==existing.ownerId || card.zone!==(existing.ownerId?"control":"common"))) || (retained && (card.zone!=="control" || !s.players.some(p=>p.id===card.ownerId))))throw new Error("controlled placement physical pool/control-card mismatch");
 const icon=spaces[0]!.id,spaceId=elsewhere && canEndOn(gd,s.cybernet,coord,icon,pawnId!)?firstOpenSpace(gd,s.cybernet,coord,pawnId!)??icon:icon,error=canEndOn(gd,s.cybernet,coord,spaceId,pawnId!);if(error)throw new Error(error);
 if(existing && existing.ownerId!==owner.id) {const ids=(existing.attachments??[]).map(a=>a.cardId);discardAttachments(s,existing);for(const cardId of ids)events.push({type:"card-discarded",cardId});}
 const pawn=existing??{pawnId:pawnId!,ownerId:card.ownerId,coord:{...coord},spaceId};
 const moved=!!existing && (pawn.coord.q!==coord.q || pawn.coord.r!==coord.r || pawn.spaceId!==spaceId);
 pawn.coord={...coord};pawn.spaceId=spaceId;
 if(!existing){s.cybernet.placePawn(pawn);events.push({type:"pawn-placed",element:"pawn",elementId:pawn.pawnId,toOwnerId:owner.id,coord:{...coord},spaceId});}
 else if(moved)events.push({type:"pawn-relocated",pawnId:pawn.pawnId,coord:{...coord},spaceId});
 s.reserve=s.reserve?.filter(id=>id!==pawnId);s.eliminated=s.eliminated.filter(id=>id!==pawnId);
 gainPawnControl(s,gd,pawn.pawnId,owner.id,events);return pawn;
}
