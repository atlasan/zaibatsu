import {attachedCard} from "./attached-card.ts";
import {pawnPhaseEffects,pawnPhaseSourceAvailable,resolvePawnTheft} from "./pawn-phase-effects.ts";
import {controlCardPhaseEffects,controlCardPhaseSourceAvailable,resolveControlCardPhase} from "./control-card-phase.ts";
import {offerSpaceEffect,resolveSpaceEffect,spaceStopError} from "./space-effects.ts";
import {resolveEliminationChoice} from "./prevention.ts";
import {clearControlledUseMarkers} from "./use-markers.ts";
import { discardPawnAttachment } from "./attachment-slots.ts";
import {cloneGameState,type Action,type EngineEvent} from "./index.ts";
import { currentPlayer, type GameData, type GameState, type PendingChoice, type PendingEffect, type PhaseEffect } from "../domain/types.ts";
import { eliminatePawn } from "./combat.ts";
import { canEndOn, movementEntryError, type SpaceRef } from "./movement.ts";
import type { Coord } from "../domain/hex.ts";
import { resetThreats } from "./threats.ts";
import { boundOp, choiceOp } from "./ops-registry.ts";
import type { OpContext, OpDef, OpEffect } from "./ops-define.ts";

/** The op surface of a pending phase effect: pawn-phase for a pawn's native effect (T-DATA-018), attach-phase otherwise (T-DATA-017). */
const phaseOpSurface=(effect: PendingEffect): "attach-phase"|"pawn-phase"|"control-card-phase" => effect.source==="pawn" ? "pawn-phase" : effect.source==="control-card" ? "control-card-phase" : "attach-phase";

/**
 * The OpContext of a pending phase effect: the effect's player (the pawn's controller) is the actor and there is no
 * coordinate. The source is the attached card on attach-phase (T-DATA-017) and the source pawn on pawn-phase
 * (T-DATA-018).
 */
export function phaseOpContext(s: GameState, gd: GameData, effect: PendingEffect, events: EngineEvent[]): OpContext {
  const surface=phaseOpSurface(effect);
  return {state:s,data:gd,surface,trigger:effect.trigger,sourceId:surface==="pawn-phase" ? effect.pawnId : effect.cardId,actor:effect.playerId,events};
}

/**
 * Opens the PendingChoice of kind answering the pending phase effect (attach-phase or pawn-phase); it stays pending
 * until its surface shell (resolvePhaseChoice, resolvePawnTheft) retires it.
 */
export function openPhaseChoice(ctx: OpContext, e: OpEffect, kind: PendingChoice["kind"]): void {
  const effect=e.phase!;
  ctx.state.pendingChoice={id:effect.id,playerId:ctx.actor,kind,effectId:effect.id,pawnId:effect.pawnId,cardId:effect.cardId,...(effect.amount ? {amount:effect.amount} : {})};
}

export function discardSource(s: GameState, gd:GameData, effect: PendingEffect, events: EngineEvent[]): void {
  const pawn=s.cybernet.pawnById(effect.pawnId);
  const at=pawn?.attachments?.findIndex(att=>att.cardId===effect.cardId)??-1;
  if(pawn && at>=0) discardPawnAttachment(s,gd,pawn,at,events);
}

export function sacrifice(s: GameState, gd: GameData, pawnId: string, events: EngineEvent[]): void {
  eliminatePawn(s,pawnId,gd,"sacrifice",events);
}

function finish(s: GameState): void {
  if (s.pendingAttack || s.pendingThreats) return;
  if (s.pendingPhase==="beginning") {
    clearControlledUseMarkers(s,currentPlayer(s).id);
    currentPlayer(s).oncePerTurnUsed={};
    resetThreats(s);
    s.phase="action";
  } else s.phase="recycle";
  delete s.pendingPhase; delete s.pendingEffects; delete s.pendingChoice;
}

