// Effect-op types and defineOp (ADR-0027). A leaf module: type-only imports, so every
// op-*.ts can call defineOp at module top level whatever module is imported first.
// Mirror: impl/go/internal/engine/ops_registry.go.
import type {Block,BlockEffectDescriptor,CardEffect,EffectNode,GameData,GameState} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";
import type {EngineEvent} from "./index.ts";
import type {EffectResolution} from "./effects.ts";

/** A content surface whose effect discriminators dispatch through the op registry. */
export type OpSurface="block"|"card";
/** Mirrors spec/engine/ops.json; "planned" ops are catalogued and never registered. */
export type OpStatus="implemented"|"blocked";
/** Mirrors the catalog `class`: a composer has no binding and is reached only as a vocabulary node (T-DATA-011). */
export type OpClass="primitive"|"composer";
/** Mirrors the catalog `suspends`; composer steps must be "never" (no continuation stack yet, T-DATA-024). */
export type OpSuspension="never"|"pending-choice"|"batch";
/** The legacy typed block descriptor an op resolves (a vocabulary node is adapted to it by nodeEffect). */
export type TypedBlockEffect=BlockEffectDescriptor;
/** One data discriminator (surface, kind) bound to an op; validateDeclaredOps enforces triggers for block slots (T-DATA-009). */
export interface OpBinding{readonly surface:OpSurface;readonly kind:string;readonly triggers:readonly string[];}
/**
 * The authored effect. Exactly one of block and card is set for a primitive; node is set as well when the
 * effect was authored as a vocabulary node (block/card is then the legacy descriptor nodeEffect built from
 * it), and alone for a composer. Loaded data: never mutate.
 */
export type OpEffect=
  |{readonly block:TypedBlockEffect;readonly card?:undefined;readonly node?:EffectNode}
  |{readonly card:CardEffect;readonly block?:undefined;readonly node?:EffectNode}
  |{readonly node:EffectNode;readonly block?:undefined;readonly card?:undefined};
/** Everything a resolver may read or write. Randomness: ctx.state.rng only. */
export interface OpContext{
  readonly state:GameState;readonly data:GameData;readonly surface:OpSurface;
  /** block: "inCybernet" | "underControl" | "" (direct applyBlockEffect); card: caller trigger */
  readonly trigger:string;
  /** block id under coord, or the card id */
  readonly sourceId:string;
  /** block: owner of the placed block ("" if none); card: the playing player */
  readonly actor:string;
  /** block: always set; card: caller-supplied, may be absent */
  readonly coord?:Coord;
  readonly events:EngineEvent[];
}
/** Whether an op's effect may appear in official content for a use ("search"); T-DATA-006. */
export interface OpEligibility{readonly use:"search";readonly block:Block;readonly effect:TypedBlockEffect;}
export interface OpDef{
  readonly id:string;readonly status:OpStatus;
  /** catalog class; a composer has no bindings */
  readonly class:OpClass;
  /** catalog suspends */
  readonly suspends:OpSuspension;
  /**
   * the catalog params property names other than trigger, sorted: the only params a vocabulary node naming
   * this op may set (nodeEffect), so a node cannot carry a descriptor field the op does not take
   */
  readonly params:readonly string[];
  /** a composer's params holding child nodes (catalog nodeParams), e.g. ["steps"] */
  readonly nodeParams?:readonly string[];
  readonly bindings:readonly OpBinding[];
  /** absent: never eligible (T-DATA-006) */
  readonly eligible?:(q:OpEligibility)=>boolean;
  /** reserve counters the placement awards (T-DATA-006) */
  readonly demand?:(s:GameState,effect:TypedBlockEffect)=>number;
  /** Throws where the Go resolver returns an error. */
  readonly resolve:(ctx:OpContext,effect:OpEffect)=>EffectResolution|undefined;
}
/** The authored target of whichever effect is set. */
export const opTarget=(e:OpEffect):string|undefined=>(e.block??e.card)?.target;
/** Freezes an op definition; called once at module top level by each op-<id>.ts. */
export function defineOp(op:OpDef):OpDef{
  return Object.freeze({...op,params:Object.freeze([...op.params]),...(op.nodeParams?{nodeParams:Object.freeze([...op.nodeParams])}:{}),bindings:Object.freeze(op.bindings.map(b=>Object.freeze({...b,triggers:Object.freeze([...b.triggers])})))});
}
