import {attachedCard,type AttachedRef} from "./attached-card.ts";
import {arrowAllowsStep} from "./space-arrows.ts";
import {attachRules} from "./pawn-traits.ts";
import {placedBlockDef} from "./block-attachment-space.ts";
// Movement resolution: step budgets, activation gating, occupancy, and hex
// (block-to-block) execution. Mirrors impl/go/internal/engine/movement.go. See
// DOCS/rules/speedrunners/board-and-movement.md ("SR-MOVE-001") and DOCS/domain-model.md.
//
// Shared movement primitives; source die decisions live in movement-choice.ts.
// Pawn positions, space occupancy, the numeric step budget for
// every movement type (fixed / d6 / 2d6 / hex) including modifiers, activation
// gating (card / once-per-turn / none), and execution of both space paths and
// whole-block hex movement. Individual source records remain provisional until
// transcribed, but the shared adjacency contract is live and mirror-tested.

import {movementUsesTaken,spendMovementUse} from "./use-markers.ts";
import { neighbor, opposite, type Coord, type Cybernet } from "../domain/hex.ts";
import { UNLIMITED, blockSpace, spaceCapacityFor, type PawnOnBoard } from "../domain/pawn_board.ts";
import {
  blockById,
  pawnById,
  playerById,
  type Attach,
  type GameData,
  type GameState,
  type Movement,
  type Player,
  type Pawn,
} from "../domain/types.ts";
import type { Rng } from "../domain/rng.ts";

/** Namespaces a pawn's once-per-turn movement marker. */
export function movementUsedKey(pawnId: string, movementKey = "base"): string {
  return `move:${pawnId}:${movementKey}`;
}

export interface MovementOption {
  attachmentIndex?:number;
  grantIndex?:number;
  key: string;
  movement: Movement;
  stealth: boolean;
  /** A stealth movement the pawn cannot use while an attachment forbids stealth (Shadowraiders p.12). */
  blocked?: true;
  perTurnUses?: number;
  rolledPerTurn?: "d6";
}

export interface MovementExecutionResult {
  pawn: PawnOnBoard;
  movementIndex: number;
  movementKey: string;
  stealth: boolean;
}

function grantsMove(att: Attach | undefined): boolean {
  return !!att?.grants?.includes("move");
}

function removesMove(att: Attach | undefined): boolean {
  return !!att?.removes?.includes("move");
}

function grantActivation(att: Attach | undefined): Movement["activation"] {
  const activation = att?.abilityUses?.find((use) => use.ability === "move")?.activation;
  return activation === "once-per-turn" ? "once-per-turn" : "card";
}

function grantUseRule(att: Attach | undefined): Pick<MovementOption, "perTurnUses" | "rolledPerTurn"> {
  const use = att?.abilityUses?.find((entry) => entry.ability === "move");
  if (use?.perTurn && use.perTurn >= 1) return { perTurnUses: use.perTurn };
  if (use?.dice === "d6") return { rolledPerTurn: "d6" };
  return {};
}

function movementFromGrant(
  amount: number | undefined,
  type: "fixed" | "d6" | "2d6" | "hex",
  activation: Movement["activation"],
): Movement {
  switch (type) {
    case "fixed":
      return { type: "steps", steps: amount ?? 0, activation };
    case "d6":
      return { type: "d6", activation };
    case "2d6":
      return { type: "2d6", activation };
    case "hex":
      return { type: "hex", activation };
  }
}

export function effectiveMovementOptions(
  gd: GameData,
  pawn: Pawn,
  atts: readonly AttachedRef[] | undefined,
): MovementOption[] {
  const attachmentIndices:number[]=[];
  const attached = (atts ?? [])
    .map((att,index) => {const spec=attachedCard(gd,att)?.attach;if(spec) attachmentIndices.push(index);return spec;})
    .filter((attach): attach is Attach => !!attach);
  if(gd.regressionFixture!=="provisional-v1" && pawn.movement.activation==="none") return [];
  if (attached.some(removesMove)) return [];

  const options: MovementOption[] = [{ key: "base", movement: pawn.movement, stealth: !!pawn.movement.stealth && pawn.movement.activation==="once-per-turn" }];
  attached.forEach((attach, attachIndex) => {
    const grantedDirectly = grantsMove(attach);
    attach.grantsMovement?.forEach((grant, grantIndex) => {
      if (!grantedDirectly && grantIndex === 0) {
        // grantsMovement is itself enough to expose movement even without an explicit grants:["move"] marker.
      }
      options.push({
        key: `${attachIndex}:${grantIndex}`,
        ...(gd.regressionFixture!=="provisional-v1"?{attachmentIndex:attachmentIndices[attachIndex]!,grantIndex}:{}),
        movement: movementFromGrant(grant.amount, grant.type, grantActivation(attach)),
        stealth: !!(grant.stealth || attach.grantsStealth),
        ...grantUseRule(attach),
      });
    });
  });
  if (attached.some((attach) => attach.blocksStealth)) for (const option of options) if (option.stealth) option.blocked = true;
  return options;
}

