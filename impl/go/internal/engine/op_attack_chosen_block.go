package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op attack-chosen-block (ADR-0027): the controller chooses one placed block; the attachment carrying this
// phase effect is discarded, then one seeded roll of `amount` skulls applies to every pawn on that block (Rods from
// God, beginning of the turn, SR-CARD-024; area attacks, rulebook p.23). Attach-phase kind attack-chosen-block; it
// opens the attack-block choice, answered with one placed block.
// Catalog: spec/engine/ops.json (attack-chosen-block). Mirror: impl/ts/src/engine/op-attack-chosen-block.ts.
func init() {
	registerOp(OpDef{
		ID: "attack-chosen-block", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Params:   []string{"amount"},
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "attack-chosen-block", Triggers: []string{"begin-turn"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			openPhaseChoice(ctx, e, "attack-block")
			return nil, nil
		},
		Choices: map[string]OpChoice{"attack-block": {Responses: attackBlockResponses, Resolve: resolveAttackBlock}},
	})
}

// attackBlockResponses offers one attack per placed block, in board order.
func attackBlockResponses(s *domain.GameState, _ *domain.GameData) ([]Action, error) {
	choice := s.PendingChoice
	out := []Action{}
	for _, placed := range s.Cybernet.Blocks {
		coord := placed.Coord
		out = append(out, Action{Type: ActResolveChoice, PlayerID: choice.PlayerID, ChoiceID: choice.ID, OptionID: "attack", Coord: &coord})
	}
	return out, nil
}

func resolveAttackBlock(ctx *OpContext, e OpEffect, _ *domain.PendingChoice, a Action) (OpChoiceOutcome, error) {
	if a.OptionID != "attack" || a.Coord == nil || a.SpaceID != "" || len(a.CardIDs) > 0 {
		return OpChoiceOutcome{}, fmt.Errorf("choose one placed block to attack")
	}
	if ctx.State.Cybernet.At(*a.Coord) == nil {
		return OpChoiceOutcome{}, fmt.Errorf("no block is placed at %d,%d", a.Coord.Q, a.Coord.R)
	}
	discardPhaseSource(ctx.State, ctx.Data, *e.Phase, ctx.Events)
	var classes []string
	if card := cardByID(ctx.Data, e.Phase.CardID); card != nil {
		classes = card.Class
	}
	return OpChoiceOutcome{}, withAttackCredit(ctx.State, ctx.Data, ctx.Actor, nil, func() error {
		return phaseAreaAttack(ctx, e.Phase.CardID, e.Phase.Amount, a.Coord, false, classes)
	})
}
