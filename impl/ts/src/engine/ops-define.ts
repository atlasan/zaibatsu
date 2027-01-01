// Effect-op types and defineOp (ADR-0027). A leaf module: type-only imports, so every
// op-*.ts can call defineOp at module top level whatever module is imported first.
// Mirror: impl/go/internal/engine/ops_registry.go.
import type {ActionCard,Block,BlockEffectDescriptor,CardEffect,ControlMarkerEffect,DefenseDie,EffectNode,EffectSelector,GameData,GameState,PendingChoice,PendingEffect,PendingElimination,SpaceEffect,SpaceModifier} from "../domain/types.ts";
import type {Coord} from "../domain/hex.ts";
import type {Action,EngineEvent} from "./index.ts";
import type {EffectResolution} from "./effects.ts";
import type {SpaceRef} from "./movement.ts";

/**
 * A content surface whose effect discriminators dispatch through the op registry. "attach-phase" is an attached
 * card's beginning/end phase effect (card attach.phaseEffects), resolved by phase-effects.ts drain (T-DATA-017);
 * "pawn-phase" is a pawn's native beginning phase effect (pawn phaseEffects, Gynoid), resolved by the same drain
 * (T-DATA-018); "space-effect" is a block space's stop effect (block spaces[].effect, Antro), resolved by
 * space-effects.ts offerSpaceEffect (T-DATA-019); "space-modifier" is a block space's continuous modifier (block
 * spaces[].modifier): the defense profile, hand size, attack skulls and Icebreaker ICE dice ask the op bound to the
 * modifier's kind through querySpaceModifier (T-DATA-020). Its ops answer queries (OpDef.query) and resolve no effect.
 * "elimination-prevention" is an attached card's elimination prevention (card attach.eliminationPrevention, Dummy):
 * prevention.ts offerEliminationPrevention opens the replacement window through the op bound to its kind, which
 * answers its own choice (T-DATA-021). "control-marker" is a pawn's control-marker effect (pawn controlMarkerEffect,
 * Idoru): control-markers.ts gainPawnControl places the new controller's marker through the op bound to its kind once
 * control changes (T-DATA-022). "card-attach" is an attached card's attachment-time effect (card effects with trigger
 * on-attach, Virus): attaching a pawn or enemy card (attach.ts) resolves its on-attach effect through the op bound to
 * its kind (T-DATA-023).
 */
export type OpSurface="block"|"card"|"attach-phase"|"pawn-phase"|"space-effect"|"space-modifier"|"elimination-prevention"|"control-marker"|"card-attach"|"control-card-phase";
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
 * The space-effect surface's effect (T-DATA-019): the authored stop effect of the space a pawn stopped on, the
 * stopping pawn and the space id. OpContext.sourceId is the block holding the space and OpContext.coord its
 * coordinate. effect is absent only when an open choice's space no longer resolves; the op choice re-validates the
 * stop before it acts. Mirror: OpSpaceStop in ops_registry.go.
 */
export interface OpSpaceStop{readonly effect?:SpaceEffect;readonly pawnId:string;readonly spaceId:string;}
/**
 * The elimination-prevention surface's effect (T-DATA-021): the authored prevention of the first attached prevention
 * card, the pawn about to be eliminated, the elimination cause and every attached card whose prevention kind has a
 * bound op (preventionCards). OpContext.sourceId is that first card and OpContext.actor the pawn's controller; there
 * is no coordinate. effect is absent only when an open choice's card no longer resolves; the op choice re-validates
 * the card before it acts. Mirror: OpPrevention in ops_registry.go.
 */
export interface OpPrevention{readonly effect?:NonNullable<NonNullable<ActionCard["attach"]>["eliminationPrevention"]>;readonly pawnId:string;readonly cause:PendingElimination["cause"];readonly cardIds:readonly string[];}
/**
 * The control-marker surface's effect (T-DATA-022): the authored control-marker effect of the pawn whose control
 * changed and the one physical control card of that pawn. OpContext.sourceId is the pawn and OpContext.actor the
 * player gaining control; there is no coordinate. gainPawnControl has already checked the card, the marker supply and
 * any previous allocation, returned that allocation and changed control. Mirror: OpControlMarker in ops_registry.go.
 */