export function movementOptionAt(
  gd: GameData,
  pawn: Pawn,
  atts: readonly AttachedRef[] | undefined,
  movementIndex = 0,
): MovementOption {
  const options = effectiveMovementOptions(gd, pawn, atts);
  const option = options[movementIndex];
  if (!option) throw new Error(`movement option ${movementIndex} is unavailable for pawn "${pawn.id}"`);
  return option;
}

/** Whether the player may activate the selected movement option now (consumes nothing). */
export function canActivateMovementOption(
  s: GameState,
  p: Player,
  pawnId: string,
  option: MovementOption,
): string | undefined {
  if (option.blocked) return "this pawn cannot use stealth movement";
  if(s.rulesVersion) {
    if(option.rolledPerTurn) return "unsupported source rolled movement-use budget";
    const limit=option.perTurnUses??(option.movement.activation==="once-per-turn"?1:undefined);
    if(limit!==undefined) return movementUsesTaken(s,pawnId,option.attachmentIndex,option.grantIndex)<limit?undefined:"the physical movement ability is already spent this turn";
  }
  if (option.perTurnUses !== undefined) {
    return grantedMovementUsesRemaining(s, p, pawnId, option) > 0
      ? undefined
      : `pawn "${pawnId}" already used movement option "${option.key}" its ${option.perTurnUses} per-turn uses`;
  }
  if (option.rolledPerTurn === "d6") {
    return grantedMovementUsesRemaining(s, p, pawnId, option) > 0
      ? undefined
      : `pawn "${pawnId}" already used all rolled uses for movement option "${option.key}" this turn`;
  }
  switch (option.movement.activation) {
    case "none":
      return `pawn "${pawnId}" cannot activate movement`;
    case "card":
      return undefined;
    case "once-per-turn":
      return p.oncePerTurnUsed[movementUsedKey(pawnId, option.key)]
        ? `pawn "${pawnId}" already used movement option "${option.key}" this turn`
        : undefined;
    default:
      return `pawn "${pawnId}" has unknown movement activation "${option.movement.activation}"`;
  }
}

/**
 * Computes how many movement steps one activation yields. Dice types draw from
 * the seeded RNG (deterministic, parity-matched). extraSteps folds in cumulative
 * movement modifiers. For hex, a "step" is one block. Clamped at zero.
 */
export function resolveSteps(m: Movement, rng: Rng, extraSteps = 0): number {
  let base = 0;
  switch (m.type) {
    case "steps":
      base = m.steps ?? 0;
      break;
    case "d6":
      base = rng.intn(6) + 1;
      break;
    case "2d6":
      base = rng.intn(6) + 1 + (rng.intn(6) + 1);
      break;
    case "hex":
      base = 1;
      break;
  }
  const total = base + extraSteps;
  return total < 0 ? 0 : total;
}

/** Whether the player may activate the pawn's movement now (consumes nothing). */
export function canActivateMovement(p: Player, pawn: Pawn): string | undefined {
  return canActivateMovementOption({} as GameState, p, pawn.id, { key: "base", movement: pawn.movement, stealth: false });
}

function grantedMovementBudgetKey(pawnId: string, movementKey: string, slot: number): string {
  return `move-budget:${pawnId}:${movementKey}:${slot}`;
}

function grantedMovementUseKey(pawnId: string, movementKey: string, slot: number): string {
  return `move-use:${pawnId}:${movementKey}:${slot}`;
}

