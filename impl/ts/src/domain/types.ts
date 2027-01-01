// Zaibatsu entity types and game state â€” pure data, no I/O. Mirrors
// impl/go/internal/domain. See DOCS/domain-model.md and DOCS/parity.md.

import type { Rng } from "./rng.ts";
import type { Cybernet } from "./hex.ts";
import type { BlockLayout } from "./layout.ts";

/** A content pack id: the directory name of spec/data/<id>/, declared by its pack.json (ADR-0028). Open: any
 *  id matching pack.schema.json's packId pattern, not a closed list of games. Mirrors Go `domain.Expansion`. */
export type PackId = string;

/** The pack that owns a record (`Block`, `Pawn`, `ControlCard` `expansion`), or a pack a mode plays
 *  (`Mode.expansions`, the play set). An open pack id (T-DATA-032). */
export type Expansion = PackId;

export type Phase = "beginning" | "action" | "recycle" | "end";

export type IceValue = "none" | "low" | "medium" | "high" | "black";

export type SpaceType = "normal" | "double" | "special" | "pawn" | "effect" | "event" | "drone";

export type SlotType = "add-on" | "gadget" | "weapon" | "armor" | "module" | "mission";

export type MovementType = "steps" | "d6" | "2d6" | "hex";

export type Activation = "card" | "once-per-turn" | "none";

export type AbilityName = "search" | "delete" | "reboot" | "icebreaker";
export type GrantedAbilityName = AbilityName | "move";

export interface DefenseDie {
  value: number;
  shielded: boolean;
}

export interface SpaceModifier {
  kind: "defense" | "hand-size" | "attack" | "ice";
  amount?: number;
  dice?: DefenseDie[];
}

/** Normalized visual/source position in a block crop; not movement geometry. */
export interface SpaceLocation {
  x: number;
  y: number;
}

/** One axial coordinate on the source-layout pointy-hex grid. */
export interface SpaceGridCell {
  q: number;
  r: number;
}

/** Physical printed coverage for a space; it never changes runtime movement or capacity. */
export interface SpaceFootprint {
  shape: "hex" | "pill" | "large";
  cells: SpaceGridCell[];
}

/** Explicit finite capacity or unlimited; absent values are legacy type-derived data. */
export type ExplicitSpaceCapacity = number | "unlimited";

/** Source-facing render metadata only; never interpreted by the engine. */
export type SpaceDisplayShape = "auto" | "circle" | "capsule" | "compound";

export interface SpaceEffect {kind:"discard-attachment";cardType:"add-on"|"gadget"|"weapon"|"armor"|"mission";scope:"cybernet";optional:true;}
export interface Space {
  effect?:SpaceEffect;
  id: string;
  /** `double` remains readable for legacy data only; new canonical data uses explicit capacity. */
  type: SpaceType;
  /** Zone ids declared by the block's layout (spec/data/block-layouts.json). */
  zoneIds?: string[];
  capacity?: ExplicitSpaceCapacity;
  capacityNote?: string;
  /** Source-facing rendering only; zoneIds and capacity remain authoritative. */
  displayShape?: SpaceDisplayShape;
  /** Gameplay-space links used by executable space-to-space movement. */
  neighbors?: string[];
  pawnId?: string;
  effectId?: string;
  threatId?: string;
  location?: SpaceLocation;
  footprint?: SpaceFootprint;
  modifier?: SpaceModifier;
  /** Directional restriction: a pawn may only exit toward this edge (0=top, clockwise). */
  direction?: number;
  /** The space counts as a Central Core for anyone (Pirate Radio): Reboot may land here. */
  countsAsCore?: true;
}

/**
 * A node's `target` selector (spec/schema/effect.schema.json `vocab-selector`). Only an op that declares
 * selectors takes one (for-each: each-player, each-controlled-pawn; T-DATA-013); the engine rejects it elsewhere.
 */
