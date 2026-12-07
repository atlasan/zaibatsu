import type {EngineEvent} from "./index.ts";
import {DELEGATED_OP_KINDS,boundOp,checkCondition,conditionHolds,registeredOp} from "./ops-registry.ts";
import type {OpContext,OpDef,OpEffect,OpSurface} from "./ops-define.ts";
import {blockSlotAddress,cardEffectAddress,suspendingCardEffectError} from "./effect-choice.ts";
import {decodeEffectNode} from "../domain/effect-node.ts";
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
  type BlockEffectDescriptor,
  type CardEffect,
  type CardEffectEntry,
  type CardEffectTrigger,
  type EffectNode,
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
  | { kind: "gain-bonus"; playerId: string; amount: number }
  /**
   * A composed resolution: a `sequence` (T-DATA-011) lists its defined step resolutions in order; a `for-each`
   * (T-DATA-013) lists every iteration's, in iteration order.
   */
  | { kind: "sequence" | "for-each"; steps: EffectResolution[] }
  /** An effect choice (`choice`, `optional`) opened a PendingChoice and nothing else happened yet (T-DATA-014). */
  | { kind: "pending-effect-choice" };

/**
 * Flattens a resolution into its primitive resolutions in order: a composed resolution (`sequence`,
 * `for-each`) contributes its steps' leaves, undefined contributes nothing, and any other resolution is its
 * own single leaf. Callers that emit caller events for a resolution kind iterate the leaves (T-DATA-011).
 * Mirror: effectLeaves in effects.go.
 */
export function effectLeaves(r:EffectResolution|undefined):EffectResolution[]{
  if(!r)return [];
  return r.kind==="sequence" || r.kind==="for-each"?r.steps.flatMap(effectLeaves):[r];
}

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
 * guards direct callers. A kind-less effect stays inert, as Go's Kind == "" does. A vocabulary node
 * resolves through resolveEffectNode (T-DATA-011).
 */
function applyTypedBlockEffect(
  s: GameState,
  gd: GameData,
  coord: Coord,
  trigger: BlockEffectTrigger | "",
  effect: Exclude<BlockEffect, string> | undefined,
  events:EngineEvent[],
): EffectResolution | undefined {
  if (!effect || (!effect.kind && effect.op === undefined)) return undefined;
  const placed = s.cybernet.at(coord);
  const ctx:OpContext={state:s,data:gd,surface:"block",trigger,sourceId:placed?.blockId ?? "",actor:placed?.ownerId ?? "",coord,events,...(placed && trigger?{address:blockSlotAddress(placed.blockId,trigger)}:{})};
  if (effect.op !== undefined) return resolveEffectNode(ctx, effect);
  const op = boundOp("block", effect.kind);
  if (!op) throw new Error(`unsupported block effect "${effect.kind}"`);
  return op.resolve(ctx,{block:effect});
}

export type NodeParamType="integer"|"string"|"boolean";
/**
 * The legacy descriptor fields a primitive node's params may set on each vocabulary-node surface (the descriptor's
 * fields other than kind; a card node's trigger is the node trigger). attach-phase has none: no node is authored
 * there (T-DATA-017). Mirror: nodeParamFields in effects.go.
 */
export const NODE_PARAM_FIELDS:Readonly<Partial<Record<OpSurface,Readonly<Record<string,NodeParamType>>>>>={
  block:{amount:"integer",markerThreshold:"integer",minimumControlledPawns:"integer",optional:"boolean",scope:"string",target:"string",text:"string"},
  card:{amount:"integer",target:"string",text:"string"},
};

/** One primitive node param checked as its descriptor field type; 0, false and "" are rejected (T-DATA-016). */
function nodeParamValue(opId:string,name:string,type:NodeParamType,value:unknown):unknown{
  const ok=type==="integer"?Number.isInteger(value) && Math.abs(value as number)<=2**53:typeof value===type;
  if(!ok)throw new Error(`effect node op "${opId}" param "${name}" must be ${type==="integer"?"an":"a"} ${type}`);
  if(value===0 || value===false || value==="")throw new Error(`effect node op "${opId}" param "${name}" is 0, false or "": the mirrors cannot tell it from absent (T-DATA-016)`);
  return value;
}

/**
 * Adapts a vocabulary node for resolution on a surface (T-DATA-011). A primitive node becomes the legacy
 * descriptor of the op's binding on that surface, copying only the params present (each must be one of
 * op.params, so a node cannot carry a descriptor field its op does not take), so op resolvers stay untouched;
 * a composer receives the node itself. A `when` must name a registered predicate with valid params
 * (checkCondition); a node `target` must be one of the op's selectors, and an op with selectors requires one
 * (T-DATA-013); ops without selectors (every primitive) take no target, so their default target applies. An
 * empty target or trigger counts as absent, as Go's zero value does (the decoders reject "" in authored
 * data). Mirror: nodeEffect in effects.go.
 */