function ensureGrantedMovementBudget(
  s: GameState,
  p: Player,
  pawnId: string,
  option: MovementOption,
): number {
  if (option.perTurnUses !== undefined) return option.perTurnUses;
  if (option.rolledPerTurn !== "d6") return 0;
  let count = 0;
  while (p.oncePerTurnUsed[grantedMovementBudgetKey(pawnId, option.key, count)]) count++;
  if (count > 0) return count;
  count = s.rng.intn(6) + 1;
  for (let slot = 0; slot < count; slot++) {
    p.oncePerTurnUsed[grantedMovementBudgetKey(pawnId, option.key, slot)] = true;
  }
  return count;
}

function grantedMovementUsesRemaining(
  s: GameState,
  p: Player,
  pawnId: string,
  option: MovementOption,
): number {
  const budget = ensureGrantedMovementBudget(s, p, pawnId, option);
  let used = 0;
  while (p.oncePerTurnUsed[grantedMovementUseKey(pawnId, option.key, used)]) used++;
  return budget - used;
}

export function consumeGrantedMovementUse(
  s: GameState,
  p: Player,
  pawnId: string,
  option: MovementOption,
): void {
  if(s.rulesVersion) {spendMovementUse(s,pawnId,option.attachmentIndex,option.grantIndex);return;}
  const budget = ensureGrantedMovementBudget(s, p, pawnId, option);
  for (let slot = 0; slot < budget; slot++) {
    const key = grantedMovementUseKey(pawnId, option.key, slot);
    if (!p.oncePerTurnUsed[key]) {
      p.oncePerTurnUsed[key] = true;
      return;
    }
  }
  throw new Error(`pawn "${pawnId}" already exhausted movement option "${option.key}" this turn`);
}

/** The pawn capacity of a space in the Cybernet. Throws if the space is unknown. */
export function spaceCapacityAt(
  gd: GameData,
  cy: Cybernet,
  coord: Coord,
  spaceId: string,
): number {
  const pb = cy.at(coord);
  if (!pb) throw new Error(`no block at (${coord.q},${coord.r})`);
  const block = placedBlockDef(gd, pb);
  if (!block) throw new Error(`unknown block "${pb.blockId}"`);
  const sp = blockSpace(block, spaceId);
  if (!sp) throw new Error(`block "${pb.blockId}" has no space "${spaceId}"`);
  return spaceCapacityFor(sp);
}

/**
 * Whether movingPawnId may finish a move on the given space (capacity permitting;
 * the moving pawn does not count against itself). Returns an error string or
 * undefined if allowed.
 */
export function canEndOn(
  gd: GameData,
  cy: Cybernet,
  coord: Coord,
  spaceId: string,
  movingPawnId: string,
): string | undefined {
  const cap = spaceCapacityAt(gd, cy, coord, spaceId);
  if (cap === UNLIMITED) return undefined;
  const occ = cy
    .spaceOccupants(coord, spaceId)
    .filter((p) => p.pawnId !== movingPawnId).length;
  return occ >= cap
    ? `space "${spaceId}" at (${coord.q},${coord.r}) is full (${occ}/${cap})`
    : undefined;
}

/** The first space (in block order) at coord that movingPawnId could end on, or undefined (SR-PAWN-011). */
export function firstOpenSpace(
  gd: GameData,
  cy: Cybernet,
  coord: Coord,
  movingPawnId: string,
): string | undefined {
  const pb = cy.at(coord);
  if (!pb) return undefined;
  const block = placedBlockDef(gd, pb);
  if (!block) return undefined;
  for (const sp of block.spaces ?? []) {
    if (canEndOn(gd, cy, coord, sp.id, movingPawnId) === undefined) return sp.id;
  }
  return undefined;
}

/** A gameplay space: the block cell it sits in plus the space id. */
export interface SpaceRef {
  coord: Coord;
  spaceId: string;
}

/** Entry restrictions apply to movement, not occupancy or explicit placement. */
export function movementEntryError(gd:GameData,cy:Cybernet,pawnId:string,from:Coord,to:Coord):string|undefined {
  if(gd.regressionFixture!=="provisional-v1" && (pawnById(gd,pawnId)?.movement.activation==="none" || cy.pawnById(pawnId)?.attachments?.some(att=>attachedCard(gd,att)?.attach?.removes?.includes("move")))) return "pawn cannot move";
  if(from.q===to.q && from.r===to.r) return undefined;
  const placed=cy.at(to),block=placed && blockById(gd,placed.blockId);
  if(block?.isCentralCore && cy.pawnById(pawnId)?.attachments?.some(att=>attachedCard(gd,att)?.attach?.forbiddenDestinations?.includes("central-core"))) return `pawn "${pawnId}" cannot enter Central Core`;
  return undefined;
}