export type EffectSelector="source-controller"|"source-block"|"each-player"|"each-controlled-pawn"|"adjacent-blocks"|"cybernet";
/** A node's `when` guard: a registered predicate id and its params (T-DATA-013); the node resolves only when it holds. */
export interface EffectCondition{test:string;params?:Record<string,unknown>;}
/**
 * An effect vocabulary node (spec/schema/effect.schema.json, ADR-0027, T-DATA-011): a content effect written
 * as {op, params} instead of a legacy {kind, ...} descriptor. The legacy descriptor fields are declared
 * absent (`never`) so block-slot and card-effect unions keep narrowing on `kind`. Mirror: domain.EffectNode
 * in impl/go/internal/domain/effect_node.go.
 */
export interface EffectNode{
  op:string;
  trigger?:string;
  when?:EffectCondition;
  target?:EffectSelector;
  params?:Record<string,unknown>;
  text?:string;
  kind?:never;amount?:never;markerThreshold?:never;scope?:never;optional?:never;minimumControlledPawns?:never;
}
/** A card effect written as a vocabulary node; its `trigger` is the card trigger. */
export type CardEffectNode=EffectNode&{trigger?:CardEffectTrigger};

/** A block effect: a bare source effect-id (legacy), a typed action, or an effect vocabulary node (T-DATA-011). */
export type BlockEffect = string | BlockEffectDescriptor | EffectNode;
/** The legacy typed block-effect descriptor: a bound kind plus its optional fields. */
export type BlockEffectDescriptor =
  {
    kind:
      | "place-additional-control-marker"
      | "attack-cybernet"
      | "discard-all-attachments"
      | "discard-hands-by-missions"
      | "draw-cards"
      | "eliminate-pawns"
      | "lose-bonus"
      | "release-pawns"
      | "relocate-pawns"
      | "seed-event-spaces"
      | "take-completed-mission"
      | "discard-hands-above-markers"
      | "discard-pawn-attachments"
      | "attack-pawn"
      | "place-controlled-pawn"
      | "controller-core"
      | "place-block-bonus"
      | "collect-block-bonus"
      | "gain-bonus-all-players"
      | "gain-control-card"
      | "place-pawn"
      | "sacrifice-per-player"
      | "discard-per-controlled-pawn"
      | "return-control-marker"
      | "place-neutral-pawn"
      | "area-attack"
      | "all-players"
      | "modify-ice"
      | "custom";
    markerThreshold?:number;
    scope?:"adjacent-blocks"|"cybernet"|"all-players"|"controlled-pawns"|"with-attachments"|"with-ice";
    optional?:true;
    minimumControlledPawns?:number;
    amount?: number;
    target?: string;
    text?: string;
    op?:never;
  };

export interface BlockEffects {
  inCybernet?: BlockEffect;
  underControl?: BlockEffect;
}

export type CardEffectTrigger =
  | "on-attach"
  | "on-play"
  | "begin-turn"
  | "end-turn"
  | "on-control"
  | "on-icebreak"
  | "continuous";

export interface CardEffect {
  kind:
    | "gain-control-card"
    | "gain-target-control"
    | "ban-target-add-ons"
    | "place-pawn"
    | "area-attack"
    | "all-players"
    | "modify-ice"
    | "draw-cards"
    | "gain-bonus"
    | "sacrifice-pawn"
    | "custom";
  amount?: number;
  target?: string;
  text?: string;
  trigger?: CardEffectTrigger;
  op?:never;
}
/** One authored card effect: a legacy descriptor or an effect vocabulary node (T-DATA-011). */
export type CardEffectEntry=CardEffect|CardEffectNode;

