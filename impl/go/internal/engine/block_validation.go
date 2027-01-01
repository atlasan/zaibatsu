package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// blockContentValidator is one whole-block constructor check (ADR-0027, T-DATA-007).
// Validators police every block whatever kinds it uses, so cross-kind field checks and the
// place/collect pair rule hold for any content. An op only names its owning validator.
type blockContentValidator struct {
	// Name is the Go validator name; it equals catalog op.validator.go for each op in Ops.
	Name string
	// Ops are the catalog ops whose validator this is (empty for space-level validators).
	Ops []string
	Run func(b *domain.Block, gd *domain.GameData, strict bool) error
}

// blockContentValidators is the shared constructor order: it equals spec/engine/ops.json
// blockValidatorOrder and the TS list in block-validation.ts (T-DATA-008), so content that breaks
// several validators reports the same first error in both mirrors.
var blockContentValidators = []blockContentValidator{
	{Name: "ValidateControlledPlacement", Ops: []string{"place-controlled-pawn"}, Run: func(b *domain.Block, gd *domain.GameData, _ bool) error {
		return ValidateControlledPlacement(b, gd)
	}},
	{Name: "ValidateBlockControlCard", Ops: []string{"gain-control-card"}, Run: func(b *domain.Block, gd *domain.GameData, _ bool) error {
		return ValidateBlockControlCard(b, gd)
	}},
	{Name: "ValidateExtraControlMarker", Ops: []string{"place-additional-control-marker"}, Run: func(b *domain.Block, _ *domain.GameData, _ bool) error {
		return ValidateExtraControlMarker(b)
	}},
	{Name: "ValidateMarkerHandDiscard", Ops: []string{"discard-hands-above-markers"}, Run: func(b *domain.Block, _ *domain.GameData, _ bool) error {
		return ValidateMarkerHandDiscard(b)
	}},
	{Name: "ValidateBlockDetach", Ops: []string{"discard-pawn-attachments"}, Run: func(b *domain.Block, _ *domain.GameData, _ bool) error {
		return ValidateBlockDetach(b)
	}},
	{Name: "ValidateHandSizeSpaces", Ops: nil, Run: func(b *domain.Block, _ *domain.GameData, _ bool) error {
		return ValidateHandSizeSpaces(b)
	}},
	{Name: "ValidateBlockAttack", Ops: []string{"attack-pawn"}, Run: func(b *domain.Block, _ *domain.GameData, _ bool) error {
		return ValidateBlockAttack(b)
	}},
	{Name: "ValidateControllerCore", Ops: []string{"controller-core"}, Run: func(b *domain.Block, _ *domain.GameData, _ bool) error {
		return ValidateControllerCore(b)
	}},
	{Name: "ValidateBlockBonus", Ops: []string{"collect-block-bonus", "place-block-bonus"}, Run: func(b *domain.Block, _ *domain.GameData, strict bool) error {
		return ValidateBlockBonus(b, strict)
	}},
	{Name: "ValidateGlobalBonusEffect", Ops: []string{"gain-bonus-all-players"}, Run: func(b *domain.Block, _ *domain.GameData, strict bool) error {
		return ValidateGlobalBonusEffect(b, strict)
	}},
	{Name: "ValidateBlockSacrifices", Ops: []string{"sacrifice-per-player"}, Run: func(b *domain.Block, _ *domain.GameData, strict bool) error {
		return ValidateBlockSacrifices(b, strict)
	}},
	{Name: "ValidateBoardEffects", Ops: []string{"attack-cybernet", "discard-all-attachments", "discard-hands-by-missions", "draw-cards", "eliminate-pawns", "lose-bonus", "release-pawns", "relocate-pawns", "seed-event-spaces", "take-completed-mission"}, Run: func(b *domain.Block, _ *domain.GameData, _ bool) error {
		return ValidateBoardEffects(b)
	}},
	{Name: "ValidateSpaceEffects", Ops: nil, Run: func(b *domain.Block, _ *domain.GameData, strict bool) error {
		return ValidateSpaceEffects(b, strict)
	}},
	{Name: "ValidateSpaceArrows", Ops: nil, Run: func(b *domain.Block, _ *domain.GameData, _ bool) error {
		return ValidateSpaceArrows(b)
	}},
	{Name: "ValidateBlockDefenseSpaces", Ops: nil, Run: func(b *domain.Block, _ *domain.GameData, strict bool) error {
		return ValidateBlockDefenseSpaces(b, strict)
	}},
}

// validateBlockContent runs every validator for the block in list order and returns the first error.
// strict is official construction (neither AllowProvisional nor a provisional mode).
func validateBlockContent(b *domain.Block, gd *domain.GameData, strict bool) error {
	for _, v := range blockContentValidators {
		if err := v.Run(b, gd, strict); err != nil {
			return err
		}
	}
	return nil
}