/** A decision or combat that must finish before the phase continues. */
function decisionPending(s: GameState): boolean {
  return !!(s.pendingChoice || s.pendingAttack || s.pendingThreats || s.pendingBlockSacrifices || s.pendingBlockDiscards);
}

function drain(s: GameState, gd: GameData, events: EngineEvent[]): void {
  if (decisionPending(s)) return;
  while (s.pendingEffects?.length) {
    // Effects whose source left play are dropped; two or more due effects ask the active player which resolves
    // next (ADR-0029).
    s.pendingEffects=s.pendingEffects.filter(e=>phaseSourceAvailable(s,gd,e));
    if (!s.pendingEffects.length) break;
    if (s.pendingEffects.length>1 && !s.pendingEffects[0]!.chosen) {
      s.pendingChoice={id:`${s.turn}:${s.pendingPhase}:order:${s.pendingEffects.length}`,playerId:currentPlayer(s).id,kind:PHASE_ORDER_CHOICE_KIND,effectId:"",pawnId:"",cardId:""};
      return;
    }
    const effect=s.pendingEffects[0]!;
    // Surface hooks: every attach-phase (T-DATA-017) and pawn-phase (T-DATA-018) kind resolves through its bound op.
    const op=boundOp(phaseOpSurface(effect),effect.kind);
    if (!op) throw new Error(`unsupported phase effect "${effect.kind}"`);
    op.resolve(phaseOpContext(s,gd,effect,events),{phase:effect});
    if (op.suspends!=="never") return; // the op opened its choice; its surface shell retires the effect once it is answered
    s.pendingEffects.shift();
    if (decisionPending(s)) return; // a nested effect (Deja Vu's block effect) waits for a decision; its answer resumes the phase
  }
  finish(s);
}

/** Resume only after the interrupting choice and combat have completed. */
export function resumePhaseEffects(s: GameState, gd: GameData, events: EngineEvent[] = []): void {
  if (s.pendingPhase && !decisionPending(s)) drain(s, gd, events);
}

/**
 * Reject unsupported or malformed data before constructing/starting a match: a kind with no op bound on the
 * attach-phase surface, an amount on an op that takes none (or a missing one on an op that takes it), and a threat
 * mode on an op that takes none (T-DATA-017; the op params equal the catalog params).
 */
export function validatePhaseEffect(effect: PhaseEffect): void {
  if (!["begin-turn","end-action"].includes(effect.trigger)) throw new Error(`unsupported phase trigger "${effect.trigger}"`);
  const op=boundOp("attach-phase",effect.kind);
  if (!op) throw new Error(`unsupported phase effect "${effect.kind}"`);
  const counted=op.params.includes("amount");
  if (counted && (!Number.isInteger(effect.amount) || effect.amount! < 1)) throw new Error("phase effect requires a positive card amount");
  if (!counted && effect.amount !== undefined) throw new Error("this phase effect cannot carry a card amount");
  if (effect.threatMode !== undefined && (!op.params.includes("threatMode") || !["normal-movement","placement"].includes(effect.threatMode))) throw new Error("unsupported relocation threat policy");
}

/** Only independent/single triggered effects are accepted until source ordering is resolved. */
export function startPhaseEffects(s: GameState, gd: GameData, phase: "beginning"|"action", events: EngineEvent[] = []): void {
  if (s.pendingChoice || s.pendingPhase) throw new Error("resolve the pending phase decision first");
  const trigger=phase==="beginning"?"begin-turn":"end-action";
  const effects: PendingEffect[]=[...pawnPhaseEffects(s,gd,phase),...controlCardPhaseEffects(s,gd,phase)];
  for (const pawn of s.cybernet.pawns.filter(p=>p.ownerId===currentPlayer(s).id)) for (const [index,att] of (pawn.attachments??[]).entries()) {
    for (const [effectIndex,effect] of (attachedCard(gd,att)?.attach?.phaseEffects??[]).entries()) if (effect.trigger===trigger) {
      validatePhaseEffect(effect);
      effects.push({...effect,id:`${s.turn}:${phase}:${pawn.pawnId}:${index}:${effectIndex}`,playerId:pawn.ownerId,pawnId:pawn.pawnId,cardId:att.cardId});
    }
  }
  s.pendingPhase=phase;s.pendingEffects=effects;
  drain(s, gd, events);
}