export interface SpaceArrow {from:string;to:string;}
export interface Block {
  spaceArrows?:SpaceArrow[];
  nonPlayableZoneIds?: string[];
  id: string;
  name: string;
  expansion: Expansion;
  /** Declared block layout id (spec/data/block-layouts.json); defaults to the standard 2-3-2 layout. */
  layoutId?: string;
  isCentralCore?: boolean;
  iceValue?: IceValue;
  /** Specific 1-6 die faces a successful Icebreak must match; overrides iceValue derivation. */
  iceFaces?: number[];
  /** The die face printed at each edge, E1 to E6 (Central Core 02): it picks a random direction (Shadowraiders p.9). */
  directionDice?: number[];
  /** A failed Icebreak against a Black-ICE block eliminates the attacker. */
  blackIce?: boolean;
  edges?: boolean[];
  /** Derived from each open entrance's mapped ring zone; it is not hand-authored. */
  boundarySpaces?: string[][];
  bonusFragments?: number;
  bonusCorners?: boolean[];
  spaces?: Space[];
  assetRefs?: string[];
  effects?: BlockEffects;
  provisional?: boolean;
}

export interface Movement {
  type: MovementType;
  steps?: number;
  activation: Activation;
  /** The badge gives stealth movement (Shadowraiders p.12). */
  stealth?: boolean;
}

/** Extra Delete dice that may only be assigned to a target of the class. */
export interface ClassSkulls {class:string;skulls:number;}
/** Delete may target any pawn in the Cybernet; maxSkulls limits the dice of such an attack. */
export interface DeleteRange {scope:"cybernet";maxSkulls?:number;}

export interface Ability {
  ability: AbilityName;
  activation: Activation;
  skulls?: number;
}

export interface MovementGrant {
  type: "fixed" | "d6" | "2d6" | "hex";
  amount?: number;
  stealth?: boolean;
}

export interface AbilityUse {
  ability: GrantedAbilityName;
  perTurn?: number;
  dice?: "d6";
  activation?: "card" | "once-per-turn";
}

export interface IceModifier {
  faces?: number[];
  deltaDice?: number;
  black?: boolean;
}

/** Modifiers supplied by the acting pawn, distinct from a target's ICE. */
export interface IcebreakerModifier {
  faces?: number[];
  rollDice?: number;
  black?: boolean;
  ignoresBlackIce?: boolean;
  /** Extra dice only against a block another player controls (Cracker, SR-PAWN-015). */
  opponentBlockRollDice?: number;
}

export interface ControlMarkerEffect {kind:"place-on-control-card";amount:1|2;}
export interface ControlCardMarker {playerId:string;cardId:string;amount:number;}
export interface PawnPhaseEffect {trigger:"begin-turn";kind:"steal-random-card";amount:1;scope:"cybernet";target:"another-pawn";optional:true;}
export interface Pawn {
  abilityTurn?: "any-player-turn";
  phaseEffects?:PawnPhaseEffect[];
  controlMarkerEffect?:ControlMarkerEffect;
  id: string;
  name: string;
  expansion: Expansion;
  class: string[];
  defense: DefenseDie[];
  movement: Movement;
  abilities?: Ability[];
  iceValue?: IceValue;
  iceFaces?: number[];
  icebreakerModifier?: IcebreakerModifier;
  slots?: SlotType[];
  special?: string;
  isStarter?: boolean;
  color?: string;
  /** Bonus counters a player pays to hire this mercenary; stealing it costs one more than its card holds (p.11). */
  mercCost?: number;
  /** The pawn's movement and Delete activate no threats. */
  wakesNoThreats?: true;
  skullsAgainst?: ClassSkulls[];
  deleteRange?: DeleteRange;
  /** Activated: sacrifice this pawn, then attack each pawn left in its block. */
  sacrificeAttack?: {skulls:number};
  /** Bonus counters its controller holds while controlling this pawn. */
  controlledBonus?: number;
  /** Defense faces changed on every pawn its controller controls. */
  controllerDefense?: DefenseDie[];
  /** Hand-size change for the controller. */
  handModifier?: number;
  provisional?: boolean;
  assetRefs?: string[];
  artwork?: { assetId: string; width: number; height: number; rect: { x: number; y: number; width: number; height: number }; rotation?: number };
}

