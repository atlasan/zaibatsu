import type { GameState } from "../domain/types.ts";

/** Keep the physical control card in the same control zone as its pawn. */
export function setPawnControl(s: GameState, pawnId: string, ownerId: string): void {
  const pawn = s.cybernet.pawnById(pawnId);
  if (pawn) pawn.ownerId = ownerId;
  for (const card of s.controlCards ?? []) {
    if (card.subject.kind === "pawn" && card.subject.id === pawnId) {
      // Counters paid for a mercenary return to the player who loses it (Shadowraiders p.11).
      if (card.bonusPaid && card.ownerId !== ownerId) {
        const payer = s.players.find((player) => player.id === card.ownerId);
        if (payer) payer.bonusCounters += card.bonusPaid;
        delete card.bonusPaid;
      }
      card.ownerId = ownerId;
      if (s.rulesVersion) card.zone = ownerId ? "control" : "common";
    }
  }
}
