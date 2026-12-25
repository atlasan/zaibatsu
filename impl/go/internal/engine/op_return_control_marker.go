package engine

import "fmt"

// Effect op return-control-marker (ADR-0027, ADR-0039): every player with a placed control marker sacrifices one.
// Catalog: spec/engine/ops.json (return-control-marker). Mirror: impl/ts/src/engine/op-return-control-marker.ts.
func init() {
	registerOp(OpDef{
		ID: "return-control-marker", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsBatch,
		Params:   []string{"amount", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "return-control-marker", Triggers: []string{"inCybernet"}}},
		Eligible: func(q OpEligibility) bool { return q.Effect.Amount == 1 },
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			if ctx.Trigger == "underControl" {
				return nil, fmt.Errorf("unsupported control-marker sacrifice descriptor")
			}
			if err := BeginMarkerSacrifices(ctx.State, ctx.Data, *ctx.Coord, e.Block); err != nil {
				return nil, err
			}
			return &EffectResolution{Kind: "pending-sacrifice"}, nil
		},
	})
}
