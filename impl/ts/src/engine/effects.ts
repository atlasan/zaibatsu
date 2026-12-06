import type {EngineEvent} from "./index.ts";
import {DELEGATED_OP_KINDS,boundOp} from "./ops-registry.ts";
import { setPawnControl } from "./control.ts";
import { gainPawnControl } from "./control-markers.ts";
import type { Coord } from "../domain/hex.ts";
import type { PawnOnBoard } from "../domain/pawn_board.ts";
import { blockSpace } from "../domain/pawn_board.ts";
import {
  blockById,
  pawnById,
  playerById,
  type BlockEffect,
  type CardEffect,
  type CardEffectTrigger,
  type GameData,
  type GameState,
} from "../domain/types.ts";
import type { DeleteAreaResult } from "./combat.ts";
import { canEndOn } from "./movement.ts";

export type BlockEffectTrigger = "inCybernet" | "underControl";
export type EffectResolution =
  | {kind:"block-bonus"}
  | {kind:"marker-hand-discard"}
  | {kind:"pending-block-detach"}
  | {kind:"pending-block-attack"}
  | {kind:"controller-core"}
  | {kind:"gain-bonus-all-players";playerIds:string[];amount:number}
  | {kind:"pending-sacrifice"}
  | {kind:"pending-discard"}
  | { kind: "area-attack"; result: DeleteAreaResult }
  | { kind: "place-pawn"; pawn: PawnOnBoard }
  | { kind: "gain-bonus"; playerId: string; amount: number };

function firstOpenSpace(
  s: GameState,
  gd: GameData,
  coord: Coord,
  pawnId: string,
): string | undefined {
  const placed = s.cybernet.at(coord);
  if (!placed) return undefined;
  const block = blockById(gd, placed.blockId);
  if (!block) return undefined;
  for (const space of block.spaces ?? []) {
    if (!blockSpace(block, space.id)) continue;
    if (canEndOn(gd, s.cybernet, coord, space.id, pawnId) === undefined) return space.id;
  }
  return undefined;
}

export function placePawnEffect(
  s: GameState,
  gd: GameData,
  playerId: string,
  coord: Coord,
  pawnId: string | undefined,
): EffectResolution | undefined {
  if (s.rulesVersion && pawnId && s.outOfGame?.includes(pawnId)) return undefined;
  if (!pawnId || !playerById(s, playerId) || !pawnById(gd, pawnId) || s.cybernet.pawnById(pawnId)) return undefined;
  const spaceId = firstOpenSpace(s, gd, coord, pawnId);
  if (!spaceId) return undefined;
  const eliminatedIndex = s.eliminated.indexOf(pawnId);
  if (eliminatedIndex >= 0) s.eliminated.splice(eliminatedIndex, 1);
  const pawn: PawnOnBoard = { pawnId, ownerId: playerId, coord: { ...coord }, spaceId };
  if(s.reserve) s.reserve=s.reserve.filter(id=>id!==pawnId);
  s.cybernet.placePawn(pawn);
  gainPawnControl(s, gd, pawnId, playerId);
  return { kind: "place-pawn", pawn };
}

/**
 * Dispatches a typed block effect through the op registry (ADR-0027). A kind with no bound op
 * (reserved or unknown) fails closed (T-DATA-009); newGame already rejects it in content, so this
 * guards direct callers. A kind-less effect stays inert, as Go's Kind == "" does.
 */
function applyTypedBlockEffect(
  s: GameState,
  gd: GameData,
  coord: Coord,
  trigger: BlockEffectTrigger | "",
  effect: Exclude<BlockEffect, string> | undefined,
  events:EngineEvent[],
): EffectResolution | undefined {
  if (!effect || !effect.kind) return undefined;
  const op = boundOp("block", effect.kind);
  if (!op) throw new Error(`unsupported block effect "${effect.kind}"`);
  const placed = s.cybernet.at(coord);
  return op.resolve({state:s,data:gd,surface:"block",trigger,sourceId:placed?.blockId ?? "",actor:placed?.ownerId ?? "",coord,events},{block:effect});
}

