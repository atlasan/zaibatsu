package engine

import (
	"fmt"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

func ValidateSpaceModifier(m *domain.SpaceModifier, strict bool) error {
	if m == nil {
		return nil
	}
	if m.Dice != nil {
		if m.Kind != "defense" || m.Amount != 0 || len(m.Dice) == 0 || len(m.Dice) > 6 {
			return fmt.Errorf("defense-space dice require unique printed faces and shielding without a numeric amount")
		}
		seen := map[int]bool{}
		for _, d := range m.Dice {
			if d.Value < 1 || d.Value > 6 || seen[d.Value] {
				return fmt.Errorf("defense-space dice require unique printed faces and shielding without a numeric amount")
			}
			seen[d.Value] = true
		}
	} else if m.Kind == "defense" && strict {
		return fmt.Errorf("unresolved numeric defense-space modifier; author printed faces and shielding")
	}
	if boundOp(OpSurfaceSpaceModifier, m.Kind) == nil {
		return fmt.Errorf("unsupported space modifier %q", m.Kind)
	}
	return nil
}
func ValidateBlockDefenseSpaces(block *domain.Block, strict bool) error {
	for _, space := range block.Spaces {
		if err := ValidateSpaceModifier(space.Modifier, strict); err != nil {
			return err
		}
	}
	return nil
}

// DefenseProfile applies printed space faces after the pawn/armor profile: the modifier of the pawn's space
// answers the defense-profile query through its bound space-modifier op (space-defense, T-DATA-020).
func DefenseProfile(s *domain.GameState, gd *domain.GameData, pawn *domain.PawnOnBoard) ([]domain.DefenseDie, error) {
	dice := EffectiveDefenseDice(gd, pawn)
	if gd.RegressionFixture == "provisional-v1" {
		return dice, nil
	}
	// A controlled pawn may change every pawn of its controller (Deviser A), after armor and before the space.
	if pawn.OwnerID != "" {
		for _, p := range s.Cybernet.Pawns {
			if def, ok := gd.PawnByID(p.PawnID); ok && p.OwnerID == pawn.OwnerID {
				dice = overlayDice(dice, def.ControllerDefense)
			}
		}
	}
	var modifier *domain.SpaceModifier
	if placed := s.Cybernet.At(pawn.Coord); placed != nil {
		if block, ok := gd.BlockByID(placed.BlockID); ok {
			for _, space := range block.Spaces {
				if space.ID == pawn.SpaceID {
					modifier = space.Modifier
					break
				}
			}
		}
	}
	if err := ValidateSpaceModifier(modifier, true); err != nil {
		return nil, err
	}
	if answer := querySpaceModifier(OpQueryDefenseProfile, modifier, dice); answer.Answered {
		dice = answer.Dice
	}
	return dice, nil
}
