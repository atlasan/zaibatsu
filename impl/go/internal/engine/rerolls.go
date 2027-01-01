package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// One repeated dice roll per turn for the holder of a control card that allows it (Arkadia, SH-BOARD-005). A roll that
// waits for an assignment or a path is repeated while it waits; a failed Icebreak waits for the decision itself.
// Mirror: impl/ts/src/engine/rerolls.ts.

func canReroll(s *domain.GameState, gd *domain.GameData, playerID string) bool {
	p := s.PlayerByID(playerID)
	if s.RulesVersion == "" || p != nil && p.OncePerTurnUsed["reroll"] {
		return false
	}
	for _, card := range s.ControlCards {
		if card.OwnerID != playerID || card.Zone != "control" {
			continue
		}
		for _, def := range gd.ControlCards {
			if def.ID == card.CardID && def.RerollPerTurn > 0 {
				return true
			}
		}
	}
	return false
}

func spendReroll(s *domain.GameState, gd *domain.GameData, playerID string) error {
	if !canReroll(s, gd, playerID) {
		return fmt.Errorf("no dice reroll is available this turn")
	}
	s.PlayerByID(playerID).OncePerTurnUsed["reroll"] = true
	return nil
}

// rerollAttack repeats the whole attack roll before its dice are assigned.
func rerollAttack(s *domain.GameState, gd *domain.GameData, playerID string) (PublicAttackResult, error) {
	attack := s.PendingAttack
	if attack == nil || attack.PlayerID != playerID {
		return PublicAttackResult{}, fmt.Errorf("no attack roll to repeat")
	}
	if err := spendReroll(s, gd, playerID); err != nil {
		return PublicAttackResult{}, err
	}
	attack.Roll = AttackRoll(s.RNG, len(attack.Roll))
	return PublicAttackResult{append([]int{}, attack.Roll...)}, nil
}

func offerIcebreakReroll(s *domain.GameState, gd *domain.GameData, playerID, pawnID string, coord domain.Coord, icebreak domain.PendingIcebreak) bool {
	if !canReroll(s, gd, playerID) {
		return false
	}
	s.DecisionSerial++
	id := fmt.Sprintf("reroll-%d", s.DecisionSerial)
	s.PendingChoice = &domain.PendingChoice{ID: id, PlayerID: playerID, Kind: "icebreak-reroll", EffectID: id, PawnID: pawnID, Reference: &coord, Icebreak: &icebreak}
	return true
}

func icebreakRerollResponses(s *domain.GameState) []Action {
	c := s.PendingChoice
	if c == nil || c.Kind != "icebreak-reroll" {
		return []Action{}
	}
	return []Action{{Type: ActResolveChoice, PlayerID: c.PlayerID, ChoiceID: c.ID, OptionID: "reroll"}, {Type: ActResolveChoice, PlayerID: c.PlayerID, ChoiceID: c.ID, OptionID: "keep"}}
}

func resolveIcebreakReroll(s *domain.GameState, gd *domain.GameData, a Action, events *[]EngineEvent) error {
	c := s.PendingChoice
	if c == nil || c.Kind != "icebreak-reroll" || a.ChoiceID != c.ID || a.OptionID != "reroll" && a.OptionID != "keep" {
		return fmt.Errorf("repeat the Icebreaker roll or keep it")
	}
	s.PendingChoice = nil
	var roll []int
	if a.OptionID == "reroll" {
		if err := spendReroll(s, gd, c.PlayerID); err != nil {
			return err
		}
		roll = AttackRoll(s.RNG, c.Icebreak.Dice)
		*events = append(*events, EngineEvent{Type: EventRoll, PlayerID: c.PlayerID, PawnID: c.PawnID, Roll: append([]int{}, roll...)})
	}
	return settleIcebreakReroll(s, gd, c, roll, events)
}
