import {validateBlockBonus} from "./block-bonus.ts";
import {availableBonusCounters,validateGlobalBonusEffect} from "./bonus-pool.ts";
import {boundOp} from "./ops-registry.ts";
import { newCybernet,coordKey, neighbor, type BonusIcon, type Coord, type PlacedBlock } from "../domain/hex.ts";
import { blockById, playerById, type Block, type GameData, type GameState } from "../domain/types.ts";

const CORNER_DIRECTIONS: Array<readonly [number, number]> = [
  [1, 2],
  [0, 1],
  [5, 0],
  [4, 5],
  [3, 4],
  [2, 3],
];

function compareCoords(a: Coord, b: Coord): number {
  return a.q === b.q ? a.r - b.r : a.q - b.q;
}

function sortedCoords(coords: Coord[]): Coord[] {
  return coords.map((coord) => ({ ...coord })).sort(compareCoords);
}

function keyForCoords(coords: Coord[]): string {
  return sortedCoords(coords).map(coordKey).join("|");
}

function bonusCornersFor(block: Block): boolean[] {
  return Array.isArray(block.bonusCorners) && block.bonusCorners.length === 6
    ? block.bonusCorners
    : [false, false, false, false, false, false];
}

function vertexCoordsForCorner(coord: Coord, rotation: number, cornerIndex: number): Coord[] {
  const [dirA, dirB] = CORNER_DIRECTIONS[cornerIndex]!;
  return sortedCoords([
    coord,
    neighbor(coord, (dirA + rotation) % 6),
    neighbor(coord, (dirB + rotation) % 6),
  ]);
}

function blockVertexKeys(block: Block, placed: PlacedBlock): Array<{ key: string; coords: Coord[] }> {
  return bonusCornersFor(block).flatMap((hasFragment, cornerIndex) => {
    if (!hasFragment) return [];
    const coords = vertexCoordsForCorner(placed.coord, placed.rotation, cornerIndex);
    return [{ key: keyForCoords(coords), coords }];
  });
}

function blockHasFragmentAtKey(gd: GameData, placed: PlacedBlock, key: string): boolean {
  const block = blockById(gd, placed.blockId);
  if (!block) return false;
  return blockVertexKeys(block, placed).some((entry) => entry.key === key);
}

/** Pure candidate calculation; the virtual/real placed block must be present. */
function bonusCandidates(s:GameState,gd:GameData,placed:PlacedBlock):BonusIcon[] {
 const block=blockById(gd,placed.blockId);if(!block || gd.mode.noBonusIcons)return [];
 return blockVertexKeys(block,placed).filter(candidate=>!s.cybernet.bonusIcons.some(i=>i.key===candidate.key) && candidate.coords.every(coord=>{const pb=s.cybernet.at(coord);return !!pb && blockHasFragmentAtKey(gd,pb,candidate.key);})).map(candidate=>({key:candidate.key,coords:candidate.coords}));
}
/** Preview allocation and the following global award without using state or RNG. */
export function bonusPlacementError(s:GameState,gd:GameData,placed:PlacedBlock):string|undefined {
 const cy=newCybernet();cy.blocks=[...s.cybernet.blocks,placed];cy.bonusIcons=s.cybernet.bonusIcons;cy.pawns=s.cybernet.pawns;const virtual={...s,cybernet:cy},block=blockById(gd,placed.blockId);
 try {
  if(block){validateGlobalBonusEffect(block);validateBlockBonus(block);}
  // T-DATA-006: the placement's own award is its bound op's reserve demand (an effect node has no bound kind: 0, as in Go).
  const effect=block?.effects?.inCybernet,descriptor=typeof effect==="object" && effect.kind!==undefined?effect:undefined,op=descriptor?boundOp("block",descriptor.kind):undefined,award=op?.demand&&descriptor?op.demand(s,{block:descriptor}):0;
  // A short reserve never blocks placement (ADR-0042); the pool is still read so a corrupt allocation rejects.
  availableBonusCounters(s,bonusCandidates(virtual,gd,placed).length+award);
 }catch(error){return (error as Error).message;}
}
/** New icons take reserve counters in creation order before placement effects run. An icon the reserve cannot fund
 * has no counter to hold and is not created (ADR-0042). */
export function detectBonusIconsAfterPlacement(s:GameState,gd:GameData,placed:PlacedBlock):BonusIcon[] {
 const candidates=bonusCandidates(s,gd,placed),created=candidates.slice(0,availableBonusCounters(s,candidates.length));if(s.bonusCounterSupply!==undefined)for(const icon of created)icon.counterPlaced=true;s.cybernet.bonusIcons.push(...created);return created;
}
/** Transfer existing board counters exactly once; reserve does not change. */
export function collectControlledBonusIcons(s:GameState,playerId:string):BonusIcon[] {
 const player=playerById(s,playerId);if(!player)return [];
 const collected=s.cybernet.bonusIcons.filter(icon=>!icon.collectedBy && icon.coords.every(coord=>s.cybernet.at(coord)?.ownerId===playerId));
 if(s.bonusCounterSupply!==undefined && collected.some(icon=>!icon.counterPlaced))throw new Error("a source bonus icon needs exactly one uncollected physical counter");
 for(const icon of collected){icon.collectedBy=playerId;delete icon.counterPlaced;player.bonusCounters++;}return collected;
}
