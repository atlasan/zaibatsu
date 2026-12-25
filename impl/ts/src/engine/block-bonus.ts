import {blockById,playerById,type Block,type GameState,type GameData} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";
import {availableBonusCounters,bonusCounterPool} from "./bonus-pool.ts";
import type {EngineEvent} from "./index.ts";

/** Typed source pair, never a recurring award or a printed-prose parser. */
export function validateBlockBonus(block:Block,strict=false):void {
 const first=block.effects?.inCybernet,second=block.effects?.underControl;
 const kinds=[first,second].filter(e=>e && typeof e!=="string").map(e=>(e as Exclude<typeof first,string|undefined>).kind);
 if(!kinds.some(kind=>kind==="place-block-bonus" || kind==="collect-block-bonus"))return;
 if(!first || typeof first==="string" || first.kind!=="place-block-bonus" || first.amount!==1 || !second || typeof second==="string" || second.kind!=="collect-block-bonus" || second.amount!==undefined)throw new Error("block bonus requires placement of one counter and collection on control");
 for(const effect of [first,second])if(!!effect.target || effect.scope!==undefined || effect.optional!==undefined || effect.minimumControlledPawns!==undefined || effect.markerThreshold!==undefined)throw new Error("block bonus cannot add a target, optional policy or other costs");
}

export function placeBlockBonus(s:GameState,gd:GameData,coord:Coord,events:EngineEvent[]):void {
 const placed=s.cybernet.at(coord),block=placed && blockById(gd,placed.blockId);
 if(!s.rulesVersion || !placed || !block)throw new Error("block bonus requires a source block");
 validateBlockBonus(block);if(typeof block.effects?.inCybernet!=="object" || block.effects.inCybernet.kind!=="place-block-bonus")throw new Error("no block counter placement effect");
 if(placed.bonusCounter!==undefined)throw new Error("this physical block counter has already been placed");
 // With the reserve empty there is no counter to place, so the block holds none (ADR-0042).
 if(!availableBonusCounters(s,1))return;
 placed.bonusCounter={};events.push({type:"bonus-counter-placed",element:"block",elementId:placed.blockId,coord:{...coord},amount:1});
}

/** Whether the block at coord places a physical block counter (Arms Industry) that was already placed, still there
 *  or collected. Deja Vu's re-activation then places nothing more: the tile has one counter for the match
 *  (ADR-0045, SR-BOARD-021, SR-CARD-031). Mirror: BlockBonusPlaced in block_bonus.go. */
export function blockBonusPlaced(s:GameState,gd:GameData,coord:Coord):boolean {
 const placed=s.cybernet.at(coord),effect=placed?.bonusCounter!==undefined?blockById(gd,placed.blockId)?.effects?.inCybernet:undefined;
 return typeof effect==="object" && effect.kind==="place-block-bonus";
}

export function collectBlockBonus(s:GameState,gd:GameData,coord:Coord,events:EngineEvent[]):void {
 const placed=s.cybernet.at(coord),block=placed && blockById(gd,placed.blockId),owner=placed?.ownerId && playerById(s,placed.ownerId);
 if(!s.rulesVersion || !placed || !block || !owner)throw new Error("block counter collection requires its controlling player");
 validateBlockBonus(block);bonusCounterPool(s);
 if(typeof block.effects?.underControl!=="object" || block.effects.underControl.kind!=="collect-block-bonus" || !placed.bonusCounter)throw new Error("the placed physical block counter is missing");
 if(placed.bonusCounter.collectedBy)return;
 placed.bonusCounter.collectedBy=owner.id;owner.bonusCounters++;
 events.push({type:"bonus-collected",playerId:owner.id,element:"block",elementId:placed.blockId,coord:{...coord},amount:1});
}
