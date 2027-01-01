package engine

import (
	"fmt"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

type ControlMarkerAllocation struct {
	PlayerID  string `json:"playerId"`
	Kind      string `json:"kind"`
	ElementID string `json:"elementId"`
	Amount    int    `json:"amount"`
}

// ControlMarkerAllocations returns detached public physical locations, including ordinary block markers.
func ControlMarkerAllocations(s *domain.GameState) []ControlMarkerAllocation {
	out := []ControlMarkerAllocation{}
	for _, b := range s.Cybernet.Blocks {
		if b.OwnerID != "" {
			out = append(out, ControlMarkerAllocation{b.OwnerID, "block", fmt.Sprintf("%d,%d", b.Coord.Q, b.Coord.R), 1 + b.ExtraMarkers})
		}
	}
	for _, m := range s.ControlCardMarkers {
		out = append(out, ControlMarkerAllocation{m.PlayerID, "control-card", m.CardID, m.Amount})
	}
	for _, m := range s.CompletedMissions {
		if m.Markers > 0 {
			out = append(out, ControlMarkerAllocation{m.OwnerID, "mission", m.CardID, m.Markers})
		}
	}
	return out
}

// GainPawnControl represents actual acquisition; Reboot and zone synchronization use SetPawnControl. It is the
// control-marker surface shell (T-DATA-022): a pawn's control-marker effect must have an op bound on that surface,
// and once every check passes, any previous allocation is returned and control changes, that op places the new
// controller's marker.
func GainPawnControl(s *domain.GameState, gd *domain.GameData, pawnID, ownerID string, sinks ...*[]EngineEvent) error {
	var events *[]EngineEvent
	if len(sinks) > 0 {
		events = sinks[0]
	}
	previous := ""
	if p := s.Cybernet.PawnByID(pawnID); p != nil {
		previous = p.OwnerID
	}
	changed := func() {
		if events != nil && previous != ownerID {
			*events = append(*events, EngineEvent{Type: EventControlChanged, Element: "pawn", ElementID: pawnID, FromOwnerID: previous, ToOwnerID: ownerID})
		}
	}
	if s.RulesVersion == "" {
		SetPawnControl(s, pawnID, ownerID)
		changed()
		return nil
	}
	owner := s.PlayerByID(ownerID)
	if owner == nil {
		return fmt.Errorf("pawn control requires a registered player")
	}
	var effect *domain.ControlMarkerEffect
	if def, ok := gd.PawnByID(pawnID); ok {
		effect = def.ControlMarkerEffect
	}
	cards := []domain.ControlCardState{}
	for _, c := range s.ControlCards {
		if c.Subject.Kind == "pawn" && c.Subject.ID == pawnID {
			cards = append(cards, c)
		}
	}
	marked := []domain.ControlCardMarker{}
	for _, m := range s.ControlCardMarkers {
		for _, c := range cards {
			if c.CardID == m.CardID {
				marked = append(marked, m)
			}
		}
	}
	var op *OpDef
	if effect != nil {
		op = boundOp(OpSurfaceControlMarker, effect.Kind)
	}
	if effect != nil && (op == nil || effect.Amount != 1 && effect.Amount != 2) {
		return fmt.Errorf("unsupported control-marker effect")
	}
	if len(marked) > 1 {
		return fmt.Errorf("duplicate control-card marker allocation")
	}
	if effect != nil && len(cards) != 1 {
		return fmt.Errorf("control-marker effect requires one physical control card")
	}
	if effect != nil && cards[0].OwnerID == ownerID {
		return nil
	}
	for _, m := range marked {
		if m.PlayerID == ownerID {
			// The card still bears this player's marker (ADR-0037): it keeps counting and no second marker is placed.
			SetPawnControl(s, pawnID, ownerID)
			changed()
			return nil
		}
		p := s.PlayerByID(m.PlayerID)
		if m.Amount < 1 || p == nil || p.ControlMarkersPlaced < m.Amount {
			return fmt.Errorf("invalid control-card marker allocation")
		}
	}
	if effect != nil && owner.ControlMarkersPlaced >= owner.ControlMarkersTotal {
		return fmt.Errorf("no control marker remains for the control card")
	}
	for _, m := range marked {
		s.PlayerByID(m.PlayerID).ControlMarkersPlaced -= m.Amount
		if events != nil {
			*events = append(*events, EngineEvent{Type: "control-marker-returned", PlayerID: m.PlayerID, CardID: m.CardID, Element: "control-card", ElementID: m.CardID})
		}
	}
	if len(marked) > 0 {
		kept := []domain.ControlCardMarker{}
		for _, m := range s.ControlCardMarkers {
			remove := false
			for _, old := range marked {
				if m == old {
					remove = true
				}
			}
			if !remove {
				kept = append(kept, m)
			}
		}
		s.ControlCardMarkers = kept
	}
	SetPawnControl(s, pawnID, ownerID)
	changed()
	if effect != nil {
		sink := events
		if sink == nil {
			sink = &[]EngineEvent{} // a caller without a sink reads the placement from the state delta
		}
		ctx := &OpContext{State: s, Data: gd, Surface: OpSurfaceControlMarker, Trigger: "on-control", SourceID: pawnID, Actor: ownerID, Events: sink}
		if _, err := op.Resolve(ctx, OpEffect{ControlMarker: &OpControlMarker{Effect: effect, CardID: cards[0].CardID}}); err != nil {
			return err
		}
	}
	return nil
}
