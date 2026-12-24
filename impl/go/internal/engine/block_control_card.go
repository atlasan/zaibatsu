package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// ValidateBlockControlCard accepts the printed "Place the <block> card under your control" instruction only:
// under-control timing, no amount, target, scope, threshold or option, and exactly one control card whose
// subject is the block (SR-BOARD-028).
func ValidateBlockControlCard(block *domain.Block, gd *domain.GameData) error {
	for i, e := range []*domain.BlockEffect{block.Effects.InCybernet, block.Effects.UnderControl} {
		if e == nil || e.Kind != "gain-control-card" {
			continue
		}
		if i != 1 || e.Amount != 0 || e.Target != "" || e.Scope != "" || e.Optional || e.MinimumControlledPawns != 0 || e.MarkerThreshold != 0 {
			return fmt.Errorf("a block control card requires under-control timing without amounts, targets or options")
		}
		if gd != nil && len(blockControlCardIDs(gd, block.ID)) != 1 {
			return fmt.Errorf("block %s needs exactly one control card for its gain-control-card effect", block.ID)
		}
	}
	return nil
}

func blockControlCardIDs(gd *domain.GameData, blockID string) []string {
	ids := []string{}
	for _, c := range gd.ControlCards {
		if c.Subject.Kind == "block" && c.Subject.ID == blockID {
			ids = append(ids, c.ID)
		}
	}
	return ids
}

// GainBlockControlCard moves the source block's one physical control card into its controller's control zone.
// A takeover resolves the effect again for the new controller, so the card follows control of the block.
func GainBlockControlCard(s *domain.GameState, coord domain.Coord, events *[]EngineEvent) error {
	placed := s.Cybernet.At(coord)
	if s.RulesVersion == "" || placed == nil || placed.OwnerID == "" || s.PlayerByID(placed.OwnerID) == nil {
		return fmt.Errorf("a block control card requires a controlled source block")
	}
	var card *domain.ControlCardState
	count := 0
	for i := range s.ControlCards {
		if c := &s.ControlCards[i]; c.Subject.Kind == "block" && c.Subject.ID == placed.BlockID {
			card = c
			count++
		}
	}
	if count != 1 {
		return fmt.Errorf("a block control card requires exactly one physical card for the block")
	}
	previous := card.OwnerID
	card.OwnerID = placed.OwnerID
	card.Zone = "control"
	if previous != placed.OwnerID && events != nil {
		*events = append(*events, EngineEvent{Type: EventControlChanged, Element: "control-card", ElementID: card.CardID, CardID: card.CardID, FromOwnerID: previous, ToOwnerID: placed.OwnerID})
	}
	return nil
}

// ControlCardHandSize sums the printed hand-size amounts of the block control cards in the player's control zone.
func ControlCardHandSize(s *domain.GameState, gd *domain.GameData, playerID string) int {
	total := 0
	for _, card := range s.ControlCards {
		if card.OwnerID != playerID || card.Zone != "control" {
			continue
		}
		for _, def := range gd.ControlCards {
			if def.ID == card.CardID {
				total += def.HandSize
			}
		}
	}
	return total
}
