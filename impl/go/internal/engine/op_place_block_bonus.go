package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// Effect op place-block-bonus (ADR-0027): put one reserve bonus counter on the placed block.
// Catalog: spec/engine/ops.json (place-block-bonus). Mirror: impl/ts/src/engine/op-place-block-bonus.ts.
func init() {
	registerOp(OpDef{
		ID: "place-block-bonus", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "place-block-bonus", Triggers: []string{"inCybernet"}}},
		// T-DATA-006: search clause moved verbatim from the SupportsSearchBlockEffect whitelist.
		Eligible: func(q OpEligibility) bool { return q.Effect.Amount == 1 && q.Effect.Target == "" },
		// T-DATA-006: the placement awards one reserve counter (moved from BonusPlacementError).
		Demand: func(*domain.GameState, *domain.BlockEffect) int { return 1 },
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return &EffectResolution{Kind: "block-bonus"}, PlaceBlockBonus(ctx.State, ctx.Data, *ctx.Coord, ctx.Events)
		},
	})
}
