package engine

import (
	"fmt"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// ValidateSpaceEffects rejects unsupported or malformed space stop effects. The kind must have an op bound
// on the space-effect surface (T-DATA-019); the other fields must match the space-discard-attachment
// catalog params.
func ValidateSpaceEffects(block *domain.Block, strict ...bool) error {
	for _, space := range block.Spaces {
		e := space.Effect
		if e != nil && (space.Type != "effect" || boundOp(OpSurfaceSpaceEffect, e.Kind) == nil || !containsString([]string{"add-on", "gadget", "weapon", "armor", "mission"}, e.CardType) || e.Scope != "cybernet" || !e.Optional) {
			return fmt.Errorf("unsupported or malformed optional space effect")
		}
		// ADR-0043 settles Antro's target scope and stop timing, so official content accepts typed effect
		// spaces; an untyped one still needs source review.
		if len(strict) > 0 && strict[0] && e == nil && space.Type == "effect" {
			return fmt.Errorf("an official effect space needs a typed stop effect")
		}
	}
	return nil
}

// SpaceStopError checks a proposed destination without changing the pawn or RNG.
func SpaceStopError(s *domain.GameState, gd *domain.GameData, pawnID string, destinations ...SpaceRef) error {
	if s.RulesVersion == "" || gd.RegressionFixture != "" {
		return nil
	}
	pawn := s.Cybernet.PawnByID(pawnID)
	if pawn == nil {
		return fmt.Errorf("the stopping pawn is unavailable")
	}
	coord, spaceID := pawn.Coord, pawn.SpaceID
	if len(destinations) > 0 {
		coord, spaceID = destinations[0].Coord, destinations[0].SpaceID
	}
	placed := s.Cybernet.At(coord)
	if placed == nil {
		return nil
	}
	block, ok := gd.BlockByID(placed.BlockID)
	if !ok {
		return nil
	}
	space := block.Space(spaceID)
	if space == nil || (space.Effect == nil && space.Type != "effect") {
		return nil
	}
	if err := ValidateSpaceEffects(block); err != nil {
		return err
	}
	if space.Effect == nil {
		return fmt.Errorf("untyped effect space requires source review")
	}
	// A threat on the block does not block the stop (ADR-0043): the optional space choice resolves first and
	// the threat combat the same stop awakened continues after it.
	if s.PendingAttack != nil {
		return fmt.Errorf("resolve the pending attack before stopping on an effect space")
	}
	return nil
}

func spaceEffectContext(s *domain.GameState, gd *domain.GameData) (*domain.Space, error) {
	choice := s.PendingChoice
	if choice == nil || choice.Kind != "space-discard" {
		return nil, fmt.Errorf("the pending stopping pawn or effect space is unavailable")
	}
	pawn := s.Cybernet.PawnByID(choice.PawnID)
	if pawn == nil || pawn.OwnerID != choice.PlayerID || choice.Reference == nil || pawn.Coord != *choice.Reference || pawn.SpaceID != choice.SpaceID {
		return nil, fmt.Errorf("the pending stopping pawn or effect space is unavailable")
	}
	placed := s.Cybernet.At(pawn.Coord)
	if placed == nil {
		return nil, fmt.Errorf("the pending effect block is unavailable")
	}
	block, ok := gd.BlockByID(placed.BlockID)
	if !ok || block.ID != choice.BlockID {
		return nil, fmt.Errorf("the pending effect block is unavailable")
	}
	if err := ValidateSpaceEffects(block); err != nil {
		return nil, err
	}
	space := block.Space(pawn.SpaceID)
	if space == nil || space.Effect == nil {
		return nil, fmt.Errorf("the pending space effect is unavailable")
	}
	return space, nil
}

func SpaceEffectResponses(s *domain.GameState, gd *domain.GameData) ([]Action, error) {
	choice := s.PendingChoice
	if choice == nil || choice.Kind != "space-discard" {
		return []Action{}, nil
	}
	space, err := spaceEffectContext(s, gd)
	if err != nil {
		return nil, err
	}
	base := Action{Type: ActResolveChoice, PlayerID: choice.PlayerID, ChoiceID: choice.ID, OptionID: "skip"}
	responses := []Action{base}
	seen := map[string]bool{}
	for _, pawn := range s.Cybernet.Pawns {
		for _, a := range pawn.Attachments {
			card := attachedCard(gd, a)
			family := ""
			if card != nil {
				family = card.Type
				if family == "" && card.Attach != nil {
					family = card.Attach.Slot
				}
			}
			if family != space.Effect.CardType {
				continue
			}
			if a.InstanceID == "" || seen[a.InstanceID] {
				return nil, fmt.Errorf("space effects require unique physical attachment ids")
			}
			seen[a.InstanceID] = true
			response := base
			response.OptionID = "discard"
			response.TargetID = pawn.PawnID
			response.AttachmentID = a.InstanceID
			responses = append(responses, response)
		}
	}
	return responses, nil
}

// OfferSpaceEffect runs once after actual movement, not intermediate or zero steps.
func OfferSpaceEffect(s *domain.GameState, gd *domain.GameData, pawnID string) error {
	if s.RulesVersion == "" || gd.RegressionFixture != "" {
		return nil
	}
	if err := SpaceStopError(s, gd, pawnID); err != nil {
		return err
	}
	pawn := s.Cybernet.PawnByID(pawnID)
	placed := s.Cybernet.At(pawn.Coord)
	if placed == nil {
		return nil
	}
	block, ok := gd.BlockByID(placed.BlockID)
	if !ok {
		return nil
	}
	space := block.Space(pawn.SpaceID)
	if space == nil || space.Effect == nil {
		return nil
	}
	if s.PendingChoice != nil || s.PendingBlockDiscards != nil || s.PlayerByID(pawn.OwnerID) == nil {
		return fmt.Errorf("resolve pending work before offering a controlled space effect")
	}
	// Surface hook (T-DATA-019): the stop effect resolves through the op bound to its kind, which opens its
	// choice (space-discard-attachment). ValidateSpaceEffects (via SpaceStopError) already required the binding.
	op := boundOp(OpSurfaceSpaceEffect, space.Effect.Kind)
	if op == nil {
		return fmt.Errorf("unsupported or malformed optional space effect")
	}
	// OfferSpaceEffect has no event sink: a space-effect op emits nothing when it opens its choice.
	_, err := op.Resolve(spaceOpContext(s, gd, block.ID, pawn.OwnerID, &pawn.Coord, &[]EngineEvent{}), OpEffect{Space: &OpSpaceStop{Effect: space.Effect, PawnID: pawnID, SpaceID: pawn.SpaceID}})
	return err
}

// spaceOpContext is the OpContext of a space stop effect (T-DATA-019): the block holding the space is the
// source, the stopping pawn's controller the actor and the block coordinate (copied) the coordinate.
func spaceOpContext(s *domain.GameState, gd *domain.GameData, blockID, actor string, coord *domain.Coord, events *[]EngineEvent) *OpContext {
	var at *domain.Coord
	if coord != nil {
		c := *coord
		at = &c
	}
	return &OpContext{State: s, Data: gd, Surface: OpSurfaceSpaceEffect, Trigger: "on-stop", SourceID: blockID, Actor: actor, Coord: at, Events: events}
}

// ResolveSpaceEffect is the space-effect choice shell (T-DATA-019): it checks the open choice is current and
// answered by an op bound on space-effect, runs that op's OpChoice (space-discard-attachment answers
// space-discard) and closes the choice. resolveOpChoice then resumes the phase.
func ResolveSpaceEffect(s *domain.GameState, gd *domain.GameData, a Action, events *[]EngineEvent) error {
	choice := s.PendingChoice
	if choice == nil || a.ChoiceID != choice.ID {
		return fmt.Errorf("choose only the current optional space response")
	}
	op, answer := choiceOp(choice.Kind)
	if answer.Resolve == nil || opBindingKind(op, OpSurfaceSpaceEffect) == "" {
		return fmt.Errorf("choose only the current optional space response")
	}
	stop := &OpSpaceStop{PawnID: choice.PawnID, SpaceID: choice.SpaceID}
	if block, ok := gd.BlockByID(choice.BlockID); ok {
		if space := block.Space(choice.SpaceID); space != nil {
			stop.Effect = space.Effect
		}
	}
	if _, err := answer.Resolve(spaceOpContext(s, gd, choice.BlockID, choice.PlayerID, choice.Reference, events), OpEffect{Space: stop}, choice, a); err != nil {
		return err
	}
	s.PendingChoice = nil
	return nil
}
