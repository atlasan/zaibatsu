import {pawnById,type Block,type GameData,type GameState,type SpaceModifier,type DefenseDie} from "../domain/types.ts";
import type {PawnOnBoard} from "../domain/pawn_board.ts";
import {effectiveDefenseDice} from "./attach.ts";
import {overlayDice} from "./pawn-traits.ts";
import {boundOp,querySpaceModifier} from "./ops-registry.ts";

export function validateSpaceModifier(modifier:SpaceModifier|undefined,strict=false):void {
  if(!modifier) return;
  if(modifier.dice!==undefined) {
    if(modifier.kind!=="defense" || modifier.amount!==undefined && modifier.amount!==0 || !modifier.dice.length || modifier.dice.length>6 || modifier.dice.some(d=>!Number.isInteger(d.value) || d.value<1 || d.value>6 || typeof d.shielded!=="boolean") || new Set(modifier.dice.map(d=>d.value)).size!==modifier.dice.length) throw new Error("defense-space dice require unique printed faces and shielding without a numeric amount");
  } else if(modifier.kind==="defense" && strict) throw new Error("unresolved numeric defense-space modifier; author printed faces and shielding");
  if(!boundOp("space-modifier",modifier.kind)) throw new Error(`unsupported space modifier ${JSON.stringify(modifier.kind)}`);
}
export function validateBlockDefenseSpaces(block:Block,strict=false):void {for(const space of block.spaces??[]) validateSpaceModifier(space.modifier,strict);}

/**
 * Source space symbols set shielding of named faces after the pawn/armor profile: the modifier of the pawn's space
 * answers the defense-profile query through its bound space-modifier op (space-defense, T-DATA-020).
 */
export function defenseProfile(s:GameState,gd:GameData,pawn:PawnOnBoard):DefenseDie[] {
  const own=effectiveDefenseDice(gd,pawn);if(gd.regressionFixture==="provisional-v1") return own;
  // A controlled pawn may change every pawn of its controller (Deviser A), after armor and before the space.
  const dice=overlayDice(own,pawn.ownerId?s.cybernet.pawns.filter(p=>p.ownerId===pawn.ownerId).flatMap(p=>pawnById(gd,p.pawnId)?.controllerDefense??[]):[]);
  const placed=s.cybernet.at(pawn.coord),modifier=gd.blocks.find(b=>b.id===placed?.blockId)?.spaces?.find(space=>space.id===pawn.spaceId)?.modifier;
  validateSpaceModifier(modifier,true);
  const answer=querySpaceModifier("defense-profile",modifier,dice);
  return answer.answered ? answer.dice! : dice;
}
