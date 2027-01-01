package engine

import (
	"fmt"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
	"slices"
)

// MarkerSacrificeBatch is the PendingBlockSacrifices kind for Hacktivism's marker sacrifice (ADR-0039).
const MarkerSacrificeBatch = "marker"

// PlacedMarkerIDs lists the physical locations of a player's control markers in the Cybernet, in allocation order:
// "block:q,r" for a controlled block and "control-card:<id>" for a marked control card (ADR-0037 point 5). A completed
// mission stands in front of its player, outside the Cybernet.
func PlacedMarkerIDs(s *domain.GameState, playerID string) []string {
	ids := []string{}
	for _, a := range ControlMarkerAllocations(s) {
		if a.PlayerID == playerID && a.Kind != "mission" && a.Amount > 0 {
			ids = append(ids, a.Kind+":"+a.ElementID)
		}
	}
	return ids
}

// BeginMarkerSacrifices opens Hacktivism's batch: every player with a placed marker sacrifices one of them.
func BeginMarkerSacrifices(s *domain.GameState, gd *domain.GameData, coord domain.Coord, effect *domain.BlockEffect) error {
	if s.RulesVersion == "" || s.PendingChoice != nil || s.PendingBlockDiscards != nil || s.PendingBlockSacrifices != nil || s.PendingAttack != nil || s.PendingThreats != nil {
		return fmt.Errorf("marker sacrifice requires an independent source resolution window")
	}
	placed := s.Cybernet.At(coord)
	if placed == nil {
		return fmt.Errorf("marker sacrifice requires a placed block")
	}
	if effect == nil || effect.Kind != "return-control-marker" || effect.Amount != 1 {
		return fmt.Errorf("unsupported control-marker sacrifice descriptor")
	}
	serial := s.DecisionSerial + 1
	decisions := []domain.BlockSacrificeDecision{}
	for _, p := range s.Players {
		if ids := PlacedMarkerIDs(s, p.ID); len(ids) > 0 {
			decisions = append(decisions, domain.BlockSacrificeDecision{ID: fmt.Sprintf("sacrifice:%d:%s", serial, p.ID), PlayerID: p.ID, CandidatePawnIDs: []string{}, CandidateMarkerIDs: ids})
		}
	}
	if len(decisions) == 0 {
		return nil
	}
	s.DecisionSerial = serial
	s.PendingBlockSacrifices = &domain.PendingBlockSacrifices{BlockID: placed.BlockID, Coord: coord, Decisions: decisions, Kind: MarkerSacrificeBatch}
	s.PendingChoice = BlockSacrificeChoice(s, decisions[0].ID)
	return nil
}

func markerSacrificeOptions(s *domain.GameState, id string) []Action {
	responses := []Action{}
	choice := BlockSacrificeChoice(s, id)
	if choice == nil {
		return responses
	}
	current := PlacedMarkerIDs(s, choice.PlayerID)
	for _, d := range s.PendingBlockSacrifices.Decisions {
		if d.ID != id {
			continue
		}
		for _, markerID := range d.CandidateMarkerIDs {
			if slices.Contains(current, markerID) {
				responses = append(responses, Action{Type: ActResolveChoice, PlayerID: choice.PlayerID, ChoiceID: choice.ID, OptionID: "sacrifice", TargetID: markerID})
			}
		}
	}
	return responses
}

func resolveMarkerSacrifice(s *domain.GameState, gd *domain.GameData, a Action, events *[]EngineEvent) error {
	batch, choice := s.PendingBlockSacrifices, BlockSacrificeChoice(s, a.ChoiceID)
	playerID := a.PlayerID
	if playerID == "" {
		playerID = s.CurrentPlayerPtr().ID
	}
	invalid := fmt.Errorf("choose one of your placed control markers for the required sacrifice")
	if batch == nil || choice == nil || playerID != choice.PlayerID || a.OptionID != "sacrifice" || a.TargetID == "" || a.CardID != "" || len(a.CardIDs) > 0 || a.PawnID != "" || len(a.TargetIDs) > 0 || a.Coord != nil || a.SpaceID != "" || len(a.Path) > 0 || a.SlotRef != "" || a.AttachmentID != "" || a.Joint || a.ExtraSkulls != 0 || a.ExtraRollDice != 0 || a.MovementIndex != 0 || a.Dir != 0 || a.Rotation != 0 {
		return invalid
	}
	if !slices.ContainsFunc(markerSacrificeOptions(s, choice.ID), func(r Action) bool { return r.TargetID == a.TargetID }) {
		return invalid
	}
	for i := range batch.Decisions {
		d := &batch.Decisions[i]
		if d.ID == choice.ID {
			d.MarkerID = a.TargetID
			d.Submitted = true
			*events = append(*events, EngineEvent{Type: EventMarkerSacrificeSelected, PlayerID: d.PlayerID, ElementID: d.MarkerID})
		}
	}
	for _, d := range batch.Decisions {
		if !d.Submitted {
			s.PendingChoice = BlockSacrificeChoice(s, d.ID)
			return nil
		}
	}
	// Each player removes only their own marker, so the batch revalidates and then applies in seat order.
	for _, d := range batch.Decisions {
		if !slices.Contains(PlacedMarkerIDs(s, d.PlayerID), d.MarkerID) {
			return fmt.Errorf("a committed control marker is no longer placed")
		}
	}
	for _, d := range batch.Decisions {
		if err := returnPlacedMarker(s, d.PlayerID, d.MarkerID, events); err != nil {
			return err
		}
	}
	s.PendingChoice = nil
	s.PendingBlockSacrifices = nil
	return DeployThreats(s, gd, batch.Coord)
}

// returnPlacedMarker takes one marker back to its owner's supply. The transition delta reports a block's control
// change and a card marker's return; only a block marker's return is reported here. A block keeps its controller while an additional
// marker remains (Freeside); its last marker leaves it uncontrolled. A control card's marker leaves pawn control as is.
func returnPlacedMarker(s *domain.GameState, playerID, markerID string, events *[]EngineEvent) error {
	player := s.PlayerByID(playerID)
	if player == nil || player.ControlMarkersPlaced < 1 {
		return fmt.Errorf("a committed control marker is no longer placed")
	}
	for _, b := range s.Cybernet.Blocks {
		elementID := fmt.Sprintf("%d,%d", b.Coord.Q, b.Coord.R)
		if b.OwnerID != playerID || "block:"+elementID != markerID {
			continue
		}
		player.ControlMarkersPlaced--
		*events = append(*events, EngineEvent{Type: "control-marker-returned", PlayerID: playerID, Element: "block", ElementID: elementID, Amount: 1})
		if b.ExtraMarkers > 0 {
			b.ExtraMarkers--
			return nil
		}
		b.OwnerID = ""
		return nil
	}
	for i := range s.ControlCardMarkers {
		m := &s.ControlCardMarkers[i]
		if m.PlayerID != playerID || "control-card:"+m.CardID != markerID || m.Amount < 1 {
			continue
		}
		player.ControlMarkersPlaced--
		m.Amount--
		if m.Amount == 0 {
			s.ControlCardMarkers = append(s.ControlCardMarkers[:i], s.ControlCardMarkers[i+1:]...)
		}
		return nil
	}
	return fmt.Errorf("a committed control marker is no longer placed")
}
