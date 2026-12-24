package engine

import (
	"fmt"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

type HandSizeProfile struct {
	Base        int `json:"base"`
	Attachments int `json:"attachments"`
	Spaces      int `json:"spaces"`
	// ControlCards is the sum of held block control cards' printed hand-size amounts (SR-BOARD-028).
	ControlCards int `json:"controlCards,omitempty"`
	Maximum      int `json:"maximum"`
}

func ValidateHandSizeSpaces(block *domain.Block) error {
	for _, sp := range block.Spaces {
		m := sp.Modifier
		if m != nil && m.Kind == "hand-size" && (m.Amount == 0 || m.Dice != nil) {
			return fmt.Errorf("hand-size space requires a nonzero signed amount without defense dice")
		}
	}
	return nil
}

// HandSizeProfileFor sums the player's base, attachment and space hand-size contributions; the modifier of each
// space a controlled pawn occupies answers the hand-size query through its bound space-modifier op
// (space-hand-size, T-DATA-020).
func HandSizeProfileFor(s *domain.GameState, gd *domain.GameData, playerID string) (HandSizeProfile, error) {
	p := s.PlayerByID(playerID)
	if p == nil {
		return HandSizeProfile{}, fmt.Errorf("hand-size profile requires a registered player")
	}
	_, attached := PlayerAttachmentModifiers(s, gd, playerID)
	profile := HandSizeProfile{Base: p.MaxHandSize, Attachments: attached}
	if s.RulesVersion != "" {
		for _, pawn := range s.Cybernet.Pawns {
			if pawn.OwnerID != playerID {
				continue
			}
			placed := s.Cybernet.At(pawn.Coord)
			if placed == nil {
				continue
			}
			block, ok := gd.BlockByID(placed.BlockID)
			if !ok {
				continue
			}
			for _, sp := range block.Spaces {
				if sp.ID != pawn.SpaceID {
					continue
				}
				if answer := querySpaceModifier(OpQueryHandSize, sp.Modifier, nil); answer.Answered {
					if err := ValidateHandSizeSpaces(block); err != nil {
						return profile, err
					}
					profile.Spaces += answer.Amount
				}
			}
		}
	}
	if s.RulesVersion != "" {
		profile.ControlCards = ControlCardHandSize(s, gd, playerID)
	}
	profile.Maximum = max(0, profile.Base+profile.Attachments+profile.Spaces+profile.ControlCards)
	return profile, nil
}
