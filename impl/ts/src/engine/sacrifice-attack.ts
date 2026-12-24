// Activated sacrifice attacks of attached cards (Kamikaze, SR-CARD-030, provisional).
// Mirror: impl/go/internal/engine/sacrifice_attack.go.
import type {EngineEvent} from "./index.ts";
import type {OpContext} from "./ops-define.ts";
import type {PawnOnBoard} from "../domain/pawn_board.ts";
import type {GameData, GameState} from "../domain/types.ts";
import {eliminatePawn} from "./combat.ts";
import {phaseAreaAttack} from "./op-attack-cybernet.ts";
import {preventionCards} from "./prevention.ts";

/** The activated sacrifice attack of an attachment on the pawn, or undefined. */
export function sacrificeAttackCard(gd: GameData, pob: PawnOnBoard, cardId: string): {skulls: number} | undefined {
  if (!(pob.attachments ?? []).some((att) => att.cardId === cardId)) return undefined;
  return gd.cards.find((card) => card.id === cardId)?.attach?.sacrificeAttack;
}

/**
 * Resolves an attached card's activated "Sacrifice this pawn: attack each pawn in this block". The controller
 * sacrifices the pawn as the cost, and elimination cleanup discards its attachments, the source included. Then one
 * seeded roll of the printed skulls applies to every pawn left in that block as a p.23 area attack. A sacrifice or
 * a defeat that an attached card may prevent is refused before any change.
 */
export function activateSacrificeAttack(s: GameState, gd: GameData, playerId: string, pawnId: string, cardId: string, events: EngineEvent[]): void {
  const pob = s.cybernet.pawnById(pawnId);
  if (!pob) throw new Error(`pawn "${pawnId}" is not on the board`);
  if (pob.ownerId !== playerId) throw new Error("only the controller may activate an attached card");
  const attack = sacrificeAttackCard(gd, pob, cardId);
  if (!attack) throw new Error(`pawn "${pawnId}" carries no activatable card "${cardId}"`);
  if (preventionCards(s, gd, pawnId).length) throw new Error("sacrificing a pawn that may prevent its elimination is unresolved; this combination remains provisional");
  const coord = {...pob.coord};
  eliminatePawn(s, pawnId, gd, "sacrifice", events);
  const ctx: OpContext = {state: s, data: gd, surface: "attach-phase", trigger: "", sourceId: cardId, actor: playerId, events};
  phaseAreaAttack(ctx, cardId, attack.skulls, coord);
}