export interface OpControlMarker{readonly effect:ControlMarkerEffect;readonly cardId:string;}
/**
 * The card-attach surface's effect (T-DATA-023): the authored on-attach effect of the card just attached and the pawn
 * it was attached to. OpContext.sourceId is the card and OpContext.actor the attaching player; there is no coordinate.
 * The attach path has already checked the attachment (including supportsAttachmentTiming), paid its cost and added the
 * card to the pawn's attachments. Mirror: OpCardAttach in ops_registry.go.
 */
export interface OpCardAttach{readonly effect:CardEffect;readonly pawnId:string;}
/**
 * The authored effect. Exactly one of block, card, phase, space, prevention, controlMarker and cardAttach is set for a
 * primitive; node is set as well when the effect was authored as a vocabulary node (block/card is then the legacy
 * descriptor nodeEffect built from it), and alone for a composer. phase is the pending attach-phase effect (its
 * authored descriptor plus the pawn and card carrying it, T-DATA-017) or the pending pawn-phase effect (its native descriptor plus the source
 * pawn, T-DATA-018). space is the stop effect of the space a pawn stopped on (T-DATA-019). prevention is the
 * elimination prevention of the pawn about to be eliminated (T-DATA-021). controlMarker is the control-marker effect
 * of the pawn whose control changed (T-DATA-022). cardAttach is the on-attach effect of the card just attached to a
 * pawn (T-DATA-023). Loaded data or the pending effect: never mutate.
 */
export type OpEffect=
  |{readonly block:TypedBlockEffect;readonly card?:undefined;readonly node?:EffectNode;readonly phase?:undefined;readonly space?:undefined;readonly prevention?:undefined;readonly controlMarker?:undefined;readonly cardAttach?:undefined}
  |{readonly card:CardEffect;readonly block?:undefined;readonly node?:EffectNode;readonly phase?:undefined;readonly space?:undefined;readonly prevention?:undefined;readonly controlMarker?:undefined;readonly cardAttach?:undefined}
  |{readonly node:EffectNode;readonly block?:undefined;readonly card?:undefined;readonly phase?:undefined;readonly space?:undefined;readonly prevention?:undefined;readonly controlMarker?:undefined;readonly cardAttach?:undefined}
  |{readonly phase:PendingEffect;readonly block?:undefined;readonly card?:undefined;readonly node?:undefined;readonly space?:undefined;readonly prevention?:undefined;readonly controlMarker?:undefined;readonly cardAttach?:undefined}
  |{readonly space:OpSpaceStop;readonly block?:undefined;readonly card?:undefined;readonly node?:undefined;readonly phase?:undefined;readonly prevention?:undefined;readonly controlMarker?:undefined;readonly cardAttach?:undefined}
  |{readonly prevention:OpPrevention;readonly block?:undefined;readonly card?:undefined;readonly node?:undefined;readonly phase?:undefined;readonly space?:undefined;readonly controlMarker?:undefined;readonly cardAttach?:undefined}
  |{readonly controlMarker:OpControlMarker;readonly block?:undefined;readonly card?:undefined;readonly node?:undefined;readonly phase?:undefined;readonly space?:undefined;readonly prevention?:undefined;readonly cardAttach?:undefined}
  |{readonly cardAttach:OpCardAttach;readonly block?:undefined;readonly card?:undefined;readonly node?:undefined;readonly phase?:undefined;readonly space?:undefined;readonly prevention?:undefined;readonly controlMarker?:undefined};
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
/**
 * A continuous query a space-modifier op may answer (T-DATA-020): the engine value the modifier of the space a pawn
 * occupies feeds. "defense-profile": defenseProfile, the pawn's defense dice; "hand-size": handSizeProfile, the
 * controller's space hand-size total; "attack-skulls": effectiveAttackSkulls, skulls added to the pawn's attack;
 * "ice-dice": spaceIceModifierAmount, the target's ICE dice change. Mirror: OpQueryName in ops_registry.go.
 */
export type OpQueryName="defense-profile"|"hand-size"|"attack-skulls"|"ice-dice";
/**
 * Asks a space-modifier op one query about the modifier of the space a pawn occupies (T-DATA-020). modifier is
 * loaded data: never mutate it. dice is set only for "defense-profile": the caller's working copy of the pawn's
 * defense dice, which the answer may update in place and return. Mirror: OpQuery in ops_registry.go.
 */