/**
 * The spaces a pawn on (coord, spaceId) may step to in one step: intra-block
 * neighbours (space.neighbors) plus cross-edge boundary hops into an adjacent
 * block when both blocks encode boundarySpaces and the edge is open. A space's
 * `direction`, when set, restricts its cross-edge exit to that single edge.
 * boundarySpaces and direction are indexed by the block's LOCAL edge; a local
 * edge e faces grid direction (e + rotation) % 6. Mirrors movement.go.
 */
export function stepTargets(
  gd: GameData,
  cy: Cybernet,
  coord: Coord,
  spaceId: string,
  pawnId?: string,
): SpaceRef[] {
  const pb = cy.at(coord);
  if (!pb) return [];
  const block = placedBlockDef(gd, pb);
  if (!block) return [];
  const sp = blockSpace(block, spaceId);
  if (!sp) return [];
  const out: SpaceRef[] = [];
  for (const nb of sp.neighbors ?? []) {
    if (blockSpace(block, nb) && (gd.regressionFixture==="provisional-v1" || ignoresDirectionArrows(gd,cy.pawnById(pawnId??"")) || arrowAllowsStep(block,spaceId,nb))) out.push({ coord, spaceId: nb });
  }
  const edges = block.edges;
  const bounds = block.boundarySpaces;
  if (bounds && bounds.length === 6 && edges && edges.length === 6) {
    for (let e = 0; e < 6; e++) {
      if (!edges[e] || !(bounds[e] ?? []).includes(spaceId)) continue;
      if (sp.direction !== undefined && sp.direction !== e && !ignoresDirectionArrows(gd, cy.pawnById(pawnId ?? ""))) continue;
      const gridDir = (e + pb.rotation) % 6;
      const ncoord = neighbor(coord, gridDir);
      const npb = cy.at(ncoord);
      if (!npb) continue;
      const nblock = blockById(gd, npb.blockId);
      if (!nblock?.boundarySpaces || nblock.boundarySpaces.length !== 6 || !nblock.edges || nblock.edges.length !== 6) {
        continue;
      }
      const ne = ((opposite(gridDir) - npb.rotation) % 6 + 6) % 6; // neighbour's local edge facing back
      if (!nblock.edges[ne]) continue;
      for (const nsid of nblock.boundarySpaces[ne] ?? []) out.push({ coord: ncoord, spaceId: nsid });
    }
  }
  return out.filter(target=>!pawnId || !movementEntryError(gd,cy,pawnId,coord,target.coord));
}

export function ignoresDirectionArrows(gd: GameData, pawn: PawnOnBoard | undefined): boolean {
  return !!pawn?.attachments?.some(att => attachedCard(gd,att)?.attach?.ignoresDirectionArrows);
}

export function movementStepModifier(gd: GameData, pawn: PawnOnBoard, stealth = false): number {
  const extra = stealth ? attachRules(gd, pawn.attachments).reduce((sum, rule) => sum + (rule.stealthModifier ?? 0), 0) : 0;
  return (pawn.attachments ?? []).reduce((sum, att) => sum + (attachedCard(gd,att)?.attach?.movementModifier ?? 0), extra);
}

/**
 * Moves a pawn one step to an adjacent space, validating reachability
 * (stepTargets) and capacity (canEndOn). The primitive the step/d6/2d6 budget
 * chains; it does no activation gating. Throws on an illegal step.
 */
export function moveStep(
  s: GameState,
  gd: GameData,
  pawnId: string,
  target: Coord,
  targetSpaceId: string,
): PawnOnBoard {
  const pob = s.cybernet.pawnById(pawnId);
  if (!pob) throw new Error(`pawn "${pawnId}" is not on the board`);
  const reachable = stepTargets(gd, s.cybernet, pob.coord, pob.spaceId, pawnId).some(
    (t) => t.coord.q === target.q && t.coord.r === target.r && t.spaceId === targetSpaceId,
  );
  if (!reachable) {
    throw new Error(`space "${targetSpaceId}" at (${target.q},${target.r}) is not adjacent to pawn "${pawnId}"'s space`);
  }
  const full = canEndOn(gd, s.cybernet, target, targetSpaceId, pawnId);
  if (full) throw new Error(full);
  pob.coord = target;
  pob.spaceId = targetSpaceId;
  return pob;
}