export function nodeEffect(surface:OpSurface,node:EffectNode):{op:OpDef;effect:OpEffect}{
  const op=registeredOp(node.op);
  if(!op)throw new Error(`unsupported effect op "${node.op}"`);
  if(node.when!==undefined)checkCondition(node.op,node.when);
  const selectors=op.selectors??[],list=selectors.join(", ");
  if(node.target && !selectors.length)throw new Error(`effect node op "${node.op}" takes no target selector`);
  if(!node.target && selectors.length)throw new Error(`effect node op "${node.op}" needs a target selector (${list})`);
  if(node.target && !selectors.includes(node.target))throw new Error(`effect node op "${node.op}" target "${node.target}" is not one of its selectors (${list})`);
  if(op.class==="composer")return {op,effect:{node}};
  const kind=op.bindings.find(b=>b.surface===surface)?.kind;
  if(!kind)throw new Error(`op "${node.op}" is not bound on the ${surface} surface`);
  const values:Record<string,unknown>={};
  const params=node.params??{};
  for(const name of Object.keys(params).sort()){
    if(!op.params.includes(name))throw new Error(`effect node op "${node.op}" takes no param "${name}"`);
    const type=NODE_PARAM_FIELDS[surface]?.[name];
    if(!type)throw new Error(`effect node op "${node.op}" has no ${surface} param "${name}"`);
    values[name]=nodeParamValue(node.op,name,type,params[name]);
  }
  if(surface==="card"){
    const card={kind,...values,...(node.trigger?{trigger:node.trigger}:{})} as CardEffect;
    return {op,effect:{card,node}};
  }
  return {op,effect:{block:{kind,...values} as BlockEffectDescriptor,node}};
}

/**
 * Resolves one vocabulary node in ctx: a primitive through its bound op, a composer through its own resolver.
 * A node whose `when` does not hold in ctx resolves to undefined without running its op (T-DATA-013).
 * Mirror: resolveEffectNode in effects.go.
 */
export function resolveEffectNode(ctx:OpContext,node:EffectNode):EffectResolution|undefined{
  const {op,effect}=nodeEffect(ctx.surface,node);
  if(!conditionHolds(ctx,node))return undefined;
  return op.resolve(ctx,effect);
}

/**
 * A composer node's node params (op.nodeParams, in order) as child nodes: each must be a non-empty array of
 * nodes, and a composer takes no other params in Phase 4. Mirror: composerSteps in effects.go.
 */
export function composerSteps(op:OpDef,node:EffectNode):EffectNode[]{
  const allowed=new Set(op.nodeParams??[]),params=node.params??{};
  for(const name of Object.keys(params).sort())if(!allowed.has(name))throw new Error(`composer "${op.id}" has no param "${name}"`);
  const out:EffectNode[]=[];
  for(const name of op.nodeParams??[]){
    const items=params[name];
    if(!Array.isArray(items) || !items.length)throw new Error(`composer "${op.id}" needs a non-empty ${name} list of effect nodes`);
    for(const item of items){
      try{out.push(decodeEffectNode(item));}
      catch(error){throw new Error(`composer "${op.id}" ${name}: ${(error as Error).message}`);}
    }
  }
  return out;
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

/** The indices of the card's effects for trigger (absent: "on-play"), in order. */
function cardEffectsForTrigger(
  gd: GameData,
  cardId: string,
  trigger: CardEffectTrigger,
): number[] {
  const card = gd.cards.find((entry) => entry.id === cardId);
  return (card?.effects ?? []).flatMap((effect, index) => (effect.trigger || "on-play") === trigger ? [index] : []);
}

/**
 * Dispatches one authored card effect through the op registry (ADR-0027). A delegated kind is
 * skipped (none since T-DATA-023: card gain-target-control is bound to its op, which resolves
 * nothing on the card surface); any other kind with no bound op (reserved or unknown) fails
 * closed (T-DATA-009). A vocabulary node resolves through
 * resolveEffectNode (T-DATA-011), addressed by the effect's index (T-DATA-014).
 */
function applyCardEffect(
  s: GameState,
  gd: GameData,
  playerId: string,
  cardId: string,
  trigger: CardEffectTrigger,
  coord: Coord | undefined,
  index: number,
  effect: CardEffectEntry,
): EffectResolution | undefined {
  const ctx:OpContext={state:s,data:gd,surface:"card",trigger,sourceId:cardId,actor:playerId,coord,address:cardEffectAddress(cardId,trigger,index),events:[]};
  if (effect.op !== undefined) return resolveEffectNode(ctx, effect);
  const op = boundOp("card", effect.kind);
  if (!op) {
    if (DELEGATED_OP_KINDS.has(`card/${effect.kind}`)) return undefined;
    throw new Error(`unsupported card effect "${effect.kind??""}"`);
  }
  return op.resolve(ctx,{card:effect});
}

export function applyCardEffectsForTrigger(
  s: GameState,
  gd: GameData,
  playerId: string,
  cardId: string,
  trigger: CardEffectTrigger,
  coord?: Coord,
): EffectResolution[] {
  const indices = cardEffectsForTrigger(gd, cardId, trigger), out: EffectResolution[] = [];
  for (const [k, index] of indices.entries()) {
    const effect = gd.cards.find((entry) => entry.id === cardId)!.effects![index]!;
    const resolution = applyCardEffect(s, gd, playerId, cardId, trigger, coord, index, effect);
    // An open effect choice must be the trigger's last effect (construction enforces it, T-DATA-014).
    if (resolution?.kind === "pending-effect-choice" && k < indices.length - 1) throw new Error(`card ${cardId}: ${suspendingCardEffectError(registeredOp(effect.op!)!, trigger).message}`);
    if (resolution) out.push(resolution);
  }
  return out;
}
