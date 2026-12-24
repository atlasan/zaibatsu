package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// SacrificeAttackCard returns the activated sacrifice attack of an attachment on the pawn, or nil.
func SacrificeAttackCard(gd *domain.GameData, pob *domain.PawnOnBoard, cardID string) *domain.SacrificeAttack {
	for _, att := range pob.Attachments {
		if att.CardID != cardID {
			continue
		}
		if card := cardByID(gd, cardID); card != nil && card.Attach != nil && card.Attach.SacrificeAttack != nil {
			return card.Attach.SacrificeAttack
		}
	}
	return nil
}

// ActivateSacrificeAttack resolves an attached card's activated "Sacrifice this pawn: attack each pawn in this
// block" (Kamikaze, SR-CARD-030, provisional). The controller sacrifices the pawn as the cost, and elimination
// cleanup discards its attachments, the source included. Then one seeded roll of the printed skulls applies to
// every pawn left in that block as a p.23 area attack. A sacrifice or a defeat that an attached card may prevent
// is refused before any change.
func ActivateSacrificeAttack(s *domain.GameState, gd *domain.GameData, playerID, pawnID, cardID string, events *[]EngineEvent) error {
	pob := s.Cybernet.PawnByID(pawnID)
	if pob == nil {
		return fmt.Errorf("pawn %q is not on the board", pawnID)
	}
	if pob.OwnerID != playerID {
		return fmt.Errorf("only the controller may activate an attached card")
	}
	attack := SacrificeAttackCard(gd, pob, cardID)
	if attack == nil {
		return fmt.Errorf("pawn %q carries no activatable card %q", pawnID, cardID)
	}
	if len(PreventionCards(s, gd, pawnID)) > 0 {
		return fmt.Errorf("sacrificing a pawn that may prevent its elimination is unresolved; this combination remains provisional")
	}
	coord := pob.Coord
	if _, err := attemptEliminatePawn(s, gd, pawnID, "sacrifice", events); err != nil {
		return err
	}
	return phaseAreaAttack(&OpContext{State: s, Data: gd, Surface: OpSurfaceAttachPhase, SourceID: cardID, Actor: playerID, Events: events}, cardID, attack.Skulls, &coord)
}
