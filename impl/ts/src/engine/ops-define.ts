// Effect-op types and defineOp (ADR-0027). A leaf module: type-only imports, so every
// op-*.ts can call defineOp at module top level whatever module is imported first.
// Mirror: impl/go/internal/engine/ops_registry.go.
import type {Block,BlockEffectDescriptor,CardEffect,EffectNode,EffectSelector,GameData,GameState} from "../domain/types.ts";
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
  /**
   * the node address of the effect node being resolved, "<surface>:<recordId>:<trigger>#<json-pointer>"
   * (effect-choice.ts): set for a block slot or card effect and passed down to composer children with their own
   * pointer; absent for a direct applyBlockEffect and for a legacy descriptor. An effect choice records it to
   * re-resolve its node (T-DATA-014)
   */
  readonly address?:string;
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
  /**
   * catalog actorScoped: the op reads the actor from OpContext.actor only, so a composer that iterates a
   * selector (for-each) may rebind the actor per iteration (T-DATA-013)
   */
  readonly actorScoped?:boolean;
  /**
   * the node target selectors the op accepts, sorted (catalog selectors). An op with selectors requires a node
   * target from them; any other op takes no target (T-DATA-013). Composers only.
   */
  readonly selectors?:readonly EffectSelector[];
  readonly bindings:readonly OpBinding[];
  /** absent: never eligible (T-DATA-006) */
  readonly eligible?:(q:OpEligibility)=>boolean;
  /**
   * the reserve counters the effect awards: the block placement preview reads it for a bound block kind
   * (T-DATA-006) and for-each sums it over its iterations before mutating (T-DATA-013)
   */
  readonly demand?:(s:GameState,effect:OpEffect)=>number;
  /** Throws where the Go resolver returns an error. */
  readonly resolve:(ctx:OpContext,effect:OpEffect)=>EffectResolution|undefined;
}
/** The authored target of whichever effect is set. */
export const opTarget=(e:OpEffect):string|undefined=>(e.block??e.card)?.target;
/** Freezes an op definition; called once at module top level by each op-<id>.ts. */
export function defineOp(op:OpDef):OpDef{
  return Object.freeze({...op,params:Object.freeze([...op.params]),...(op.nodeParams?{nodeParams:Object.freeze([...op.nodeParams])}:{}),...(op.selectors?{selectors:Object.freeze([...op.selectors])}:{}),bindings:Object.freeze(op.bindings.map(b=>Object.freeze({...b,triggers:Object.freeze([...b.triggers])})))});
}

/**
 * One registered `when` predicate (T-DATA-013): a node condition {test, params} names it by id. Exported as
 * `predicate` from its own predicate-<id>.ts and listed in ops-index.ts builtinPredicates(); the registry must
 * equal the catalog `predicates` (impl/ts/test/ops-catalog.test.ts). Mirror: PredicateDef in ops_registry.go.
 */
export interface PredicateDef{
  readonly id:string;
  /** the catalog predicate params property names, sorted: the only params a condition may set */
  readonly params:readonly string[];
  /**
   * Throws on invalid param values (names outside params are rejected before it runs), with the message tail
   * after `effect node op "<op>" when "<id>" `.
   */
  readonly check:(params:Readonly<Record<string,unknown>>)=>void;
  /** Evaluates the predicate in ctx on params check accepted. It must not mutate state. */
  readonly test:(ctx:OpContext,params:Readonly<Record<string,unknown>>)=>boolean;
}
/** Freezes a predicate definition; called once at module top level by each predicate-<id>.ts. */
export function definePredicate(predicate:PredicateDef):PredicateDef{
  return Object.freeze({...predicate,params:Object.freeze([...predicate.params])});
}
