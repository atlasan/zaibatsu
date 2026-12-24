import {blockById,playerById,type Block,type GameData,type GameState} from "../domain/types.ts";
import {playerAttachmentModifiers} from "./attach.ts";
import {querySpaceModifier} from "./ops-registry.ts";
import {controlCardHandSize} from "./block-control-card.ts";
/** controlCards: held block control cards' printed hand-size sum (SR-BOARD-028), present only when nonzero. */
export interface HandSizeProfile {base:number;attachments:number;spaces:number;controlCards?:number;maximum:number;}
export function validateHandSizeSpaces(block:Block):void {
 for(const space of block.spaces??[]) {const m=space.modifier;if(m?.kind==="hand-size" && (!Number.isInteger(m.amount) || m.amount===0 || m.dice!==undefined))throw new Error("hand-size space requires a nonzero signed amount without defense dice");}
}
/**
 * Current stopped pawns contribute space modifiers to their controller at recycling: the modifier of each space a
 * controlled pawn occupies answers the hand-size query through its bound space-modifier op (space-hand-size,
 * T-DATA-020).
 */
export function handSizeProfile(s:GameState,gd:GameData,playerId:string):HandSizeProfile {
 const player=playerById(s,playerId);if(!player)throw new Error("hand-size profile requires a registered player");
 const attachments=playerAttachmentModifiers(s,gd,playerId).handModifier;let spaces=0;
 if(s.rulesVersion)for(const pawn of s.cybernet.pawns.filter(p=>p.ownerId===playerId)) {
  const block=blockById(gd,s.cybernet.at(pawn.coord)?.blockId??""),answer=querySpaceModifier("hand-size",block?.spaces?.find(sp=>sp.id===pawn.spaceId)?.modifier);
  if(answer.answered) {validateHandSizeSpaces(block!);spaces+=answer.amount;}
 }
 const controlCards=s.rulesVersion?controlCardHandSize(s,gd,playerId):0;
 return {base:player.maxHandSize,attachments,spaces,...(controlCards?{controlCards}:{}),maximum:Math.max(0,player.maxHandSize+attachments+spaces+controlCards)};
}