export interface Attach {
  icebreakerModifier?:IcebreakerModifier;
  controllerHand?: "face-up";
  delete?: {skulls:number;activation?:"card"|"once-per-turn"};
  as: "pawn" | "enemy" | "block";
  slot?: SlotType;
  /** Target class restriction: the classes this card may attach to. */
  class?: string[];
  /** Effective target classes barred at attachment time. */
  forbiddenClasses?: string[];
  forbiddenDestinations?: "central-core"[];
  /** Abilities this attachment gives its target. */
  grants?: GrantedAbilityName[];
  /** Abilities this attachment strips from its target (the cross-marked badge). */
  removes?: GrantedAbilityName[];
  /** Bonus counters the controller holds while controlling the attachment (ADR-0036). */
  controlledBonus?: number;
  /** Movement options this attachment gives its target. */
  grantsMovement?: MovementGrant[];
  /** The attachment grants stealth-capable movement to its target. */
  grantsStealth?: boolean;
  ignoresDirectionArrows?: boolean;
  /** The attached pawn cannot be targeted by Delete abilities (SR-CARD-025). */
  deleteImmune?: true;
  /** While controlled, its controller's beginning-of-turn phase is skipped whole (SR-CARD-028, provisional). */
  skipsBeginningPhase?: true;
  /** The attached pawn may also Icebreak a placed block adjacent to its own (SR-CARD-029). */
  icebreakAdjacent?: true;
  /** Activated "Sacrifice this pawn: attack each pawn in this block" (SR-CARD-030, provisional). */
  sacrificeAttack?: { skulls: number };
  movementModifier?: number;
  phaseEffects?: PhaseEffect[];
  eliminationPrevention?: {kind:"discard-self"};
  /** Extra attachment slots this attachment grants to its target. */
  grantsSlot?: SlotType[];
  /** How the granted abilities may be used. */
  abilityUses?: AbilityUse[];
  /** Modifies the target's ICE faces, dice count, and black-ICE status. */
  iceModifier?: IceModifier;
  /** Replaces the target pawn's defense dice while the attachment remains equipped. */
  defenseOverride?: DefenseDie[];
  /** The target's ICE is treated as absent while the attachment remains equipped. */
  nullifiesIce?: boolean;
  /** Change to the number of cards drawn during recycle. */
  drawModifier?: number;
  /** Change to the controller's maximum hand size while attached. */
  handModifier?: number;
  /** Mini-block metadata for block attachments. */
  blockSpace?: { shape: "circle" | "hex" };
  /** Special on-attach effect text, e.g. "Gain control of this pawn." */
  effectText?: string;
  effectTrigger?: "on-attach" | "begin-turn" | "end-turn" | "on-control" | "on-icebreak" | "continuous";
  cost?: number;
  attackModifier?: number;
  /** Steps added to each stealth movement (Invisible Serum). */
  stealthModifier?: number;
  /** The pawn cannot use stealth movement (p.12). */
  blocksStealth?: true;
  /** Defense faces this attachment changes, after any armor. */
  defenseModifier?: DefenseDie[];
  skullsAgainst?: ClassSkulls[];
  /** Extra Delete dice per action card discarded from hand when the roll is declared (Sara Jane). */
  skullsPerDiscard?: number;
  deleteRange?: DeleteRange;
  wakesNoThreats?: true;
  /** Area attacks whose source has one of these classes do not affect the pawn (Hardsuits). */
  ignoresClassAttacks?: string[];
  /** The controller attaches cards of these classes to their pawns without paying (Runner B). */
  freeCostClasses?: string[];
  /** The controller may discard the card as a free action (Runners A, C and D). */
  discardable?: true;
  /** The pawn may only Icebreak pawns (Glitch). */
  icebreakerTargets?: "pawns";
}