export function threatening(s: GameState, coord: Coord): boolean {
  return (s.threats ?? []).some(threat => threat.coord.q === coord.q && threat.coord.r === coord.r && threat.status !== "eliminated");
}

/** Candidate relocation destinations; never changes state or reveals a random outcome. */
export function phaseChoiceTargets(s: GameState, gd: GameData): SpaceRef[] {
  const choice = s.pendingChoice;
  if (choice?.kind !== "relocate-pawn") return [];
  const effect = s.pendingEffects?.[0];
  const targets: SpaceRef[] = [];
  const preview=cloneGameState(s);if(effect) discardSource(preview,gd,effect,[]);
  const from=preview.cybernet.pawnById(choice.pawnId)?.coord;
  for (const placed of s.cybernet.blocks) {
    const block = gd.blocks.find(block => block.id === placed.blockId);
    if (!block || (!effect?.threatMode && threatening(s, placed.coord))) continue;
    if(effect?.threatMode!=="placement" && from && movementEntryError(gd,preview.cybernet,choice.pawnId,from,placed.coord)) continue;
    for (const space of block.spaces ?? []) {
      if(space.effect && effect?.threatMode!=="placement" && (effect?.threatMode!=="normal-movement" || spaceStopError(preview,gd,choice.pawnId,{coord:placed.coord,spaceId:space.id}))) continue;
      if (!canEndOn(gd, s.cybernet, placed.coord, space.id, choice.pawnId)) targets.push({coord:{...placed.coord},spaceId:space.id});
    }
  }
  return targets;
}

export function discardChosen(s: GameState, playerId: string, cardIds: string[], amount: number, events: EngineEvent[]): void {
  const owner = s.players.find(player => player.id === playerId)!;
  const remaining = [...owner.hand];
  if (cardIds.length !== amount) throw new Error(`choose exactly ${amount} physical hand card(s) to discard`);
  for (const cardId of cardIds) {
    const index = remaining.indexOf(cardId);
    if (index < 0) throw new Error("a selected physical hand card is unavailable");
    remaining.splice(index, 1);
  }
  owner.hand = remaining;
  s.discard.push(...cardIds);for(const cardId of cardIds) events.push({type:"card-discarded",cardId});
}

/**
 * Answers the open choice that registry op opened through the shell of the op's surface (T-DATA-018): the
 * pawn-phase shell resolvePawnTheft, the space-effect shell resolveSpaceEffect (T-DATA-019) or the
 * elimination-prevention shell resolveEliminationChoice (T-DATA-021), after which the phase resumes, or the
 * attach-phase shell resolvePhaseChoice, which resumes it itself. Mirror: resolveOpChoice in phase_effects.go.
 */
export function resolveOpChoice(s: GameState, gd: GameData, op: OpDef, a: Action, events: EngineEvent[]): void {
  if (op.bindings.some(b=>b.surface==="pawn-phase")) {resolvePawnTheft(s,gd,a,events);resumePhaseEffects(s,gd,events);}
  else if (op.bindings.some(b=>b.surface==="control-card-phase")) {resolveControlCardPhase(s,gd,a,events);resumePhaseEffects(s,gd,events);}
  else if (op.bindings.some(b=>b.surface==="space-effect")) {resolveSpaceEffect(s,gd,a,events);resumePhaseEffects(s,gd,events);}
  else if (op.bindings.some(b=>b.surface==="elimination-prevention")) {resolveEliminationChoice(s,gd,a,events);resumePhaseEffects(s,gd,events);}
  else resolvePhaseChoice(s,gd,a.choiceId,a.optionId,a.cardIds,a.coord,a.spaceId,events);
}

