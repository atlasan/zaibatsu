// Block attachment geometry (SR-CARD-009, ADR-0035). A card attached to a block sits against one edge of it and
// becomes part of that block: it covers the neighbouring cell, so no block can be placed there, and adds one normal
// space for one pawn. The added space is adjacent to the block's spaces on that edge.
// Mirror: impl/go/internal/engine/block_attachment_space.go.
import {neighbor,type Coord,type Cybernet} from "../domain/hex.ts";
import type {PlacedBlock} from "../domain/hex.ts";
import {blockById,type Block,type GameData} from "../domain/types.ts";
import {edgeHasSpace} from "./placement.ts";

/** The space a block attachment adds. */
export function blockAttachmentSpaceId(cardId:string):string{return `attached:${cardId}`;}

/**
 * The grid directions a card may attach to on the block at coord: the block's edge has a connecting space and the
 * neighbouring cell is empty (no block and no other attached card), as for placing a block (p.15).
 */
export function blockAttachmentSides(gd:GameData,cy:Cybernet,coord:Coord):number[]{
  const pb=cy.at(coord),def=pb && blockById(gd,pb.blockId);
  if(!pb || !def)return [];
  const out:number[]=[];
  for(let dir=0;dir<6;dir++){
    const local=((dir-pb.rotation)%6+6)%6;
    if(edgeHasSpace(def,pb.rotation,dir) && def.boundarySpaces?.length===6 && def.boundarySpaces[local]!.length>0 && !cy.occupied(neighbor(coord,dir)))out.push(dir);
  }
  return out;
}

/** The block definition at pb with the spaces its side attachments add; unchanged without one. */
export function placedBlockDef(gd:GameData,pb:PlacedBlock):Block|undefined{
  const def=blockById(gd,pb.blockId);
  if(!def || !(pb.attachments??[]).some(att=>att.side!==undefined) || def.boundarySpaces?.length!==6)return def;
  const spaces=(def.spaces??[]).map(space=>({...space,...(space.neighbors?{neighbors:[...space.neighbors]}:{})}));
  for(const att of pb.attachments!){
    if(att.side===undefined)continue;
    const id=blockAttachmentSpaceId(att.cardId),edge=def.boundarySpaces[((att.side-pb.rotation)%6+6)%6]!;
    for(const space of spaces)if(edge.includes(space.id))space.neighbors=[...(space.neighbors??[]),id];
    spaces.push({id,type:"normal",capacity:1,neighbors:[...edge]});
  }
  return {...def,spaces};
}
