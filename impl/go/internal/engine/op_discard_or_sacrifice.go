package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op discard-or-sacrifice (ADR-0027): the controller discards one physical hand card or sacrifices the
// pawn (Toxin); an empty hand must sacrifice. Attach-phase kind discard-or-sacrifice; it opens the choice of
// the same kind (T-DATA-017).
// Catalog: spec/engine/ops.json (discard-or-sacrifice). Mirror: impl/ts/src/engine/op-discard-or-sacrifice.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-or-sacrifice", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "discard-or-sacrifice", Triggers: []string{"begin-turn", "end-action"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			openPhaseChoice(ctx, e, "discard-or-sacrifice")
			return nil, nil
		},
		Choices: map[string]OpChoice{"discard-or-sacrifice": {Resolve: resolveDiscardOrSacrifice}},
	})
}

func resolveDiscardOrSacrifice(ctx *OpContext, _ OpEffect, choice *domain.PendingChoice, a Action) (OpChoiceOutcome, error) {
	if a.Coord != nil || a.SpaceID != "" {
		return OpChoiceOutcome{}, fmt.Errorf("discard or sacrifice cannot also relocate a pawn")
	}
	switch a.OptionID {
	case "discard":
		return OpChoiceOutcome{}, discardChosen(ctx.State, choice.PlayerID, a.CardIDs, 1, ctx.Events)
	case "sacrifice":
		if len(a.CardIDs) > 0 {
			return OpChoiceOutcome{}, fmt.Errorf("sacrifice cannot also discard hand cards")
		}
		return OpChoiceOutcome{}, sacrificePhasePawn(ctx.State, ctx.Data, choice.PawnID, ctx.Events)
	}
	return OpChoiceOutcome{}, fmt.Errorf("choose discard or sacrifice")
}
