package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// Effect op area-attack (ADR-0027): roll the source block's skulls once against every pawn on it.
// Catalog: spec/engine/ops.json (area-attack). Mirror: impl/ts/src/engine/op-area-attack.ts.
func init() {
	registerOp(OpDef{
		ID: "area-attack", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "area-attack", Triggers: []string{"inCybernet", "underControl"}}},
		// T-DATA-006: search clause moved verbatim from the SupportsSearchBlockEffect whitelist.
		Eligible: func(q OpEligibility) bool { return q.Effect.Target == "" && q.Effect.Amount >= 0 },
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			result, err := resolveDeleteAreaAtCoord(ctx.State, ctx.Data, *ctx.Coord, skullsFromBlockEffect(e.Block), nil, nil)
			return &EffectResolution{Kind: "area-attack", Result: &result}, err
		},
	})
}

func skullsFromBlockEffect(effect *domain.BlockEffect) int {
	if effect != nil && effect.Amount > 0 {
		return effect.Amount
	}
	return 1
}