interface ValidatedPath {
  pawn: PawnOnBoard;
  coord: Coord;
  spaceId: string;
}

/** Validates a whole path without consuming RNG or changing the board. */
function validatePath(
  s: GameState,
  gd: GameData,
  pawnId: string,
  path: SpaceRef[],
): ValidatedPath {
  const pob = s.cybernet.pawnById(pawnId);
  if (!pob) throw new Error(`pawn "${pawnId}" is not on the board`);
  if (path.length === 0) {
    if(gd.regressionFixture==="provisional-v1") throw new Error("empty movement path");
    const full=canEndOn(gd,s.cybernet,pob.coord,pob.spaceId,pawnId);if(full) throw new Error(full);
  }
  let coord = pob.coord;
  let spaceId = pob.spaceId;
  for (let i = 0; i < path.length; i++) {
    const step = path[i]!;
    const reachable = stepTargets(gd, s.cybernet, coord, spaceId, pawnId).some(
      (target) => target.coord.q === step.coord.q && target.coord.r === step.coord.r && target.spaceId === step.spaceId,
    );
    if (!reachable) throw new Error(`step ${i + 1} to space "${step.spaceId}" is not adjacent`);
    if (i === path.length - 1) {
      const full = canEndOn(gd, s.cybernet, step.coord, step.spaceId, pawnId);
      if (full) throw new Error(full);
    }
    coord = step.coord;
    spaceId = step.spaceId;
  }
  return { pawn: pob, coord, spaceId };
}

/**
 * Moves along a path using an explicit, already-authorized budget. It does not
 * gate pawn activation or use RNG, so card movement can consume its own card
 * action without borrowing the pawn's once-per-turn movement.
 */
export function movePathWithBudget(
  s: GameState,
  gd: GameData,
  pawnId: string,
  path: SpaceRef[],
  budget: number,
  applyModifiers = true,
  stealth = false,
): PawnOnBoard {
  const pawn = s.cybernet.pawnById(pawnId);
  if(gd.regressionFixture!=="provisional-v1" && pawn && pawnById(gd,pawnId)?.movement.activation==="none") throw new Error("pawn cannot move");
  if (!pawn || (pawn.attachments ?? []).some(att => attachedCard(gd,att)?.attach?.removes?.includes("move"))) throw new Error("pawn cannot move");
  if (applyModifiers) budget = Math.max(0, budget + movementStepModifier(gd, pawn, stealth));
  budget=Math.max(0,budget);
  const result = validatePath(s, gd, pawnId, path);
  if (path.length > budget) throw new Error(`path of ${path.length} steps exceeds the movement budget of ${budget}`);
  result.pawn.coord = result.coord;
  result.pawn.spaceId = result.spaceId;
  return result.pawn;
}

/**
 * Walks a pawn along a declared path of adjacent spaces under its resolved step
 * budget. Per SR-MOVE-002 a pawn MAY PASS occupied spaces but MAY END only where
 * capacity permits, and UNUSED STEPS ARE LOST: the path may be shorter than the
 * budget but not longer, each hop must be adjacent, and only the final space is
 * capacity-checked. Gates activation, records the once-per-turn marker. Hex
 * movement uses moveHex. Throws on an illegal move. Mirrors movement.go.
 */
export function moveSteps(
  s: GameState,
  gd: GameData,
  pawnId: string,
  path: SpaceRef[],
): MovementExecutionResult {
  return moveStepsWithOption(s, gd, pawnId, path, 0);
}