/** The attributes a mission tag gives the attached pawn while it is active. */
export type MissionGrants = Pick<Attach,"movementModifier"|"handModifier"|"grants"|"grantsMovement"|"abilityUses"|"icebreakerModifier"|"delete"|"defenseModifier"|"blocksStealth"|"icebreakerTargets">;
/** Exactly one field is set. */
export interface MissionLocation {block?:string;withClass?:string;rivalPawn?:true;}
export interface MissionTag {kind:"cargo"|"mark"|"counter";name:string;class?:string[];attackDie?:4|5|6;defense?:DefenseDie[];grants?:MissionGrants;}
export interface MissionObjective {
  kind:"deliver"|"eliminate-mark"|"control-block"|"traverse"|"eliminate-count"|"survive"|"clear-threats"|"pay-at-location"|"ongoing";
  to?:"central-core";allThreats?:true;unit?:"blocks"|"spaces";count?:number;class?:string;starterOf?:string;stopEarly?:true;turns?:number;counters?:number;
}
/** The typed rule of a Mission card (Shadowraiders pp.14-19, ADR-0047). */
export interface MissionRule {
  location?:MissionLocation;
  tags:MissionTag[];
  objective:MissionObjective;
  reward?:{medals?:number;medalsByCount?:number[];pawnId?:string};
  alternative?:{kind:"discard-attached";class:string};
  sacrifice?:{kind:"attack-block"|"activate-under-control";skulls?:number};
  afterAttack?:{skulls:number};
  thenDeliver?:"central-core";
  rewardToEliminator?:true;
  stealOnElimination?:number;
}

export interface ActionCard {
  id: string;
  name: string;
  type?: "add-on" | "gadget" | "weapon" | "armor" | "module" | "mission" | "action" | "movement" | "event" | "block";
  /** Printed card classes, distinct from attachment target restrictions. */
  class?: string[];
  copies?: number;
  movement?: number;
  /** The printed steps are stealth steps for a pawn with a card-activated stealth badge (p.12). */
  movementStealth?: boolean;
  mission?: MissionRule;
  activates?: AbilityName[];
  effects?: CardEffectEntry[];
  attach?: Attach;
  assetRefs?: string[];
  summary?: string;
  provisional?: boolean;
}

/** A physical control card is distinct from the pawn or block it controls. */
export interface ControlCardPhaseEffect {trigger:"begin-turn";kind:"search-action-deck"|"discard-to-reboot";optional:true;}
export interface ControlCard {
  id: string;
  name: string;
  expansion: Expansion;
  subject: { kind: "pawn" | "block"; id: string };
  /** Printed signed hand-size change for the player holding a block control card (SR-BOARD-028). */
  handSize?: number;
  /** Printed beginning-of-turn effects of a held block control card (Google ex Machina, SR-BOARD-029). */
  phaseEffects?: ControlCardPhaseEffect[];
  /** The holder may repeat one of their own dice rolls once per turn (Arkadia). */
  rerollPerTurn?: 1;
  isStarter?: boolean;
  provisional?: boolean;
}

export interface Threat {
  id: string;
  name: string;
  type: "drone" | "token" | "mark" | "chaos";
  attackDie?: 4 | 5 | 6;
  defense?: DefenseDie[];
  copies?: number;
  effects?: string[];
  provisional?: boolean;
}

export interface MissionCard {
  id: string;
  name: string;
  tags: ("mark" | "cargo" | "counter" | "location")[];
  cost?: number;
  reward: { medals?: number; pawnId?: string };
  provisional?: boolean;
}

export interface PlayerRange {
  min: number;
  max: number;
}

