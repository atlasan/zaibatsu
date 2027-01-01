package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op prevent-by-discarding-self (ADR-0027): the defending controller may discard this attachment to prevent
// its pawn's elimination (Dummy). Elimination-prevention kind discard-self; it opens and answers choice
// prevent-elimination (T-DATA-021).
// Catalog: spec/engine/ops.json (prevent-by-discarding-self). Mirror: impl/ts/src/engine/op-prevent-by-discarding-self.ts.
func init() {
	registerOp(OpDef{
		ID: "prevent-by-discarding-self", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Bindings: []OpBinding{{Surface: OpSurfaceEliminationPrevention, Kind: "discard-self", Triggers: []string{"on-elimination"}}},
		Resolve:  openPreventElimination,
		Choices:  map[string]OpChoice{"prevent-elimination": {Responses: preventEliminationResponses, Resolve: resolvePreventElimination}},
	})
}

// openPreventElimination holds the pawn's cleanup and opens the prevent-elimination choice for its controller,
// offering every attached prevention card. offerEliminationPrevention has already rejected the unresolved
// sacrifice and simultaneous-window combinations and checked the controlling player.
func openPreventElimination(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
	s, p := ctx.State, e.Prevention
	s.DecisionSerial++
	id := fmt.Sprintf("elimination:%d:%d", s.Turn, s.DecisionSerial)
	s.PendingEliminations = []domain.PendingElimination{{ID: id, PawnID: p.PawnID, PlayerID: ctx.Actor, Cause: p.Cause}}
	s.PendingChoice = &domain.PendingChoice{ID: id, PlayerID: ctx.Actor, Kind: "prevent-elimination", EffectID: id, PawnID: p.PawnID, CardID: ctx.SourceID, CardIDs: p.CardIDs}
	return nil, nil
}

// preventEliminationResponses offers the open prevent-elimination choice's responses (PreventionResponses never errors).
func preventEliminationResponses(s *domain.GameState, gd *domain.GameData) ([]Action, error) {
	return PreventionResponses(s, gd), nil
}

// resolvePreventElimination answers the open prevent-elimination choice: discard a chosen attached prevention
// card to prevent the elimination, or allow it and finish the pawn's cleanup.
func resolvePreventElimination(ctx *OpContext, _ OpEffect, choice *domain.PendingChoice, a Action) (OpChoiceOutcome, error) {
	s, gd, events := ctx.State, ctx.Data, ctx.Events
	if a.Coord != nil || a.SpaceID != "" || len(a.CardIDs) > 0 || a.TargetID != "" || len(a.TargetIDs) > 0 || len(a.Path) > 0 || a.PawnID != "" || a.ExtraSkulls != 0 || a.ExtraRollDice != 0 || a.Joint || a.Dir != 0 || a.Rotation != 0 || a.MovementIndex != 0 {
		return OpChoiceOutcome{}, fmt.Errorf("prevention cannot include another payment, target or movement")
	}
	pawn := s.Cybernet.PawnByID(choice.PawnID)
	if pawn == nil || pawn.OwnerID != choice.PlayerID {
		return OpChoiceOutcome{}, fmt.Errorf("the threatened pawn is unavailable")
	}
	switch a.OptionID {
	case "prevent":
		if a.CardID == "" || !containsString(PreventionCards(s, gd, pawn.PawnID), a.CardID) {
			return OpChoiceOutcome{}, fmt.Errorf("choose an attached prevention card")
		}
		for i, att := range pawn.Attachments {
			if att.CardID == a.CardID {
				DiscardPawnAttachment(s, gd, pawn, i, events)
				*events = append(*events, EngineEvent{Type: "elimination-prevented", PawnID: pawn.PawnID, PlayerID: choice.PlayerID, CardID: att.CardID})
				break
			}
		}
	case "allow":
		if a.CardID != "" {
			return OpChoiceOutcome{}, fmt.Errorf("allowing elimination does not also spend a prevention card")
		}
		if _, err := finalizePawnElimination(s, pawn.PawnID, gd, events); err != nil {
			return OpChoiceOutcome{}, err
		}
	default:
		return OpChoiceOutcome{}, fmt.Errorf("choose prevent or allow elimination")
	}
	return OpChoiceOutcome{}, nil
}