export function moveStepsWithOption(
  s: GameState,
  gd: GameData,
  pawnId: string,
  path: SpaceRef[],
  movementIndex = 0,
): MovementExecutionResult {
  const pob = s.cybernet.pawnById(pawnId);
  if (!pob) throw new Error(`pawn "${pawnId}" is not on the board`);
  const pawn = pawnById(gd, pawnId);
  if (!pawn) throw new Error(`unknown pawn "${pawnId}"`);
  const option = movementOptionAt(gd, pawn, pob.attachments, movementIndex);
  if(gd.regressionFixture!=="provisional-v1" && ["d6","2d6"].includes(option.movement.type)) throw new Error("roll movement before choosing its path");
  if(gd.regressionFixture!=="provisional-v1" && option.rolledPerTurn) throw new Error("unsupported source rolled movement-use budget");
  if (option.movement.type === "hex") throw new Error(`pawn "${pawnId}" movement option "${option.key}" is hex; use moveHex`);
  const owner = playerById(s, pob.ownerId);
  if (!owner) throw new Error(`pawn "${pawnId}" has no controlling player`);
  const gate = canActivateMovementOption(s, owner, pawnId, option);
  if (gate) throw new Error(gate);
  // Frozen dice validate here before RNG; source dice use the committed decision API.
  validatePath(s, gd, pawnId, path);
  // Then resolve the budget (d6/2d6 draw the RNG) and apply the walk.
  const budget = resolveSteps(option.movement, s.rng, movementStepModifier(gd, pob, option.stealth));
  movePathWithBudget(s, gd, pawnId, path, budget, false);
  if (option.perTurnUses !== undefined || option.rolledPerTurn === "d6") {
    consumeGrantedMovementUse(s, owner, pawnId, option);
  } else if (option.movement.activation === "once-per-turn") {
    if(s.rulesVersion) spendMovementUse(s,pawnId,option.attachmentIndex,option.grantIndex);else owner.oncePerTurnUsed[movementUsedKey(pawnId, option.key)] = true;
  }
  return { pawn: pob, movementIndex, movementKey: option.key, stealth: option.stealth };
}

/**
 * Executes one block of hex movement for the pawn in grid direction dir. Hex
 * movement ignores spaces and space modifiers, so it does not require a
 * spaced-edge connection — only that a placed block exists in the target cell
 * with room to land. Records the once-per-turn marker for once-per-turn movers.
 * Throws on an illegal move.
 */
export function moveHex(
  s: GameState,
  gd: GameData,
  pawnId: string,
  dir: number,
): MovementExecutionResult {
  return moveHexWithOption(s, gd, pawnId, dir, 0);
}

export function moveHexWithOption(
  s: GameState,
  gd: GameData,
  pawnId: string,
  dir: number,
  movementIndex = 0,
): MovementExecutionResult {
  if (dir < 0 || dir > 5) throw new Error(`direction ${dir} out of range 0..5`);
  const pob = s.cybernet.pawnById(pawnId);
  if (!pob) throw new Error(`pawn "${pawnId}" is not on the board`);
  const pawn = pawnById(gd, pawnId);
  if (!pawn) throw new Error(`unknown pawn "${pawnId}"`);
  const option = movementOptionAt(gd, pawn, pob.attachments, movementIndex);
  if(gd.regressionFixture!=="provisional-v1" && option.rolledPerTurn) throw new Error("unsupported source rolled movement-use budget");
  if (option.movement.type !== "hex") {
    throw new Error(`pawn "${pawnId}" movement option "${option.key}" is not hex`);
  }
  const owner = playerById(s, pob.ownerId);
  if (!owner) throw new Error(`pawn "${pawnId}" has no controlling player`);
  const gate = canActivateMovementOption(s, owner, pawnId, option);
  if (gate) throw new Error(gate);

  const target = neighbor(pob.coord, dir);
  if (!s.cybernet.at(target)) {
    throw new Error(`no block at (${target.q},${target.r}) to move onto`);
  }
  const restriction=movementEntryError(gd,s.cybernet,pawnId,pob.coord,target);if(restriction) throw new Error(restriction);
  const landing = firstOpenSpace(gd, s.cybernet, target, pawnId);
  if (!landing) throw new Error(`no open space to land on at (${target.q},${target.r})`);

  pob.coord = target;
  pob.spaceId = landing;
  if (option.perTurnUses !== undefined || option.rolledPerTurn === "d6") {
    consumeGrantedMovementUse(s, owner, pawnId, option);
  } else if (option.movement.activation === "once-per-turn") {
    if(s.rulesVersion) spendMovementUse(s,pawnId,option.attachmentIndex,option.grantIndex);else owner.oncePerTurnUsed[movementUsedKey(pawnId, option.key)] = true;
  }
  return { pawn: pob, movementIndex, movementKey: option.key, stealth: option.stealth };
}
