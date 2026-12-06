package engine

// Effect op collect-block-bonus (ADR-0027): the controller collects the block's physical bonus counter once.
// Catalog: spec/engine/ops.json (collect-block-bonus). Mirror: impl/ts/src/engine/op-collect-block-bonus.ts.
func init() {
	registerOp(OpDef{
		ID: "collect-block-bonus", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "collect-block-bonus", Triggers: []string{"underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return &EffectResolution{Kind: "block-bonus"}, CollectBlockBonus(ctx.State, ctx.Data, *ctx.Coord, ctx.Events)
		},
	})
}