export interface Mode {
  bonusCounterSupply?:number;
  id: string;
  name: string;
  expansions?: Expansion[];
  players: PlayerRange;
  allowedPlayerCounts?: number[];
  sourceId?: string;
  /** Setup steps with a registered handler, in order (T-PLAY-004). */
  setup?: string[];
  /** The Central Core blocks in play when the packs hold more than one. */
  centralCores?: string[];
  /** Printed bonus corners form no icons (Shadowraiders p.8). */
  noBonusIcons?: true;
  /** Records a pack lends to the mode, by collection; a pack without an entry lends all of them (Outbreak, p.35). */
  components?: Record<string, Record<string, string[]>>;
  /** "one-per-pack": every player starts with one starter of each pack in play (Strategic Alliance, p.42). */
  starters?: "one-per-pack";
  /** Two equal teams, one per pack, each sharing one marker supply (Cyber-Revolution, p.42). */
  teams?: true;
  /** Collected threat tokens add to the bonus counters instead of being all of them (Total War, p.39). */
  mixedCounters?: true;
  rival?: RivalRule;
  controlMarkers: Record<string, number>;
  maxHandSize?: number;
  startingHand?: number[];
  win?: string[];
  lose?: string[];
  notes?: string;
  provisional?: boolean;
}

/** An automated rival's printed numbers and components (Shadowraiders pp.26-38). */
export interface RivalRule {
  kind: "chaos" | "outbreak";
  /** Outbreak markers in play; for Chaos, the blocks that win the match. */
  markers: number;
  hand: number;
  /** ICE value of each Black ICE token. */
  iceTokens: number[];
  /** Chaos: skulls of its Delete and medals for its capture. */
  skulls?: number;
  reward?: number;
  /** Outbreak: blocks between a marker's start and the Core. */
  arm?: number;
}

/** Control-marker allotment for a player count under the given mode. */
export function controlMarkersFor(mode: Mode, n: number): number {
  return mode.controlMarkers[String(n)] ?? mode.controlMarkers.default ?? 8;
}

export interface GameData {
  /** Explicit compatibility corpus; never set by the ordinary loaders. */
  regressionFixture?: "provisional-v1";
  blocks: Block[];
  pawns: Pawn[];
  cards: ActionCard[];
  mode: Mode;
  controlCards?: ControlCard[];
  threats?: Threat[];
  missions?: MissionCard[];
  modes?: Mode[];
  /** Declared block layouts from spec/data/block-layouts.json. */
  layouts?: BlockLayout[];
}

export function blockById(data: GameData, id: string): Block | undefined {
  return data.blocks.find((b) => b.id === id);
}

export function centralCore(data: GameData): Block | undefined {
  return data.blocks.find((b) => b.isCentralCore);
}

export function pawnById(data: GameData, id: string): Pawn | undefined {
  return data.pawns.find((p) => p.id === id);
}

export interface Player {
  id: string;
  name: string;
  color: string;
  pawnId: string;
  /** The pack whose starters this player's team controls, in a team mode. */
  team?: string;
  controlMarkersTotal: number;
  controlMarkersPlaced: number;
  bonusCounters: number;
  hand: string[];
  maxHandSize: number;
  oncePerTurnUsed: Record<string, boolean>;
}

export interface RivalState {
  kind: "chaos" | "outbreak";
  hand: string[];
  /** Set while the rival's turn runs, across the decisions it causes. */
  acting?: true;
  /** Chaos: its block, the blocks it controls, the Black ICE tokens on its megacard and those still face down. */
  coord?: import("./hex.ts").Coord;
  markers?: import("./hex.ts").Coord[];
  ice?: Array<{ section: string; value: number }>;
  icePile?: number[];
  /** Outbreak: steps taken by the marker of each die value. */
  steps?: number[];
  capturedBy?: string;
  medals?: number;
}

export function markersRemaining(p: Player): number {
  return p.controlMarkersTotal - p.controlMarkersPlaced;
}

