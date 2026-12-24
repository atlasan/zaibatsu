import { createHash } from "node:crypto";
import opsCatalog from "../../spec/engine/ops.json";
import { surfaceKinds } from "../ops-lib.ts";
import { compileBlockDraft } from "./block-draft";

/** An open content pack id (T-DATA-032): spec/data/<pack>/pack.json. Drafts take it from the asset's catalog game (T-DATA-040). */
export type Expansion = string;
export type ResourceType = "block" | "action-card";
export type EdgeList = [boolean, boolean, boolean, boolean, boolean, boolean];
export type BoundarySpaces = [string[], string[], string[], string[], string[], string[]];
export type ZoneId = "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "h7";
export const STANDARD_BLOCK_LAYOUT_ID = "standard-seven-zone-2-3-2-pointy" as const;
export const LEGACY_BLOCK_LAYOUT_ID = "standard-seven-small-hex-grid" as const;
export const STANDARD_ZONE_IDS: ZoneId[] = ["h1", "h2", "h3", "h4", "h5", "h6", "h7"];
const legacyCellToZone: Record<string, ZoneId> = { "0,0": "h1", "0,-1": "h2", "1,-1": "h3", "1,0": "h4", "0,1": "h5", "-1,1": "h6", "-1,0": "h7" };

/** A spec/assets/manifest.json record. `game` is the content pack of its artifact in the source catalog; the editor
 * server sets it on every asset it serves (T-DATA-040) and the manifest itself does not carry it. */
export interface AssetRecord { assetId: string; artifactId: string; page: number; kind: string; game?: Expansion; outputs?: { png?: string; webp?: string }; }
export type EditorSpaceType = "normal" | "special" | "pawn" | "effect";
export type SpaceCapacity = number | "unlimited";
/** Source-facing rendering only; gameplay is always defined by zoneIds and capacity. */
export type SpaceDisplayShape = "auto" | "circle" | "capsule" | "compound";
export interface GridCell { q: number; r: number; }
/** Legacy session-only source layout; migrated to zoneIds when a session is read. */
export interface LegacyFootprint { shape?: "hex" | "pill" | "large"; cells?: GridCell[]; }

export type SpaceModifierKind = "defense" | "hand-size" | "attack" | "ice";
/**
 * Effect kinds the editor accepts and offers, per surface, read from the spec/engine/ops.json bindings
 * (T-DATA-010) instead of hand-written copies; tools/ops-lib.ts holds the bindings equal to the schema enums.
 * The browser UIs fetch the same lists from GET /api/effect-kinds. The *Kind type unions stay hand-written.
 */
export const EFFECT_KINDS = {
  block: surfaceKinds(opsCatalog, "block"),
  card: surfaceKinds(opsCatalog, "card"),
  attachPhase: surfaceKinds(opsCatalog, "attach-phase"),
  spaceModifier: surfaceKinds(opsCatalog, "space-modifier"),
  spaceEffect: surfaceKinds(opsCatalog, "space-effect"),
} as const;
export function effectKindCatalog(): typeof EFFECT_KINDS { return EFFECT_KINDS; }
export type BlockEffectKind = "discard-hands-above-markers" | "place-block-bonus" | "collect-block-bonus" | "discard-pawn-attachments" | "attack-pawn" | "place-controlled-pawn" | "controller-core" | "gain-bonus-all-players" | "gain-control-card" | "place-pawn" | "place-neutral-pawn" | "sacrifice-per-player" | "discard-per-controlled-pawn" | "return-control-marker" | "area-attack" | "all-players" | "modify-ice" | "custom";
export type BlockEffect = string | { kind: BlockEffectKind;markerThreshold?:number;scope?:"adjacent-blocks"|"cybernet";optional?:true; minimumControlledPawns?:number;amount?: number; target?: string; text?: string };
export interface EditorSpace {
  id: string;
  type: EditorSpaceType;
  /** One or more standard internal placement hexes owned by this gameplay space. */
  zoneIds: ZoneId[];
  /** Positive finite capacity, or unlimited. New finite spaces default to zoneIds.length. */
  capacity: SpaceCapacity;
  capacityNote?: string;
  /** Gameplay-space links used by runtime step movement; source review still governs maturity. */
  neighbors: string[];
  displayShape?: SpaceDisplayShape;
  pawnId?: string;
  effectId?: string;
  effect?:{kind:"discard-attachment";cardType:"add-on"|"gadget";scope:"cybernet";optional:true};
  /** Cross-edge exit restriction; 0 is top, then clockwise. */
  direction?: number;
  modifier?: { kind: SpaceModifierKind; amount?: number; dice?:Array<{value:number;shielded:boolean}> };
}

export interface BlockRecord {
  spaceArrows?:Array<{from:string;to:string}>;
  nonPlayableZoneIds?:ZoneId[];
  id: string; name: string; expansion: Expansion; layoutId: typeof STANDARD_BLOCK_LAYOUT_ID;
  /** Legacy engine fallback, derived from authored faces by the editor. */
  iceValue?: "none" | "low" | "medium" | "high" | "black";
  iceFaces?: number[];
  blackIce?: boolean;
  isCentralCore?: boolean;
  bonusFragments: number; bonusCorners: EdgeList; edges: EdgeList; boundarySpaces: BoundarySpaces;
  spaces: EditorSpace[]; effects?: { inCybernet?: BlockEffect; underControl?: BlockEffect }; assetRefs: string[]; provisional: boolean;
}
export interface GeometryTransform { offsetX: number; offsetY: number; scale: number; }
export interface GeometryOverride { assetId: string; layoutId: typeof STANDARD_BLOCK_LAYOUT_ID; note: string; transform: GeometryTransform; }
export interface KnowledgeRelationHint { type: string; toEntryId: string; note?: string; }
export interface KnowledgeHints { tags?: string[]; relationHints?: KnowledgeRelationHint[]; }
export interface BlockDocument {
  id: string; resourceType: "block"; title: string; status: "draft" | "review" | "verified";
  source: { assetId: string }; block: BlockRecord;
  provenance: { primaryArtifactId: string; page: number; locator: string; notes?: string };
  annotations: string[]; knowledge?: KnowledgeHints; geometryOverride?: GeometryOverride;
  /** Set by migration whenever a pre-2-3-2 session needs source review. */
  geometryReviewRequired?: boolean;
}