/** Placement-triggered pieces enter on their matching printed pawn space, uncontrolled. */
export function placeNeutralPawn(s:GameState,gd:GameData,coord:Coord,pawnId:string|undefined):EffectResolution {
  if(!s.rulesVersion) throw new Error("neutral block placement requires source rules");
  const placed=s.cybernet.at(coord),block=blockById(gd,placed?.blockId??""),spaces=block?.spaces?.filter(space=>space.type==="pawn" && space.pawnId===pawnId)??[];
  if(!pawnId || !pawnById(gd,pawnId) || spaces.length!==1) throw new Error("neutral placement requires one matching printed pawn space and a known pawn");
  if(s.cybernet.pawnById(pawnId) || !s.reserve?.includes(pawnId) || s.eliminated.includes(pawnId) || s.outOfGame?.includes(pawnId)) throw new Error("neutral placement requires the physical pawn in reserve");
  const cards=s.controlCards?.filter(card=>card.subject.kind==="pawn" && card.subject.id===pawnId)??[];
  if(cards.length!==1 || cards[0]!.ownerId || cards[0]!.zone!=="common") throw new Error("neutral placement requires its physical control card in the common area");
  const full=canEndOn(gd,s.cybernet,coord,spaces[0]!.id,pawnId);if(full) throw new Error(full);
  const pawn:PawnOnBoard={pawnId,ownerId:"",coord:{...coord},spaceId:spaces[0]!.id};
  s.reserve=s.reserve!.filter(id=>id!==pawnId);s.cybernet.placePawn(pawn);setPawnControl(s,pawnId,"");
  return {kind:"place-pawn",pawn};
}

export function applyBlockEffect(
  s: GameState,
  gd: GameData,
  coord: Coord,
  effect: BlockEffect | undefined,
  events:EngineEvent[]=[],
): EffectResolution | undefined {
  if (!effect || typeof effect === "string") return undefined;
  return applyTypedBlockEffect(s, gd, coord, "", effect,events);
}

export function applyBlockEffectForTrigger(
  s: GameState,
  gd: GameData,
  coord: Coord,
  trigger: BlockEffectTrigger,
  events:EngineEvent[]=[],
): EffectResolution | undefined {
  const placed = s.cybernet.at(coord);
  if (!placed) return undefined;
  const block = blockById(gd, placed.blockId);
  if (!block) return undefined;
  const effect = trigger === "inCybernet" ? block.effects?.inCybernet : block.effects?.underControl;
  if (!effect || typeof effect === "string") return undefined;
  return applyTypedBlockEffect(s, gd, coord, trigger, effect, events);
}

function cardEffectsForTrigger(
  gd: GameData,
  cardId: string,
  trigger: CardEffectTrigger,
): CardEffect[] {
  const card = gd.cards.find((entry) => entry.id === cardId);
  return (card?.effects ?? []).filter((effect) => (effect.trigger ?? "on-play") === trigger);
}

/**
 * Dispatches one authored card effect through the op registry (ADR-0027). A delegated kind
 * (gain-target-control, resolved by attach.ts) is skipped; any other kind with no bound op
 * (reserved or unknown) fails closed (T-DATA-009).
 */
function applyCardEffect(
  s: GameState,
  gd: GameData,
  playerId: string,
  cardId: string,
  trigger: CardEffectTrigger,
  coord: Coord | undefined,
  effect: CardEffect,
): EffectResolution | undefined {
  const op = boundOp("card", effect.kind);
  if (!op) {
    if (DELEGATED_OP_KINDS.has(`card/${effect.kind}`)) return undefined;
    throw new Error(`unsupported card effect "${effect.kind??""}"`);
  }
  return op.resolve({state:s,data:gd,surface:"card",trigger,sourceId:cardId,actor:playerId,coord,events:[]},{card:effect});
}

export function applyCardEffectsForTrigger(
  s: GameState,
  gd: GameData,
  playerId: string,
  cardId: string,
  trigger: CardEffectTrigger,
  coord?: Coord,
): EffectResolution[] {
  return cardEffectsForTrigger(gd, cardId, trigger)
    .map((effect) => applyCardEffect(s, gd, playerId, cardId, trigger, coord, effect))
    .filter((effect): effect is EffectResolution => !!effect);
}