export interface UseMarker {ability:string;uses:number;}
export interface NativeUseMarker extends UseMarker {pawnId:string;}
/** Marker batches (Hacktivism, ADR-0039) list each player's placed Cybernet markers instead of pawns. */
export interface BlockSacrificeDecision {id:string;playerId:string;candidatePawnIds:string[];submitted:boolean;pawnId?:string;candidateMarkerIds?:string[];markerId?:string;}
/** kind "marker" is a control-marker sacrifice batch; absent means pawns. */
export interface PendingBlockSacrifices {blockId:string;coord:import("./hex.ts").Coord;decisions:BlockSacrificeDecision[];kind?:"marker";}
export interface BlockDiscardDecision {id:string;playerId:string;amount:number;submitted:boolean;cardIds?:string[];}
export interface PendingBlockDiscards {blockId:string;coord:import("./hex.ts").Coord;decisions:BlockDiscardDecision[];}
export interface GameState {
  bonusCounterSupply?:number;
  pendingBlockSacrifices?:PendingBlockSacrifices;
  pendingBlockDiscards?:PendingBlockDiscards;
  controlCardMarkers?:ControlCardMarker[];
  nativeUseMarkers?:NativeUseMarker[];
  unresolvedUseCards?:import("./pawn_board.ts").Attachment[];
  attachmentSerial?:number;
  rulesVersion?: "source-v25";
  /** Physical pawn pieces available outside the Cybernet. */
  reserve?: string[];
  outOfGame?: string[];
  /** The recorded starting-player roll when setup ran it (SR-SETUP-005, ADR-0033). */
  startingRoll?: StartingRoll;
  /** Each controlledBonus counter currently held, by attachment instance (ADR-0036). */
  controlledBonusGrants?: ControlledBonusGrant[];
  players: Player[];
  currentPlayer: number;
  turn: number;
  phase: Phase;
  deck: string[];
  discard: string[];
  playedCards?: string[];
  playedCardOwners?: string[];
  controlCards?: Array<{ cardId: string; ownerId: string; subject: ControlCard["subject"]; zone?: "control"|"common"|"out-of-game"; bonusPaid?: number }>;
  pendingPhase?: "beginning" | "action";
  pendingEffects?: PendingEffect[];
  pendingChoice?: PendingChoice;
  /**
   * The effect continuation stack (T-DATA-024), innermost frame last: the remainder of the effect resolutions an
   * open effect choice suspended. Absent unless an effect choice opened inside a composer, a card trigger's effect
   * list or a successful Icebreak.
   */
  effectContinuations?: EffectContinuation[];
  pendingEliminations?: PendingElimination[];
  decisionSerial?: number;
  threats?: ThreatOnBoard[];
  threatPile?: string[];
  /** Collected threat tokens in collection order: they are players' bonus counters until a loss returns them to the pile (Shadowraiders p.5). */
  collectedTokens?: string[];
  /** Completed Mission cards in front of their owners, in completion order, with the control markers on them (Shadowraiders p.19). */
  completedMissions?: CompletedMission[];
  clearedEvents?: string[];
  /** Opening blocks still to place and the seat that places next (Shadowraiders p.7). */
  pendingSetup?: {blocksLeft:number;seat:number};
  /** The automated rival of a solitaire mode (pp.26-38). */
  rival?: RivalState;
  /** Collected threat tokens add to the counter supply (Total War, p.39). */
  mixedCounters?: true;
  /** Who made the attack being resolved, kept while a prevention decision holds one of its eliminations. */
  attackCredit?: AttackCredit;
  pendingAttack?: PendingAttack;
  pendingThreats?: PendingThreatCombat;
  blockPile: string[];
  cybernet: Cybernet;
  /** Pawn ids removed from the Cybernet (a Reboot re-enters them at the core). */
  eliminated: string[];
  winnerId?: string;
  rng: Rng;
}

export interface PhaseEffect {
  trigger: "begin-turn" | "end-action";
  kind: "steal-random-card" | "discard-self" | "discard-hand" | "discard-or-sacrifice" | "discard-all-hands" | "discard-all-attachments" | "sacrifice-self" | "attack-cybernet" | "attack-chosen-block" | "activate-block-effect" | "sacrifice-and-draw" | "discard-and-relocate" | "discard-cards" | "search-action-deck" | "discard-to-reboot";
  amount?: number;
  threatMode?: "normal-movement" | "placement";
}
export interface PendingEffect extends PhaseEffect {
  source?:"pawn"|"control-card";
  scope?:"cybernet";
  target?:"another-pawn";
  optional?:true;
  id: string;
  playerId: string;
  pawnId: string;
  cardId: string;
  /** The effect the active player picked to resolve next (ADR-0029). */
  chosen?: true;
}
export interface PendingElimination {
  id: string;
  pawnId: string;
  playerId: string;
  cause: "attack" | "black-ice" | "sacrifice";
}

