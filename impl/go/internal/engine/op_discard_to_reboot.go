package engine

import (
	"fmt"
	"slices"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op discard-to-reboot (ADR-0027): at the beginning of their turn the holder of the source control card may
// discard one hand card to Reboot an eliminated pawn they control, or declines (Maas Biolabs, SH-BOARD-004).
// Catalog: spec/engine/ops.json (discard-to-reboot). Mirror: impl/ts/src/engine/op-discard-to-reboot.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-to-reboot", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Params:   []string{"optional"},
		Bindings: []OpBinding{{Surface: OpSurfaceControlCardPhase, Kind: "discard-to-reboot", Triggers: []string{"begin-turn"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			openPhaseChoice(ctx, e, "discard-to-reboot")
			return nil, nil
		},
		Choices: map[string]OpChoice{"discard-to-reboot": {Resolve: resolveDiscardToReboot, Responses: discardToRebootResponses}},
	})
}

// discardToRebootResponses lists decline, then one response per distinct hand card, eliminated pawn and destination.
func discardToRebootResponses(s *domain.GameState, gd *domain.GameData) ([]Action, error) {
	choice := s.PendingChoice
	if choice == nil || choice.Kind != "discard-to-reboot" {
		return []Action{}, nil
	}
	player := s.PlayerByID(choice.PlayerID)
	if player == nil {
		return []Action{}, nil
	}
	base := Action{Type: ActResolveChoice, ChoiceID: choice.ID, PlayerID: player.ID}
	skip := base
	skip.OptionID = "skip"
	out := []Action{skip}
	hand := append([]string{}, player.Hand...)
	slices.Sort(hand)
	hand = slices.Compact(hand)
	for _, pawnID := range s.Eliminated {
		pawn, ok := gd.PawnByID(pawnID)
		if card := pawnControlCard(s, pawnID); !ok || findAbility(pawn, "reboot") == nil || card == nil || card.OwnerID != player.ID {
			continue
		}
		for _, at := range RebootDestinations(s, gd, player.ID, pawnID) {
			for _, cardID := range hand {
				a, coord := base, at.Coord
				a.OptionID, a.CardID, a.PawnID, a.Coord, a.SpaceID = "discard", cardID, pawnID, &coord, at.SpaceID
				out = append(out, a)
			}
		}
	}
	return out, nil
}

func resolveDiscardToReboot(ctx *OpContext, _ OpEffect, choice *domain.PendingChoice, a Action) (OpChoiceOutcome, error) {
	responses, err := discardToRebootResponses(ctx.State, ctx.Data)
	if err != nil {
		return OpChoiceOutcome{}, err
	}
	match := false
	for _, r := range responses {
		match = match || r.OptionID == a.OptionID && r.CardID == a.CardID && r.PawnID == a.PawnID && r.SpaceID == a.SpaceID && (r.Coord == nil) == (a.Coord == nil) && (r.Coord == nil || *r.Coord == *a.Coord)
	}
	if !match {
		return OpChoiceOutcome{}, fmt.Errorf("discard one hand card to Reboot an eliminated pawn, or decline")
	}
	if a.OptionID == "skip" {
		return OpChoiceOutcome{}, nil
	}
	if err := discardChosen(ctx.State, choice.PlayerID, []string{a.CardID}, 1, ctx.Events); err != nil {
		return OpChoiceOutcome{}, err
	}
	_, err = Reboot(ctx.State, ctx.Data, a.PawnID, choice.PlayerID, SpaceRef{Coord: *a.Coord, SpaceID: a.SpaceID})
	return OpChoiceOutcome{}, err
}
