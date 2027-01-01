package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Mercenary control (Shadowraiders rulebook p.11): hire a free mercenary for its printed cost, or steal one for one
// counter more than its control card holds. Losing control by any means returns the counters (control.go).
// Mirror: impl/ts/src/engine/mercenaries.ts.

func pawnControlCard(s *domain.GameState, pawnID string) *domain.ControlCardState {
	for i := range s.ControlCards {
		if c := &s.ControlCards[i]; c.Subject.Kind == "pawn" && c.Subject.ID == pawnID {
			return c
		}
	}
	return nil
}

// hireCost is the counters the player must pay now; ok is false when the pawn cannot be hired.
func hireCost(s *domain.GameState, gd *domain.GameData, playerID, pawnID string) (cost int, ok bool) {
	def, known := gd.PawnByID(pawnID)
	pawn, card := s.Cybernet.PawnByID(pawnID), pawnControlCard(s, pawnID)
	if s.RulesVersion == "" || !known || def.MercCost == 0 || pawn == nil || card == nil || pawn.OwnerID == playerID {
		return 0, false
	}
	if pawn.OwnerID != "" {
		return card.BonusPaid + 1, true
	}
	return def.MercCost, true
}

func hirePawn(s *domain.GameState, gd *domain.GameData, playerID, actorID, targetID string, events *[]EngineEvent) error {
	player, actor, target := s.PlayerByID(playerID), s.Cybernet.PawnByID(actorID), s.Cybernet.PawnByID(targetID)
	if player == nil || actor == nil || actor.OwnerID != playerID || target == nil || actor.Coord != target.Coord {
		return fmt.Errorf("hiring needs a controlled pawn in the mercenary's block")
	}
	cost, ok := hireCost(s, gd, playerID, targetID)
	if !ok {
		return fmt.Errorf("this pawn is not a mercenary you can hire")
	}
	if player.BonusCounters < cost {
		return fmt.Errorf("hiring this mercenary costs %d bonus counters", cost)
	}
	if target.OwnerID != "" {
		detachAll(s, target, events)
	}
	if err := GainPawnControl(s, gd, targetID, playerID, events); err != nil {
		return err
	}
	player.BonusCounters -= cost
	pawnControlCard(s, targetID).BonusPaid = cost
	return nil
}