/**
 * One frame of the effect continuation stack (T-DATA-024): what remains of an effect resolution after a child
 * suspended on an effect choice. kind is "sequence" or "for-each" (address is the composer's node address) or
 * "card-effects" (address is "card:<cardId>:<trigger>#/effects", the card's effect list for that trigger). actor
 * and coord are the context the remainder resolves in. next is the next step index (sequence), the next position in
 * the trigger's effect list (card-effects) or the next entry of iterations (for-each), which lists every iteration
 * the for-each planned. Mirror: domain.EffectContinuation.
 */
export interface EffectContinuation {kind:"sequence"|"for-each"|"card-effects";address:string;actor:string;coord?:import("./hex.ts").Coord;next:number;iterations?:EffectIteration[];}
/** One planned for-each iteration: the actor it binds and the step index it resolves. */
export interface EffectIteration {actor:string;step:number;}

export interface CompletedMission {cardId:string;ownerId:string;markers:number;}

export interface PendingChoice {
  spaceId?:string;
  id: string;
  playerId: string;
  kind: "opening-block" | "flip-block" | "icebreak-reroll" | "discard-to-reboot" | "take-mission" | "block-detach" | "block-attack" | "steal-card" | "block-sacrifice" | "space-discard" | "block-discard" | "discard-or-sacrifice" | "relocate-pawn" | "discard-cards" | "prevent-elimination" | "place-block" | "move-path" | "effect-choice" | "search-deck" | "attack-block" | "phase-order";
  movement?: {roll:number[];budget:number;origin:{coord:import("./hex.ts").Coord;spaceId:string};movementIndex:number;movementKey:string;stealth:boolean};
  /** The failed Icebreak an open reroll decision holds (Arkadia). */
  icebreak?: {faces:number[];dice:number;black:boolean;targetId?:string};
  blockId?: string;
  reference?: import("./hex.ts").Coord;
  effectId: string;
  pawnId: string;
  cardId: string;
  amount?: number;
  cardIds?: string[];
}

export interface ThreatOnBoard {
  id: string;
  threatId: string;
  coord: import("./hex.ts").Coord;
  spaceId: string;
  status: "inactive" | "active" | "eliminated";
}

/** The roll is public before dice are assigned. Empty target ids discard a die. */
export interface PendingAttack {
  playerId: string;
  attackerIds: string[];
  coord: import("./hex.ts").Coord;
  roll: number[];
  /** Per die, the target class it is limited to, or ""; absent when no die is limited. */
  dieClasses?: string[];
}

export interface AttackCredit {playerId:string;pawnIds:string[];}

export interface PendingThreatCombat {
  coord: import("./hex.ts").Coord;
  attackerIds: string[];
  stage: "response" | "retaliation";
}

export function currentPlayer(s: GameState): Player {
  return s.players[s.currentPlayer]!;
}

export function playerById(s: GameState, id: string): Player | undefined {
  return s.players.find((p) => p.id === id);
}

/**
 * The printed starting-player procedure (SR-SETUP-005, ADR-0033): every player rolls one die, the highest roll starts
 * and play passes left. Players tied for the highest roll reroll among themselves until one is highest. `rounds` holds
 * one entry per table seat for each round; a seat that did not roll in a round holds 0. `start` is the table seat that
 * won; it becomes the first player.
 */
export interface StartingRoll {rounds:number[][];start:number;}

/**
 * One bonus counter a player holds because they control an attachment with controlledBonus (ADR-0036). instanceId
 * names the physical attachment; the grant ends when that player stops controlling it.
 */
export interface ControlledBonusGrant {instanceId:string;cardId:string;playerId:string;}
