package engine

import (
	"fmt"
	"slices"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// ValidateControlCardPhaseEffects rejects unsupported printed control-card phase effects before execution: at
// most one, on a block control card, at the beginning of the turn, optional, with an op bound on the
// control-card-phase surface (SR-BOARD-029).
func ValidateControlCardPhaseEffects(card *domain.ControlCard) error {
	if len(card.PhaseEffects) > 1 {
		return fmt.Errorf("unsupported multiple control-card phase effects")
	}
	for _, e := range card.PhaseEffects {
		if card.Subject.Kind != "block" || e.Trigger != "begin-turn" || !e.Optional || boundOp(OpSurfaceControlCardPhase, e.Kind) == nil {
			return fmt.Errorf("unsupported control-card phase effect")
		}
	}
	return nil
}

// ControlCardPhaseEffects queues the beginning effects of the control cards the current player holds.
func ControlCardPhaseEffects(s *domain.GameState, gd *domain.GameData, phase string) []domain.PendingEffect {
	out := []domain.PendingEffect{}
	if phase != "beginning" || s.RulesVersion == "" {
		return out
	}
	current := s.CurrentPlayerPtr().ID
	for _, held := range s.ControlCards {
		if held.OwnerID != current || held.Zone != "control" {
			continue
		}
		for _, def := range gd.ControlCards {
			if def.ID != held.CardID {
				continue
			}
			for i, e := range def.PhaseEffects {
				if e.Trigger == "begin-turn" {
					out = append(out, domain.PendingEffect{PhaseEffect: domain.PhaseEffect{Trigger: e.Trigger, Kind: e.Kind}, ID: fmt.Sprintf("%d:%s:%s:control:%d", s.Turn, phase, def.ID, i), PlayerID: current, CardID: def.ID, Source: "control-card", Optional: e.Optional})
				}
			}
		}
	}
	return out
}

// ControlCardPhaseSourceAvailable reports whether the effect's player still holds the printed card.
func ControlCardPhaseSourceAvailable(s *domain.GameState, gd *domain.GameData, e domain.PendingEffect) bool {
	held := slices.ContainsFunc(s.ControlCards, func(c domain.ControlCardState) bool {
		return c.CardID == e.CardID && c.OwnerID == e.PlayerID && c.Zone == "control"
	})
	if !held {
		return false
	}
	for _, def := range gd.ControlCards {
		if def.ID == e.CardID {
			return slices.ContainsFunc(def.PhaseEffects, func(p domain.ControlCardPhaseEffect) bool { return p.Kind == e.Kind && p.Trigger == e.Trigger })
		}
	}
	return false
}

// ResolveControlCardPhase is the control-card-phase choice shell: it checks the open choice is current and
// answered by the op bound to the pending effect's kind, runs that op's OpChoice and retires the effect.
// resolveOpChoice then resumes the phase.
func ResolveControlCardPhase(s *domain.GameState, gd *domain.GameData, a Action, events *[]EngineEvent) error {
	c := s.PendingChoice
	if c == nil || a.ChoiceID != c.ID || len(s.PendingEffects) == 0 {
		return fmt.Errorf("unknown or stale control-card choice")
	}
	op, answer := choiceOp(c.Kind)
	e := s.PendingEffects[0]
	if answer.Resolve == nil || e.Source != "control-card" || c.EffectID != e.ID || boundOp(OpSurfaceControlCardPhase, e.Kind) != op || !ControlCardPhaseSourceAvailable(s, gd, e) {
		return fmt.Errorf("unknown or stale control-card choice")
	}
	if _, err := answer.Resolve(phaseOpContext(s, gd, e, events), OpEffect{Phase: &e}, c, a); err != nil {
		return err
	}
	s.PendingChoice = nil
	s.PendingEffects = s.PendingEffects[1:]
	return nil
}
