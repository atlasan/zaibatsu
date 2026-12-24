package engine

import (
	"fmt"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op discard-cards (ADR-0027): the controller chooses and discards exactly `amount` physical hand cards
// (Insider Trading). A smaller hand discards every card it holds (ADR-0030). Attach-phase kind discard-cards; it opens the choice of the same kind (T-DATA-017).
// Catalog: spec/engine/ops.json (discard-cards). Mirror: impl/ts/src/engine/op-discard-cards.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-cards", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Params:   []string{"amount"},
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "discard-cards", Triggers: []string{"begin-turn", "end-action"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			openPhaseChoice(ctx, e, "discard-cards")
			ctx.State.PendingChoice.Amount = min(e.Phase.Amount, len(ctx.State.PlayerByID(ctx.Actor).Hand))
			return nil, nil
		},
		Choices: map[string]OpChoice{"discard-cards": {Resolve: func(ctx *OpContext, _ OpEffect, choice *domain.PendingChoice, a Action) (OpChoiceOutcome, error) {
			if a.OptionID != "discard" || a.Coord != nil || a.SpaceID != "" {
				return OpChoiceOutcome{}, fmt.Errorf("choose the required hand cards to discard")
			}
			return OpChoiceOutcome{}, discardChosen(ctx.State, choice.PlayerID, a.CardIDs, choice.Amount, ctx.Events)
		}}},
	})
}