export type CardAbility = "search" | "delete" | "reboot" | "icebreaker";
export type GrantableAbility = CardAbility | "move";
export type CardSlot = "add-on" | "gadget" | "weapon" | "armor" | "module" | "mission";
export interface MovementValue { type: "fixed" | "d6" | "2d6" | "hex"; amount?: number; stealth?: boolean; }
export interface AbilityUse { ability: GrantableAbility; perTurn?: number; dice?: "d6"; activation?: "card" | "once-per-turn"; }
export type CardEffectKind = "gain-control-card" | "gain-target-control" | "ban-target-add-ons" | "place-pawn" | "area-attack" | "all-players" | "modify-ice" | "draw-cards" | "gain-bonus" | "sacrifice-pawn" | "custom";
export interface CardEffect { kind: CardEffectKind; amount?: number; target?: string; text?: string; trigger?: "on-attach" | "on-play" | "begin-turn" | "end-turn" | "on-control" | "on-icebreak" | "continuous"; }
export interface CardAttach {
  delete?:{skulls:number;activation?:"card"|"once-per-turn"};
  eliminationPrevention?: {kind:"discard-self"};
  phaseEffects?: Array<{trigger:"begin-turn"|"end-action";kind:"activate-block-effect"|"discard-self"|"discard-hand"|"discard-or-sacrifice"|"sacrifice-and-draw"|"discard-and-relocate"|"discard-cards"|"discard-all-hands"|"discard-all-attachments"|"sacrifice-self"|"attack-cybernet"|"attack-chosen-block";amount?:number;threatMode?:"normal-movement"|"placement"}>;
  as?: "pawn" | "enemy" | "block"; slot?: CardSlot; class?: string[]; forbiddenClasses?: string[]; forbiddenDestinations?: "central-core"[]; controllerHand?: "face-up";
  grants?: GrantableAbility[]; removes?: GrantableAbility[]; grantsMovement?: MovementValue[]; grantsStealth?: boolean; ignoresDirectionArrows?: boolean; deleteImmune?: true; skipsBeginningPhase?: true; icebreakAdjacent?: true; sacrificeAttack?: { skulls: number }; movementModifier?: number; grantsSlot?: CardSlot[];
  icebreakerModifier?: {faces?:number[];rollDice?:number;black?:boolean;ignoresBlackIce?:boolean};
  abilityUses?: AbilityUse[]; iceModifier?: { faces?: number[]; deltaDice?: number; black?: boolean };
  defenseOverride?: Array<{ value: number; shielded: boolean }>; nullifiesIce?: boolean;
  drawModifier?: number; handModifier?: number; attackModifier?: number; blockSpace?: { shape?: "circle" | "hex" };
  effectText?: string; effectTrigger?: "on-attach" | "begin-turn" | "end-turn" | "on-control" | "on-icebreak" | "continuous"; cost?: number;
}
export interface ActionCardRecord {
  id: string; name: string; type?: CardSlot | "action" | "movement" | "event" | "block"; class?: string[];
  expansion: Expansion; copies: number; summary?: string;
  movement?: number; movements?: MovementValue[]; activates?: CardAbility[]; effects?: CardEffect[]; attach?: CardAttach;
  assetRefs: string[]; provisional: boolean;
}
export interface CardVisionReview { confidence: number; reviewRequired: boolean; reasons: string[]; proposals?: Record<string, unknown>; acceptedFields?: string[]; rejectedFields?: string[]; copyGroupCandidates?: string[]; }
export interface ActionCardDocument { id: string; resourceType: "action-card"; title: string; status: "draft" | "review" | "verified"; source: { assetId: string }; actionCard: ActionCardRecord; transcription: { printedText: string; reviewerConfirmed: boolean; duplicateGroupConfirmed: boolean; vision?: CardVisionReview }; provenance: { primaryArtifactId: string; page: number; locator: string; notes?: string }; annotations: string[]; knowledge?: KnowledgeHints; }
export type EditorDocument = BlockDocument | ActionCardDocument;
export interface EditorSession { sessionVersion: 1 | 2 | 3 | 4; projectId: string; assetManifestPath: "spec/assets/manifest.json"; documents: EditorDocument[]; history: Array<{ at: string; operation: "create" | "update" | "validate" | "export"; documentId: string; summary?: string }>; }

export interface BlockLayoutZone { id: ZoneId; q: number; r: number; x: number; y: number; touches: ZoneId[]; }
/** Each outer entrance targets its nearest standardized ring placement hex. */
export interface BlockLayoutEdge { id: string; x: number; y: number; zoneId: ZoneId; }
export interface BlockLayout { id: typeof STANDARD_BLOCK_LAYOUT_ID; name: string; smallHexCount: 7; outerHex: { vertices: Array<{ id: string; x: number; y: number }> }; corners: Array<{ id: string; x: number; y: number }>; edges: BlockLayoutEdge[]; zoneShape: { width: number; height: number }; zones: BlockLayoutZone[]; }
export interface HexVisionSpace { kind?: string; suggestedZoneIds?: ZoneId[]; suggestionConfidence?: number; pawnHome?: boolean; }
export interface HexVisionTile {
  asset: string; center?: [number, number]; inradius?: number; vertices?: Array<[number, number]>;
  edges?: boolean[]; whiteCorners?: boolean[]; bonusCorners?: boolean[]; spaces?: HexVisionSpace[];
  iceCorner?: { corner?: number; dice?: number; black?: boolean } | null;
  iceDiceCandidates?: Array<{ face?: number; role?: string; zone?: string; shielded?: boolean }>;
  symbols?: { defense?: Array<{ zone?: string; value?: number; shielded?: boolean }>; handSize?: Array<{ zone?: string; amount?: number }>; arrows?: Array<{ from?: string; to?: string }>; pawnHomes?: string[][] };
  zoneSamples?: Array<{ zone?: string; whiteFraction?: number }>;
}

