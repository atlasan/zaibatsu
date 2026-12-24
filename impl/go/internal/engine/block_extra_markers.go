package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// ValidateExtraControlMarker accepts Freeside's printed under-control instruction only: exactly one additional
// control marker, with no target, scope, threshold or option (SR-BOARD-027).
func ValidateExtraControlMarker(block *domain.Block) error {
	for i, e := range []*domain.BlockEffect{block.Effects.InCybernet, block.Effects.UnderControl} {
		if e == nil || e.Kind != "place-additional-control-marker" {
			continue
		}
		if i != 1 || e.Amount != 1 || e.Target != "" || e.Scope != "" || e.Optional || e.MinimumControlledPawns != 0 || e.MarkerThreshold != 0 {
			return fmt.Errorf("an additional block control marker requires under-control timing and amount 1 without targets or options")
		}
	}
	return nil
}

// PlaceAdditionalControlMarker puts amount more of the controller's markers on the source block. The ordinary
// marker is already placed and victory already checked, so the controller has a marker left; the extra markers
// count for victory and marker thresholds and return to their owner when another player takes the block.
func PlaceAdditionalControlMarker(s *domain.GameState, coord domain.Coord, e *domain.BlockEffect, events *[]EngineEvent) error {
	placed := s.Cybernet.At(coord)
	if s.RulesVersion == "" || placed == nil || placed.OwnerID == "" || e == nil {
		return fmt.Errorf("an additional control marker requires a controlled source block")
	}
	owner := s.PlayerByID(placed.OwnerID)
	if owner == nil || owner.MarkersRemaining() < e.Amount {
		return fmt.Errorf("no control marker remains for the additional block marker")
	}
	placed.ExtraMarkers += e.Amount
	owner.ControlMarkersPlaced += e.Amount
	if events != nil {
		*events = append(*events, EngineEvent{Type: "control-marker-placed", PlayerID: owner.ID, Element: "block", ElementID: fmt.Sprintf("%d,%d", coord.Q, coord.R), Amount: e.Amount})
	}
	checkWin(s)
	return nil
}