export interface OpQuery{readonly name:OpQueryName;readonly modifier:SpaceModifier;readonly dice?:DefenseDie[];}
/**
 * Answers an OpQuery. answered is false (UNANSWERED) when the op does not answer the query; then the caller adds
 * nothing. amount is the contribution of a hand-size, attack-skulls or ice-dice answer (0 otherwise); dice is the
 * defense-profile answer. Mirror: OpQueryResult in ops_registry.go (Go's zero result is UNANSWERED).
 */
export interface OpQueryResult{readonly answered:boolean;readonly amount:number;readonly dice?:DefenseDie[];}
/** The result of an op that does not answer the query asked. */
export const UNANSWERED:OpQueryResult=Object.freeze({answered:false,amount:0});
/**
 * The resolve of every query op (space-modifier, T-DATA-020): a space modifier is a continuous query answered through
 * OpDef.query, and no dispatcher resolves it as an effect. Mirror: resolveQueryOp in ops_registry.go.
 */
export function resolveQueryOp():undefined{throw new Error("a query op resolves no effect");}
/** What the surface shell does after an OpChoice resolves. */
export interface OpChoiceOutcome{
  /** a pawn that ended a normal move: its space effect is offered once the effect retires */
  readonly stoppedPawn?:string;
}
/**
 * Answers one PendingChoice kind that an op's resolve opens (surface hooks, T-DATA-017). The surface owns the
 * shell around it: resolvePhaseChoice (attach-phase), resolvePawnTheft (pawn-phase, T-DATA-018), resolveSpaceEffect
 * (space-effect, T-DATA-019) or resolveEliminationChoice (elimination-prevention, T-DATA-021) checks the choice is
 * current, runs resolve on the effect that opened it and retires that effect or choice; the phase then resumes.
 * applyActionWithEvents reaches the shell through resolveOpChoice before its legacy chain. Mirror: OpChoice in
 * ops_registry.go.
 */
export interface OpChoice{
  /** the destination spaces offered with the open choice (availableActions); absent: none */
  readonly targets?:(s:GameState,gd:GameData)=>SpaceRef[];
  /**
   * the legal responses to the open choice; when set, availableActions offers the choice with exactly these
   * responses (steal-card, T-DATA-018; space-discard, T-DATA-019; prevent-elimination, T-DATA-021); throws when
   * they cannot be listed, and availableActions then offers no option (as Go AvailableActions does on an error);
   * absent: none
   */
  readonly responses?:(s:GameState,gd:GameData)=>Action[];
  /** applies the chooser's response a to the open choice; throws to reject it atomically */
  readonly resolve:(ctx:OpContext,effect:OpEffect,choice:PendingChoice,a:Action)=>OpChoiceOutcome;
}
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
  /** catalog validatesNodes: the owning whole-block validator also checks the op as an effect node or composer step */
  readonly validatesNodes?:true;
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
  /**
   * answer the PendingChoice kinds resolve opens, keyed by kind (catalog `choice`). Only ops on a surface whose
   * hook routes choices through the registry declare them (attach-phase, T-DATA-017; pawn-phase, T-DATA-018;
   * space-effect, T-DATA-019; elimination-prevention, T-DATA-021).
   */
  readonly choices?:Readonly<Record<string,OpChoice>>;
  /**
   * answers the continuous queries of a space-modifier op (T-DATA-020); its resolve is resolveQueryOp. Exactly the ops
   * bound on space-modifier declare it, and they are primitives that never suspend and open no choice (indexOps). It
   * must not mutate state.
   */
  readonly query?:(q:OpQuery)=>OpQueryResult;
}
/** The authored target of whichever effect is set. */
export const opTarget=(e:OpEffect):string|undefined=>(e.block??e.card)?.target;
/** Freezes an op definition; called once at module top level by each op-<id>.ts. */
export function defineOp(op:OpDef):OpDef{
  return Object.freeze({...op,params:Object.freeze([...op.params]),...(op.choices?{choices:Object.freeze({...op.choices})}:{}),...(op.nodeParams?{nodeParams:Object.freeze([...op.nodeParams])}:{}),...(op.selectors?{selectors:Object.freeze([...op.selectors])}:{}),bindings:Object.freeze(op.bindings.map(b=>Object.freeze({...b,triggers:Object.freeze([...b.triggers])})))});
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
