package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Completed Mission cards in front of their owners (Shadowraiders rulebook pp.5, 19): the control markers they hold,
// and the NORAD instruction that moves one. Mirror: impl/ts/src/engine/completed-missions.ts.

// placeMissionMarkers places up to amount of the owner's remaining control markers on a mission.
func placeMissionMarkers(s *domain.GameState, mission *domain.CompletedMission, amount int, events *[]EngineEvent) {
	p := s.PlayerByID(mission.OwnerID)
	placed := min(amount, p.ControlMarkersTotal-p.ControlMarkersPlaced)
	p.ControlMarkersPlaced += placed
	mission.Markers = placed
	if placed > 0 {
		*events = append(*events, EngineEvent{Type: "control-marker-placed", PlayerID: p.ID, CardID: mission.CardID, Element: "mission", ElementID: mission.CardID, Amount: placed})
	}
}

// completeMission puts a completed mission in front of its player with one marker per medal earned (p.19).
func completeMission(s *domain.GameState, playerID, cardID string, medals int, events *[]EngineEvent) error {
	if s.PlayerByID(playerID) == nil {
		return fmt.Errorf("a completed mission needs a player")
	}
	s.CompletedMissions = append(s.CompletedMissions, domain.CompletedMission{CardID: cardID, OwnerID: playerID})
	*events = append(*events, EngineEvent{Type: "mission-completed", PlayerID: playerID, CardID: cardID, Amount: medals})
	placeMissionMarkers(s, &s.CompletedMissions[len(s.CompletedMissions)-1], medals, events)
	checkWin(s)
	return nil
}

// beginTakeMission opens the controller's choice of another player's completed mission; without one the effect does
// nothing.
func beginTakeMission(ctx *OpContext) error {
	s := ctx.State
	if s.PlayerByID(ctx.Actor) == nil {
		return fmt.Errorf("taking a mission requires a controlled source block")
	}
	available := false
	for _, m := range s.CompletedMissions {
		available = available || m.OwnerID != ctx.Actor
	}
	if !available {
		return nil
	}
	if s.PendingChoice != nil || s.PendingAttack != nil || s.PendingThreats != nil || len(s.PendingEliminations) > 0 {
		return fmt.Errorf("finish pending resolution before taking a mission")
	}
	s.DecisionSerial++
	id := fmt.Sprintf("take-mission-%d", s.DecisionSerial)
	at := *ctx.Coord
	s.PendingChoice = &domain.PendingChoice{ID: id, PlayerID: ctx.Actor, Kind: "take-mission", EffectID: id, BlockID: ctx.SourceID, Reference: &at}
	return nil
}

// TakeMissionResponses lists one response per completed mission of another player.
func TakeMissionResponses(s *domain.GameState) []Action {
	out := []Action{}
	c := s.PendingChoice
	if c == nil || c.Kind != "take-mission" {
		return out
	}
	for _, m := range s.CompletedMissions {
		if m.OwnerID != c.PlayerID {
			out = append(out, Action{Type: ActResolveChoice, PlayerID: c.PlayerID, ChoiceID: c.ID, OptionID: "take", CardID: m.CardID})
		}
	}
	return out
}

// ResolveTakeMission moves the chosen card with as many of the new owner's markers as it held; a player with fewer
// markers left places all of them, which wins (SH-MODE-002).
func ResolveTakeMission(s *domain.GameState, a Action, events *[]EngineEvent) error {
	c := s.PendingChoice
	if c == nil || c.Kind != "take-mission" || a.ChoiceID != c.ID || len(a.CardIDs) > 0 || a.TargetID != "" || len(a.TargetIDs) > 0 || a.PawnID != "" || a.Coord != nil || a.SpaceID != "" || len(a.Path) > 0 || a.AttachmentID != "" || a.SlotRef != "" || a.Joint || a.MovementIndex != 0 || a.Dir != 0 || a.Rotation != 0 || a.ExtraSkulls != 0 || a.ExtraRollDice != 0 {
		return fmt.Errorf("choose one completed mission without another action, target or cost")
	}
	var mission *domain.CompletedMission
	for i := range s.CompletedMissions {
		if m := &s.CompletedMissions[i]; a.OptionID == "take" && a.CardID != "" && m.CardID == a.CardID && m.OwnerID != c.PlayerID {
			mission = m
			break
		}
	}
	if mission == nil {
		return fmt.Errorf("choose a completed mission of another player")
	}
	from, markers := mission.OwnerID, mission.Markers
	s.PlayerByID(from).ControlMarkersPlaced -= markers
	if markers > 0 {
		*events = append(*events, EngineEvent{Type: "control-marker-returned", PlayerID: from, CardID: mission.CardID, Element: "mission", ElementID: mission.CardID, Amount: markers})
	}
	mission.OwnerID = c.PlayerID
	*events = append(*events, EngineEvent{Type: EventControlChanged, Element: "mission", ElementID: mission.CardID, CardID: mission.CardID, FromOwnerID: from, ToOwnerID: c.PlayerID})
	s.PendingChoice = nil
	placeMissionMarkers(s, mission, markers, events)
	checkWin(s)
	return nil
}
