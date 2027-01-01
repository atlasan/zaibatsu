// The starting layouts of the modes that begin with face-down blocks (Shadowraiders rulebook pp.28, 36, 41, 42,
// SH-MODE-004) and the Search that turns one face up (p.29). Mirror: impl/go/internal/engine/cybernet_layouts.go.
import {coordEqual,neighbor,type Coord,type PlacedBlock} from "../domain/hex.ts";
import type {GameData,GameState} from "../domain/types.ts";
import {detectBonusIconsAfterPlacement} from "./bonus.ts";
import {diceCore} from "./rival.ts";

/** Blocks between the two Cores of Total War. */
export const CORE_ROW=3;
/** How far the face-down ring reaches from the Core with direction dice. */
const RING_RADIUS=2;

/** Takes the next block of the pile and lays it face down, unseen. */
export function layFaceDown(s:GameState,coord:Coord):void {
  const blockId=s.blockPile.pop();if(blockId===undefined) throw new Error("not enough blocks for the starting layout");
  s.cybernet.faceDown.push({blockId,coord:{...coord}});
}
/** One straight arm of blocks from every side of the Core. */
export function layArms(s:GameState,length:number):void {
  for(let dir=0;dir<6;dir++) {let at=s.cybernet.blocks[0]!.coord;for(let i=0;i<length;i++) {at=neighbor(at,dir);layFaceDown(s,at);}}
}
/** Fills every empty cell within two blocks of the Core, row by row. */
export function layRing(s:GameState,gd:GameData):void {
  const core=diceCore(s,gd)!.coord;
  for(let r=-RING_RADIUS;r<=RING_RADIUS;r++) for(let q=-RING_RADIUS;q<=RING_RADIUS;q++) {
    if(Math.abs(q+r)>RING_RADIUS) continue;
    const at={q:core.q+q,r:core.r+r};if(!s.cybernet.occupied(at)) layFaceDown(s,at);
  }
}

/** Puts a block face up at coord, whatever lay there face down, and forms the bonus icons it completes. */
export function setBlock(s:GameState,gd:GameData,coord:Coord,blockId:string,rotation:number):PlacedBlock {
  const placed:PlacedBlock={blockId,rotation,coord:{...coord}},hidden=s.cybernet.faceDown;
  s.cybernet.faceDown=hidden.filter(b=>!coordEqual(b.coord,coord));s.cybernet.blocks.push(placed);
  try {detectBonusIconsAfterPlacement(s,gd,placed);} catch(error) {s.cybernet.blocks.pop();s.cybernet.faceDown=hidden;throw error;}
  return placed;
}
/** The face-down blocks beside coord, in direction order. */
export function adjacentFaceDown(s:GameState,coord:Coord):Coord[] {
  return [0,1,2,3,4,5].map(dir=>neighbor(coord,dir)).filter(at=>!!s.cybernet.faceDownAt(at));
}