/**
 * Answers the open attach-phase choice through the op that opened it (its OpChoice, T-DATA-017), then retires the
 * pending effect, offers a normal-movement stop its space effect and resumes. A choice answered by an op on another
 * surface (pawn-phase steal-card, T-DATA-018; space-effect space-discard, T-DATA-019; elimination-prevention
 * prevent-elimination, T-DATA-021) is unsupported here.
 */
export function resolvePhaseChoice(s: GameState, gd: GameData, choiceId: string|undefined, optionId: string|undefined, cardIds: string[] = [], coord?: Coord, spaceId?: string, events: EngineEvent[] = []): void {
  const choice=s.pendingChoice;
  const effect=s.pendingEffects?.[0];
  if (!choice || choice.id!==choiceId || effect?.id!==choice.effectId) throw new Error("unknown or stale phase choice");
  const answered=choiceOp(choice.kind),answer=answered?.choice;
  if (!answer || !answered.op.bindings.some(b=>b.surface==="attach-phase")) throw new Error("unsupported pending phase choice");
  const response: Action={type:"resolve-choice",choiceId,optionId:optionId as Action["optionId"],cardIds,coord,spaceId};
  const outcome=answer.resolve(phaseOpContext(s,gd,effect!,events),{phase:effect!},choice,response);
  delete s.pendingChoice;s.pendingEffects!.shift();if(outcome.stoppedPawn) offerSpaceEffect(s,gd,outcome.stoppedPawn);drain(s,gd,events);
}

/**
 * Whether the current player controls an attached card that skips their whole beginning-of-turn phase, beginning
 * effects and start-of-turn marker removal included (Black Cube, SR-CARD-028).
 */
export function skipsBeginningPhase(s: GameState, gd: GameData): boolean {
  const current = currentPlayer(s).id;
  return s.cybernet.pawns.some((pawn) => pawn.ownerId === current && (pawn.attachments ?? []).some((att) => attachedCard(gd,att)?.attach?.skipsBeginningPhase === true));
}

/** The active player's choice of the next due phase effect (ADR-0029). */
export const PHASE_ORDER_CHOICE_KIND = "phase-order";

function phaseSourceAvailable(s: GameState, gd: GameData, effect: PendingEffect): boolean {
  if (effect.source==="pawn") return pawnPhaseSourceAvailable(s,gd,effect);
  if (effect.source==="control-card") return controlCardPhaseSourceAvailable(s,gd,effect);
  const pawn=s.cybernet.pawnById(effect.pawnId);
  return !!pawn && pawn.ownerId===effect.playerId && !!pawn.attachments?.some(att=>att.cardId===effect.cardId);
}

/** One response per due effect, in queue order (ADR-0029). */
export function phaseOrderResponses(s: GameState): Action[] {
  const choice=s.pendingChoice;
  if (choice?.kind!==PHASE_ORDER_CHOICE_KIND) return [];
  return (s.pendingEffects??[]).map(e=>({type:"resolve-choice",playerId:choice.playerId,choiceId:choice.id,optionId:e.id}) as Action);
}

/** Moves the chosen due effect to the front, marks it chosen and resumes the phase (ADR-0029). */
export function resolvePhaseOrder(s: GameState, gd: GameData, a: Action, events: EngineEvent[]): void {
  const choice=s.pendingChoice;
  if (choice?.kind!==PHASE_ORDER_CHOICE_KIND || choice.id!==a.choiceId) throw new Error("unknown or stale phase-order choice");
  if (a.cardIds?.length || a.coord || a.spaceId || a.targetId) throw new Error("a phase-order answer names only the next effect");
  const effects=s.pendingEffects??[],at=effects.findIndex(e=>e.id===a.optionId);
  if (at<0) throw new Error(`effect "${a.optionId}" is not due`);
  s.pendingEffects=[{...effects[at]!,chosen:true as const},...effects.filter((_,i)=>i!==at)];
  s.pendingChoice=undefined;
  drain(s,gd,events);
}