export function defaultCapacity(type: EditorSpaceType, zoneIds: ZoneId[]): SpaceCapacity { return (type === "special" || type === "pawn") ? "unlimited" : Math.max(1, zoneIds.length); }
export function derivedIceValue(iceFaces: number[] | undefined, blackIce = false): BlockRecord["iceValue"] {
  if (blackIce) return "black";
  const count = iceFaces?.length ?? 0;
  return count === 0 ? "none" : count === 1 ? "high" : count === 2 ? "medium" : "low";
}
export function legacyIceFaces(iceValue: BlockRecord["iceValue"]): number[] {
  return iceValue === "low" ? [4, 5, 6] : iceValue === "medium" ? [5, 6] : iceValue === "high" || iceValue === "black" ? [6] : [];
}
export function zonesTouch(layout: BlockLayout, left: ZoneId, right: ZoneId): boolean { return layout.zones.find((zone) => zone.id === left)?.touches.includes(right) ?? false; }
export function isConnectedZoneSet(zoneIds: ZoneId[], layout: BlockLayout): boolean {
  if (zoneIds.length < 2) return true;
  const wanted = new Set(zoneIds); const reached = new Set<ZoneId>([zoneIds[0]!]); const queue = [zoneIds[0]!];
  while (queue.length) { const current = queue.shift()!; for (const next of layout.zones.find((zone) => zone.id === current)?.touches ?? []) if (wanted.has(next) && !reached.has(next)) { reached.add(next); queue.push(next); } }
  return reached.size === wanted.size;
}
export function derivedDisplayShape(space: Pick<EditorSpace, "zoneIds" | "displayShape">, layout: BlockLayout): Exclude<SpaceDisplayShape, "auto"> {
  if (space.displayShape && space.displayShape !== "auto") return space.displayShape;
  if (!isConnectedZoneSet(space.zoneIds, layout)) return "compound";
  return space.zoneIds.length === 2 ? "capsule" : "circle";
}
export function inferNeighbors(spaces: EditorSpace[], layout: BlockLayout): EditorSpace[] {
  return spaces.map((space) => ({ ...space, neighbors: spaces.filter((other) => other.id !== space.id && space.zoneIds.some((left) => other.zoneIds.some((right) => zonesTouch(layout, left, right)))).map((other) => other.id).sort() }));
}
export function isCapacityOverride(space: EditorSpace): boolean { return space.capacity !== defaultCapacity(space.type, space.zoneIds); }
/** Boundary-space links are derived: entrance E1..E6 follows the layout edge's zoneId. */
export function deriveBoundarySpaces(block: Pick<BlockRecord, "edges" | "spaces">, layout: BlockLayout): BoundarySpaces {
  return layout.edges.map((edge, index) => {
    if (!block.edges[index]) return [];
    const owner = block.spaces.find((space) => space.zoneIds.includes(edge.zoneId));
    return owner ? [owner.id] : [];
  }) as BoundarySpaces;
}

/** Deterministic manual starting point: one ordinary gameplay space per placement hex. */
export function prefillSevenZones(document: BlockDocument, layout: BlockLayout): BlockDocument {
  const spaces = STANDARD_ZONE_IDS.map((zoneId) => ({ id: zoneId, type: "normal" as const, zoneIds: [zoneId], capacity: 1, displayShape: "auto" as const, neighbors: [] }));
  const block = { ...document.block, nonPlayableZoneIds:[],spaceArrows:[], spaces: inferNeighbors(spaces, layout) };
  return { ...document, block: { ...block, boundarySpaces: deriveBoundarySpaces(block, layout) } };
}

/**
 * Applies a HexVision review draft. Overlapping zones, unread ICE faces, and
 * proposals on zones already marked non-playable stay unresolved. The draft
 * never writes canonical data and never invents an effect or a pawn id.
 */
export function applyVisionPrefill(document: BlockDocument, layout: BlockLayout, vision: HexVisionTile): BlockDocument {
  const draft = compileBlockDraft(vision, vision.zoneSamples);
  const blocked = new Set<ZoneId>(document.block.nonPlayableZoneIds ?? []);
  const unresolved = [...draft.unresolved];
  const kept: EditorSpace[] = [];
  for (const space of draft.spaces) {
    if (space.zoneIds.some((zoneId) => blocked.has(zoneId))) { unresolved.push("zone proposal overlaps a non-playable zone and was left unresolved"); continue; }
    kept.push({ id: space.id, type: space.type, zoneIds: space.zoneIds, capacity: space.capacity, displayShape: space.displayShape, neighbors: [], ...(space.modifier ? { modifier: space.modifier } : {}) });
  }
  const claimed = new Set(kept.flatMap((space) => space.zoneIds));
  const nonPlayable = [...blocked, ...draft.nonPlayableZoneIds.filter((zoneId) => !claimed.has(zoneId) && !blocked.has(zoneId))];
  nonPlayable.sort((left, right) => STANDARD_ZONE_IDS.indexOf(left) - STANDARD_ZONE_IDS.indexOf(right));
  const keptIds = new Set(kept.map((space) => space.id));
  const sawCorner = vision.iceCorner != null;
  const bonusRead = vision.bonusCorners?.length === 6 || vision.whiteCorners?.length === 6;
  const block = {
    ...document.block,
    edges: vision.edges?.length === 6 ? draft.edges as EdgeList : document.block.edges,
    bonusCorners: bonusRead ? draft.bonusCorners as EdgeList : document.block.bonusCorners,
    bonusFragments: bonusRead ? draft.bonusFragments : document.block.bonusFragments,
    iceFaces: draft.iceFaces,
    iceValue: sawCorner ? draft.iceValue : derivedIceValue(draft.iceFaces, document.block.blackIce),
    blackIce: sawCorner ? draft.blackIce : document.block.blackIce,
    nonPlayableZoneIds: nonPlayable,
    spaceArrows: draft.spaceArrows.filter((arrow) => keptIds.has(arrow.from) && keptIds.has(arrow.to)),
    spaces: inferNeighbors(kept, layout),
  };
  const annotations = ["HexVision review draft applied; it does not promote block data.", ...unresolved];
  if (unresolved.length) annotations.push(`HexVision left ${unresolved.length} review note${unresolved.length === 1 ? "" : "s"} unresolved.`);
  return { ...document, annotations: [...new Set([...document.annotations, ...annotations])], block: { ...block, boundarySpaces: deriveBoundarySpaces(block, layout) } };
}

/** Clear editable gameplay fields without deleting the source-linked draft itself. */
export function clearBlockContent(document: BlockDocument, layout: BlockLayout): BlockDocument {
  const block = { ...document.block, iceFaces: [], iceValue: "none" as const, blackIce: false, spaceArrows:[],nonPlayableZoneIds:[], edges: [false, false, false, false, false, false] as EdgeList, bonusCorners: [false, false, false, false, false, false] as EdgeList, bonusFragments: 0, spaces: [], effects: undefined };
  return { ...document, block: { ...block, boundarySpaces: deriveBoundarySpaces(block, layout) } };
}

/** The content pack of a source asset: the source-catalog game the editor server sets on every asset (T-DATA-040).
 *  There is no asset-id prefix guess; an asset without one cannot start a draft. */
export function assetPack(asset: AssetRecord): Expansion {
  if (typeof asset.game !== "string" || !asset.game) throw new Error(`Asset ${asset.assetId} carries no content pack; the editor server sets game from the source catalog (DOCS/artifacts/source-catalog.json).`);
  return asset.game;
}
export function draftForAsset(asset: AssetRecord): BlockDocument {
  const expansion = assetPack(asset);
  return { id: `${asset.assetId}-draft`, resourceType: "block", title: `${expansion} ${asset.assetId.split("-").slice(-2).join(" ")}`, status: "draft", source: { assetId: asset.assetId }, block: { id: `${expansion}-draft-${asset.assetId.split("-").slice(-2).join("-")}`, name: "Untranscribed block", expansion, layoutId: STANDARD_BLOCK_LAYOUT_ID, iceValue: "none", iceFaces: [], blackIce: false, bonusFragments: 0, bonusCorners: [false, false, false, false, false, false], edges: [false, false, false, false, false, false], boundarySpaces: [[], [], [], [], [], []], spaces: [], assetRefs: [asset.assetId], provisional: true }, provenance: { primaryArtifactId: asset.artifactId, page: asset.page, locator: `cut block ${asset.assetId.split("-").at(-1)}` }, annotations: [] };
}
export function actionCardDraftForAsset(asset: AssetRecord, vision?: { confidence: number; reviewRequired: boolean; reasons: string[]; printedTextCandidate?: string }): ActionCardDocument {
  const expansion = assetPack(asset);
  return { id: `${asset.assetId}-draft`, resourceType: "action-card", title: `${expansion} ${asset.assetId.split("-").slice(-2).join(" ")}`, status: "draft", source: { assetId: asset.assetId }, actionCard: { id: `${expansion}-card-${asset.assetId.split("-").slice(-2).join("-")}`, name: "Untranscribed action card", expansion, copies: 1, assetRefs: [asset.assetId], provisional: true }, transcription: { printedText: vision?.printedTextCandidate ?? "", reviewerConfirmed: false, duplicateGroupConfirmed: false, vision }, provenance: { primaryArtifactId: asset.artifactId, page: asset.page, locator: `cut action card ${asset.assetId.split("-").at(-1)}` }, annotations: [] };
}
export function documentForAsset(asset: AssetRecord, vision?: { confidence: number; reviewRequired: boolean; reasons: string[]; printedTextCandidate?: string }): EditorDocument { return asset.kind === "action-card" ? actionCardDraftForAsset(asset, vision) : draftForAsset(asset); }

function validId(value: string): boolean { return /^[a-z0-9-]+$/.test(value); }
function validKnowledgeTag(value: string): boolean { return /^[a-z][a-z0-9-]*:[a-z0-9-]+$/.test(value); }
function validEntryId(value: string): boolean { return /^[a-z0-9./-]+$/.test(value); }
function validBlockEffect(effect: BlockEffect | undefined): boolean {
  if (effect === undefined || typeof effect === "string") return true;
  if (!EFFECT_KINDS.block.includes(effect.kind)) return false;
  if(effect.kind==="discard-hands-above-markers" && (!Number.isInteger(effect.markerThreshold) || effect.markerThreshold!<1 || effect.amount!==undefined || effect.target!==undefined || effect.scope!==undefined || effect.optional!==undefined || effect.minimumControlledPawns!==undefined))return false;
  if(effect.kind!=="discard-hands-above-markers" && effect.markerThreshold!==undefined)return false;
  if(effect.kind==="discard-pawn-attachments" && (effect.scope!=="cybernet" || effect.optional!==undefined || effect.amount!==undefined || effect.target!==undefined || effect.markerThreshold!==undefined || effect.minimumControlledPawns!==undefined))return false;
  if(effect.kind==="attack-pawn" && (!Number.isInteger(effect.amount) || effect.amount!<1 || effect.scope!=="adjacent-blocks" || effect.optional!==true || effect.target!==undefined))return false;
  if(effect.kind!=="attack-pawn" && (effect.scope && effect.kind!=="discard-pawn-attachments" || effect.optional))return false;
  if(effect.kind==="place-controlled-pawn" && (!effect.target || (effect.amount??0)!==0))return false;
  if(effect.kind==="controller-core" && (!effect.target || (effect.amount??0)!==0))return false;
  if(effect.kind==="gain-bonus-all-players" && (!Number.isInteger(effect.amount)||effect.amount!<1||effect.target!==undefined))return false;
  if(effect.kind==="sacrifice-per-player" && (effect.amount!==1 || !Number.isInteger(effect.minimumControlledPawns) || effect.minimumControlledPawns!<1 || effect.target!==undefined))return false;
  if(effect.kind!=="sacrifice-per-player" && effect.minimumControlledPawns!==undefined)return false;
  if (effect.amount !== undefined && !Number.isInteger(effect.amount)) return false;
  if (effect.target !== undefined && typeof effect.target !== "string") return false;
  return effect.text === undefined || typeof effect.text === "string";
}
function object(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function validMovement(value: unknown): boolean { return object(value) && Object.keys(value).every((key) => ["type", "amount", "stealth"].includes(key)) && ["fixed", "d6", "2d6", "hex"].includes(String(value.type)) && (value.amount === undefined || (Number.isInteger(value.amount) && Number(value.amount) >= 1)) && (value.stealth === undefined || typeof value.stealth === "boolean"); }
function validCardEffect(value: unknown): boolean { return object(value) && Object.keys(value).every((key) => ["kind", "amount", "target", "text", "trigger"].includes(key)) && EFFECT_KINDS.card.includes(String(value.kind)) && (value.amount === undefined || Number.isInteger(value.amount)) && (value.target === undefined || typeof value.target === "string") && (value.text === undefined || typeof value.text === "string") && (value.trigger === undefined || ["on-attach", "on-play", "begin-turn", "end-turn", "on-control", "on-icebreak", "continuous"].includes(String(value.trigger))); }
function validActionCard(card: ActionCardRecord): boolean {
  const abilities = ["search", "delete", "reboot", "icebreaker", "move"], slots = ["add-on", "gadget", "weapon", "armor", "module", "mission"];
  if (card.type !== undefined && ![...slots, "action", "movement", "event", "block"].includes(card.type)) return false;
  if (card.class && (!Array.isArray(card.class) || card.class.some((item) => typeof item !== "string") || new Set(card.class).size !== card.class.length)) return false;
  if (card.movements && (!Array.isArray(card.movements) || card.movements.some((movement) => !validMovement(movement)))) return false;
  if (card.effects && (!Array.isArray(card.effects) || card.effects.some((effect) => !validCardEffect(effect)))) return false;
  const attach = card.attach;
  const control=card.effects?.filter(effect=>effect.kind==="gain-target-control" || effect.kind==="ban-target-add-ons")??[];
  if(control.length && (control.length!==1 || control[0]!.trigger!=="on-attach" || control[0]!.amount!==undefined || control[0]!.target!==undefined || attach?.as!=="enemy" || !!attach.cost || card.effects!.filter(effect=>effect.trigger==="on-attach").length!==1)) return false;
  if (!attach) return true;
  if (Object.keys(attach).some((key) => !["delete", "eliminationPrevention", "phaseEffects", "as", "slot", "class", "forbiddenClasses", "forbiddenDestinations", "controllerHand", "grants", "removes", "grantsMovement", "grantsStealth", "ignoresDirectionArrows", "deleteImmune", "skipsBeginningPhase", "icebreakAdjacent", "sacrificeAttack", "movementModifier", "grantsSlot", "abilityUses", "icebreakerModifier", "iceModifier", "defenseOverride", "nullifiesIce", "drawModifier", "handModifier", "attackModifier", "blockSpace", "effectText", "effectTrigger", "cost"].includes(key))) return false;
  if (attach.as !== undefined && !["pawn", "enemy", "block"].includes(attach.as)) return false;
  if(attach.controllerHand!==undefined && (attach.controllerHand!=="face-up" || !["pawn","enemy"].includes(attach.as??""))) return false;
  if(attach.forbiddenDestinations!==undefined && (!Array.isArray(attach.forbiddenDestinations) || !attach.forbiddenDestinations.length || attach.forbiddenDestinations.some(kind=>kind!=="central-core") || new Set(attach.forbiddenDestinations).size!==attach.forbiddenDestinations.length || !["pawn","enemy"].includes(attach.as??""))) return false;
  if(attach.icebreakerModifier!==undefined) {
    const m=attach.icebreakerModifier;
    if(!m || typeof m!=="object" || Object.keys(m).some(k=>!["faces","rollDice","black","ignoresBlackIce"].includes(k)) || !["pawn","enemy"].includes(attach.as??"") || m.rollDice!==undefined && (!Number.isInteger(m.rollDice)||m.rollDice<0) || m.faces!==undefined && (!Array.isArray(m.faces)||new Set(m.faces).size!==m.faces.length||m.faces.some(f=>!Number.isInteger(f)||f<1||f>6)) || m.black!==undefined && typeof m.black!=="boolean" || m.ignoresBlackIce!==undefined && typeof m.ignoresBlackIce!=="boolean")return false;
  }
  if (attach.slot !== undefined && !slots.includes(attach.slot)) return false;
  if ([attach.class, attach.forbiddenClasses, attach.grants, attach.removes, attach.grantsSlot].some((items) => items !== undefined && (!Array.isArray(items) || items.some((item) => typeof item !== "string")))) return false;
  if(attach.delete!==undefined) {
    const value=attach.delete;
    if(!value || typeof value!=="object" || Object.keys(value).some(key=>!["skulls","activation"].includes(key)) || !Number.isInteger(value.skulls) || value.skulls<1 || (value.activation!==undefined && !["card","once-per-turn"].includes(value.activation)) || !["pawn","enemy"].includes(attach.as??"") || attach.grants?.includes("delete") || attach.abilityUses?.some(use=>use.ability==="delete")) return false;
  }
  if ([attach.class,attach.forbiddenClasses].some(items=>items!==undefined && (!items.length || new Set(items).size!==items.length || items.some(item=>!item.trim())))) return false;
  if ((attach.class || attach.forbiddenClasses) && !["pawn","enemy"].includes(attach.as??"")) return false;
  if (attach.grants?.some((item) => !abilities.includes(item)) || attach.removes?.some((item) => !abilities.includes(item)) || attach.grantsSlot?.some((item) => !slots.includes(item))) return false;
  if (attach.grantsMovement && (!Array.isArray(attach.grantsMovement) || attach.grantsMovement.some((movement) => !validMovement(movement)))) return false;
  if (attach.abilityUses && (!Array.isArray(attach.abilityUses) || attach.abilityUses.some((use) => !object(use) || Object.keys(use).some((key) => !["ability", "perTurn", "dice", "activation"].includes(key)) || !abilities.includes(String(use.ability)) || (use.perTurn !== undefined && (!Number.isInteger(use.perTurn) || Number(use.perTurn) < 1)) || (use.dice !== undefined && use.dice !== "d6") || (use.activation !== undefined && !["card", "once-per-turn"].includes(String(use.activation)))))) return false;
  const ice = attach.iceModifier; if (ice && (!object(ice) || Object.keys(ice).some((key) => !["faces", "deltaDice", "black"].includes(key)) || (ice.faces !== undefined && (!Array.isArray(ice.faces) || ice.faces.some((face) => !Number.isInteger(face) || Number(face) < 1 || Number(face) > 6))) || (ice.deltaDice !== undefined && !Number.isInteger(ice.deltaDice)) || (ice.black !== undefined && typeof ice.black !== "boolean"))) return false;
  if (attach.defenseOverride && (!Array.isArray(attach.defenseOverride) || attach.defenseOverride.some((die) => !object(die) || Object.keys(die).some((key) => !["value", "shielded"].includes(key)) || !Number.isInteger(die.value) || Number(die.value) < 1 || Number(die.value) > 6 || typeof die.shielded !== "boolean"))) return false;
  if (attach.eliminationPrevention !== undefined && (!object(attach.eliminationPrevention) || attach.eliminationPrevention.kind!=="discard-self" || Object.keys(attach.eliminationPrevention).some(key=>key!=="kind"))) return false;
  if (attach.phaseEffects !== undefined && (!Array.isArray(attach.phaseEffects) || attach.phaseEffects.some(effect => !object(effect) || !["begin-turn","end-action"].includes(effect.trigger) || !EFFECT_KINDS.attachPhase.includes(effect.kind) || (["sacrifice-and-draw","discard-cards","attack-cybernet","attack-chosen-block"].includes(effect.kind) ? !Number.isInteger(effect.amount) || effect.amount! < 1 : effect.amount !== undefined) || (effect.threatMode !== undefined && (effect.kind !== "discard-and-relocate" || !["normal-movement","placement"].includes(effect.threatMode))) || Object.keys(effect).some(key => !["trigger","kind","amount","threatMode"].includes(key))))) return false;
  if (attach.ignoresDirectionArrows !== undefined && typeof attach.ignoresDirectionArrows !== "boolean") return false;
  if (attach.deleteImmune !== undefined && attach.deleteImmune !== true) return false;
  if (attach.skipsBeginningPhase !== undefined && attach.skipsBeginningPhase !== true) return false;
  if (attach.icebreakAdjacent !== undefined && attach.icebreakAdjacent !== true) return false;
  if (attach.sacrificeAttack !== undefined && (typeof attach.sacrificeAttack !== "object" || attach.sacrificeAttack === null || Object.keys(attach.sacrificeAttack).some((key) => key !== "skulls") || !Number.isInteger(attach.sacrificeAttack.skulls) || attach.sacrificeAttack.skulls < 1)) return false;
  if (attach.movementModifier !== undefined && !Number.isInteger(attach.movementModifier)) return false;
  if ((attach.attackModifier !== undefined && !Number.isInteger(attach.attackModifier)) || (attach.drawModifier !== undefined && !Number.isInteger(attach.drawModifier)) || (attach.handModifier !== undefined && !Number.isInteger(attach.handModifier)) || (attach.cost !== undefined && (!Number.isInteger(attach.cost) || attach.cost < 0)) || (attach.grantsStealth !== undefined && typeof attach.grantsStealth !== "boolean") || (attach.nullifiesIce !== undefined && typeof attach.nullifiesIce !== "boolean") || (attach.effectText !== undefined && typeof attach.effectText !== "string") || (attach.effectTrigger !== undefined && !["on-attach", "begin-turn", "end-turn", "on-control", "on-icebreak", "continuous"].includes(attach.effectTrigger))) return false;
  return attach.blockSpace === undefined || (object(attach.blockSpace) && Object.keys(attach.blockSpace).every((key) => key === "shape") && (attach.blockSpace.shape === undefined || ["circle", "hex"].includes(attach.blockSpace.shape)));
}
export function validateDocument(document: EditorDocument, assets: AssetRecord[], layout?: BlockLayout): string[] {
  const errors: string[] = [];
  if (document.knowledge?.tags && (!Array.isArray(document.knowledge.tags) || new Set(document.knowledge.tags).size !== document.knowledge.tags.length || document.knowledge.tags.some((tag) => !validKnowledgeTag(tag)))) errors.push("Knowledge tags must use the canonical namespace:value format.");
  if (document.knowledge?.relationHints && (!Array.isArray(document.knowledge.relationHints) || document.knowledge.relationHints.some((hint) => !/^[a-z][a-z0-9-]*$/.test(hint.type) || !validEntryId(hint.toEntryId)))) errors.push("Knowledge relation hints must declare a relation type and a canonical entry id.");
  if (document.resourceType === "action-card") {
    const card = document.actionCard; const cardAssets = assets.filter((asset) => asset.kind === "action-card"); const ids = new Set(cardAssets.map((asset) => asset.assetId));
    if (!validId(document.id) || !validId(card.id)) errors.push("Draft and card ids must use lowercase letters, digits, and hyphens.");
    if (!validActionCard(card)) errors.push("Card movement, effects, and attachment fields must use supported structured values.");
    if (!card.name.trim()) errors.push("Card name is required."); if ((document.status === "review" || document.status === "verified") && !card.summary?.trim()) errors.push("Reviewed cards require a concise gameplay summary.");
    if (!ids.has(document.source.assetId) || !card.assetRefs.includes(document.source.assetId)) errors.push("Action-card assetRefs must include the selected action-card asset.");
    if (new Set(card.assetRefs).size !== card.assetRefs.length || card.assetRefs.some((assetId) => !ids.has(assetId))) errors.push("Action-card copy groups must contain unique action-card asset ids.");
    if (!Number.isInteger(card.copies) || card.copies < 1 || card.copies !== card.assetRefs.length) errors.push("Card copies must equal the number of source asset references.");
    if (!document.provenance.primaryArtifactId || document.provenance.page < 1 || !document.provenance.locator.trim()) errors.push("Primary artifact, page, and locator are required for provenance.");
    if (document.transcription.vision?.reviewRequired && !document.transcription.reviewerConfirmed) errors.push("Vision suggestions require reviewer confirmation before export.");
    if ((document.status === "review" || document.status === "verified") && (!document.transcription.printedText.trim() || !document.transcription.reviewerConfirmed || !document.transcription.duplicateGroupConfirmed)) errors.push("Reviewed cards require confirmed printed text and duplicate grouping.");
    if (document.status === "verified" && card.provisional) errors.push("A verified draft cannot remain provisional."); return errors;
  }
  const block = document.block; const blockAssets = new Set(assets.filter((asset) => asset.kind === "block").map((asset) => asset.assetId));
  if (!validId(document.id) || !validId(block.id)) errors.push("Draft and block ids must use lowercase letters, digits, and hyphens.");
  if (!block.name.trim()) errors.push("Block name is required."); if (!blockAssets.has(document.source.assetId) || !block.assetRefs.includes(document.source.assetId)) errors.push("Block assetRefs must include the selected block asset.");
  if (block.edges.length !== 6 || block.boundarySpaces.length !== 6 || block.bonusCorners.length !== 6) errors.push("Blocks need exactly six edges, boundary lists, and bonus-corner flags.");
  if (block.bonusCorners.filter(Boolean).length !== block.bonusFragments) errors.push("Bonus fragment count must equal marked bonus corners.");
  if (block.iceFaces && (block.iceFaces.length > 6 || block.iceFaces.some((face) => !Number.isInteger(face) || face < 1 || face > 6))) errors.push("ICE faces must be die values from 1 to 6.");
  if (block.iceFaces !== undefined && block.iceValue !== derivedIceValue(block.iceFaces, block.blackIce)) errors.push("ICE category must match the authored faces and Black ICE setting.");
  if (!validBlockEffect(block.effects?.inCybernet) || !validBlockEffect(block.effects?.underControl)) errors.push("Block effects must use a supported typed effect with valid fields.");
  if (layout && JSON.stringify(block.boundarySpaces) !== JSON.stringify(deriveBoundarySpaces(block, layout))) errors.push("Boundary spaces are derived from each active entrance's mapped placement hex.");
  if (block.layoutId !== STANDARD_BLOCK_LAYOUT_ID) errors.push("Blocks must use the standard 2-3-2 seven-zone layout.");
  if (document.geometryReviewRequired && document.status !== "draft") errors.push("Migrated geometry must be reviewed before a block can leave draft status.");
  const zoneOwner = new Map<ZoneId, string>(); const ids = new Set<string>();
  for (const space of block.spaces) {
    if (!validId(space.id) || ids.has(space.id)) errors.push(`Space id '${space.id}' is invalid or duplicated.`); ids.add(space.id);
    if (!space.zoneIds.length || new Set(space.zoneIds).size !== space.zoneIds.length || space.zoneIds.some((id) => !STANDARD_ZONE_IDS.includes(id))) errors.push(`Space ${space.id} must select one or more unique canonical zones.`);
    for (const zoneId of space.zoneIds) { const owner = zoneOwner.get(zoneId); if (owner) errors.push(`Zones ${zoneId} cannot belong to both ${owner} and ${space.id}.`); else zoneOwner.set(zoneId, space.id); }
    if (space.capacity !== "unlimited" && (!Number.isInteger(space.capacity) || space.capacity < 1)) errors.push(`Space ${space.id} capacity must be a positive whole number or unlimited.`);
    if (isCapacityOverride(space) && !space.capacityNote?.trim()) errors.push(`Space ${space.id} needs a source-review note for its capacity override.`);
    if (space.direction !== undefined && (!Number.isInteger(space.direction) || space.direction < 0 || space.direction > 5)) errors.push(`Space ${space.id} direction must be an edge index from 0 to 5.`);
    if (space.modifier && (!EFFECT_KINDS.spaceModifier.includes(space.modifier.kind) || (space.modifier.amount !== undefined && !Number.isInteger(space.modifier.amount)))) errors.push(`Space ${space.id} has an invalid modifier.`);
    if(space.modifier?.kind==="hand-size" && (!Number.isInteger(space.modifier.amount) || !space.modifier.amount || space.modifier.dice!==undefined))errors.push(`Space ${space.id} requires a nonzero signed hand-size amount without defense dice.`);
  }
  for(const space of block.spaces) {const e=space.effect;if(e && (space.type!=="effect" || e.kind!=="discard-attachment" || !["add-on","gadget"].includes(e.cardType) || e.scope!=="cybernet" || e.optional!==true || Object.keys(e).some(k=>!["kind","cardType","scope","optional"].includes(k)))) errors.push(`Space ${space.id} has an invalid optional attachment effect.`);}
  const arrows=new Set<string>();for(const a of block.spaceArrows??[]) {const from=block.spaces.find(s=>s.id===a.from),to=block.spaces.find(s=>s.id===a.to),key=[a.from,a.to].sort().join("/");if(!from || !to || from.id===to.id || !from.neighbors.includes(to.id) || !to.neighbors.includes(from.id) || arrows.has(key)) errors.push("One-way space links require distinct adjacent spaces and one direction per link.");arrows.add(key);}
  const excluded=block.nonPlayableZoneIds??[];
  if(typeof block.effects?.inCybernet==="object" && block.effects.inCybernet.kind==="discard-hands-above-markers")errors.push("Marker hand discard requires under-control timing");
  if(typeof block.effects?.inCybernet==="object" && block.effects.inCybernet.kind==="discard-pawn-attachments")errors.push("Pawn detachment requires under-control timing");
  if(typeof block.effects?.inCybernet==="object" && block.effects.inCybernet.kind==="attack-pawn")errors.push("Targeted attacks require under-control timing.");
  for(const trigger of ["inCybernet","underControl"] as const) {const e=block.effects?.[trigger];if(typeof e==="object" && e.kind==="place-controlled-pawn" && (trigger!=="underControl" || block.spaces.filter(s=>s.type==="pawn" && s.pawnId===e.target).length!==1))errors.push("Controlled placement needs under-control timing and one matching pawn space.");}
  for(const trigger of ["inCybernet","underControl"] as const) {const effect=block.effects?.[trigger];if(typeof effect==="object" && effect.kind==="controller-core" && (trigger!=="underControl" || block.isCentralCore || block.spaces.filter(s=>s.id===effect.target && s.type==="special" && s.capacity==="unlimited").length!==1))errors.push("Controller Core permission needs under-control timing and one unlimited special landing space.");}
  if(typeof block.effects?.underControl==="object" && block.effects.underControl.kind==="gain-bonus-all-players")errors.push("All-player bonus awards require placement timing.");
  if(typeof block.effects?.underControl==="object" && block.effects.underControl.kind==="sacrifice-per-player")errors.push("Per-player sacrifice requires placement timing.");
  for(const trigger of ["inCybernet","underControl"] as const) {const effect=block.effects?.[trigger];if(effect && typeof effect!=="string" && effect.kind==="place-neutral-pawn" && (trigger!=="inCybernet" || !effect.target || block.spaces.filter(s=>s.type==="pawn" && s.pawnId===effect.target).length!==1)) errors.push("Neutral placement needs one matching pawn space and placement timing.");}

  const first=typeof block.effects?.inCybernet==="object"?block.effects.inCybernet:undefined,second=typeof block.effects?.underControl==="object"?block.effects.underControl:undefined;
  if([first,second].some(e=>e && ["place-block-bonus","collect-block-bonus"].includes(e.kind))) {
   if(first?.kind!=="place-block-bonus" || first.amount!==1 || second?.kind!=="collect-block-bonus" || second.amount!==undefined || [first,second].some(e=>e && ["target","scope","optional","minimumControlledPawns","markerThreshold"].some(k=>(e as any)[k]!==undefined)))errors.push("Block bonus requires one placement counter and collection on control without extra costs/targets");
  }
  if(new Set(excluded).size!==excluded.length || excluded.some(id=>!STANDARD_ZONE_IDS.includes(id) || zoneOwner.has(id))) errors.push("Non-playable zones must be unique canonical zones without a gameplay space.");
  for(const space of block.spaces) if(space.modifier?.dice!==undefined) {const m=space.modifier;if(m.kind!=="defense" || (m.amount!==undefined && m.amount!==0) || !Array.isArray(m.dice) || !m.dice.length || m.dice.length>6 || m.dice.some(d=>!Number.isInteger(d.value) || d.value<1 || d.value>6 || typeof d.shielded!=="boolean") || new Set(m.dice.map(d=>d.value)).size!==m.dice.length) errors.push(`Space ${space.id} needs unique printed defense faces and shielding.`);} else if(space.modifier?.kind==="defense") errors.push(`Space ${space.id} needs printed defense faces, not a numeric amount.`);
  const inferred = layout ? inferNeighbors(block.spaces, layout) : block.spaces;
  for (const space of inferred) { const supplied = [...(block.spaces.find((candidate) => candidate.id === space.id)?.neighbors ?? [])].sort(); if (JSON.stringify(supplied) !== JSON.stringify(space.neighbors)) errors.push(`Space ${space.id} neighbours must match touching selected zones.`); }
  block.boundarySpaces.forEach((edge, index) => edge.forEach((spaceId) => { if (!ids.has(spaceId)) errors.push(`Edge ${index + 1} references unknown space '${spaceId}'.`); }));
  if (!document.provenance.primaryArtifactId || document.provenance.page < 1 || !document.provenance.locator.trim()) errors.push("Primary artifact, page, and locator are required for provenance.");
  if (document.status === "verified" && block.provisional) errors.push("A verified draft cannot remain provisional.");
  if (document.status === "verified" && zoneOwner.size + excluded.length !== STANDARD_ZONE_IDS.length) errors.push("A verified block must account for all seven placement hexes as spaces or explicit non-playable zones.");
  return errors;
}

/** Deck-only checks are deliberately separate from a single-card export so an
 * author can repair a record without having to invent unrelated source data. */
export function validateActionDeck(documents: ActionCardDocument[], assets: AssetRecord[]): string[] {
  const errors: string[] = [], cardIds = new Map<string, string>(), assetOwners = new Map<string, string>();
  for (const document of documents) {
    for (const error of validateDocument(document, assets)) errors.push(`${document.source.assetId}: ${error}`);
    const card = document.actionCard, prior = cardIds.get(card.id); if (prior) errors.push(`Card id '${card.id}' is duplicated by ${prior} and ${document.source.assetId}.`); else cardIds.set(card.id, document.source.assetId);
    for (const assetId of card.assetRefs) { const owner = assetOwners.get(assetId); if (owner) errors.push(`Source asset ${assetId} belongs to both ${owner} and ${document.source.assetId}.`); else assetOwners.set(assetId, document.source.assetId); const game = assets.find((asset) => asset.assetId === assetId)?.game; if (game !== card.expansion) errors.push(`Source asset ${assetId} cannot be grouped into a ${card.expansion} deck${game ? `: it belongs to pack ${game}` : ""}.`); }
    if (card.assetRefs.length > 1 && !document.transcription.duplicateGroupConfirmed) errors.push(`${document.source.assetId}: multi-copy group requires confirmation.`);
  }
  return [...new Set(errors)];
}

export function normalizeBlockDocument(document: BlockDocument, layout: BlockLayout): BlockDocument {
  const requiresGeometryReview = document.block.layoutId !== STANDARD_BLOCK_LAYOUT_ID;
  const rawSpaces = document.block.spaces as Array<EditorSpace & { footprint?: LegacyFootprint; location?: unknown; type?: string }>;
  const spaces = rawSpaces.map((raw) => {
    const legacyZones = raw.footprint?.cells?.map((cell) => legacyCellToZone[`${cell.q},${cell.r}`]).filter(Boolean) as ZoneId[] | undefined;
    const zoneIds = (raw.zoneIds?.length ? raw.zoneIds : legacyZones ?? []).filter((id, index, values) => STANDARD_ZONE_IDS.includes(id) && values.indexOf(id) === index) as ZoneId[];
    const type: EditorSpaceType = raw.type === "double" ? "normal" : (["normal", "special", "pawn", "effect"].includes(raw.type ?? "") ? raw.type as EditorSpaceType : "normal");
    const capacity = raw.capacity ?? (raw.type === "double" ? 2 : defaultCapacity(type, zoneIds));
    const displayShape = ["auto", "circle", "capsule", "compound"].includes(raw.displayShape ?? "") ? raw.displayShape as SpaceDisplayShape : "auto";
    return { id: raw.id, type, zoneIds, capacity, displayShape, ...(raw.capacityNote ? { capacityNote: raw.capacityNote } : {}), neighbors: [], ...(raw.pawnId ? { pawnId: raw.pawnId } : {}), ...(raw.effectId ? { effectId: raw.effectId } : {}), ...(raw.effect ? { effect: structuredClone(raw.effect) } : {}), ...(Number.isInteger(raw.direction) ? { direction: raw.direction } : {}), ...(raw.modifier ? { modifier: raw.modifier } : {}) };
  });
  const annotations = requiresGeometryReview && !document.annotations.includes("Review 2-3-2 geometry before export.") ? [...document.annotations, "Review 2-3-2 geometry before export."] : document.annotations;
const authoredFaces = document.block.iceFaces === undefined ? legacyIceFaces(document.block.iceValue) : document.block.iceFaces;
const normalizedBlock = { ...document.block, layoutId: STANDARD_BLOCK_LAYOUT_ID, iceFaces: authoredFaces.filter((face) => Number.isInteger(face) && face >= 1 && face <= 6), blackIce: document.block.blackIce || document.block.iceValue === "black", spaces: inferNeighbors(spaces, layout) };
  normalizedBlock.iceValue = derivedIceValue(normalizedBlock.iceFaces, normalizedBlock.blackIce);
  return { ...document, status: requiresGeometryReview ? "draft" : document.status, geometryReviewRequired: document.geometryReviewRequired || requiresGeometryReview || undefined, annotations, block: { ...normalizedBlock, boundarySpaces: deriveBoundarySpaces(normalizedBlock, layout) } };
}

export function sessionFromDocuments(documents: EditorDocument[], prior?: EditorSession): EditorSession { return { sessionVersion: 4, projectId: "zaibatsu-data-editor", assetManifestPath: "spec/assets/manifest.json", documents, history: [...(prior?.history ?? []), { at: new Date().toISOString(), operation: "update", documentId: documents.at(-1)?.id ?? "none", summary: "Saved from editor" }] }; }
export function sha256(value: string | Uint8Array): string { return createHash("sha256").update(value).digest("hex"); }
/** `targetPath` is the promotion target the editor server resolves from the owning pack (T-DATA-040): its declared
 * blocks file, or the recipe target while the pack has not declared it yet. There is no path convention guess. */
export function buildPatch(document: BlockDocument, baseDataSha256: string, targetPath: string) { return { format: "zaibatsu-editor-patch/v4", resourceType: "block", targetPath, baseDataSha256, operations: [{ op: "add", path: "/blocks/-", value: document.block, sourceAssetId: document.source.assetId, provenance: document.provenance, ...(document.knowledge ? { knowledge: document.knowledge } : {}) }] }; }
export function buildActionCardPatch(document: ActionCardDocument, baseDataSha256: string | null, targetPath: string) { return { format: "zaibatsu-editor-patch/v2", resourceType: "action-card", targetPath, baseDataSha256, targetAbsent: baseDataSha256 === null, operations: [{ op: "add", path: "/cards/-", value: document.actionCard, sourceAssetId: document.source.assetId, provenance: document.provenance, ...(document.knowledge ? { knowledge: document.knowledge } : {}) }] }; }
export function migrateSession(raw: EditorSession, layout?: BlockLayout): EditorSession {
  const migrated = { ...raw, sessionVersion: 4 as const, projectId: "zaibatsu-data-editor" };
  if (!layout) return migrated;
  return { ...migrated, documents: migrated.documents.map((document) => document.resourceType === "block" ? normalizeBlockDocument(document, layout) : document) };
}
