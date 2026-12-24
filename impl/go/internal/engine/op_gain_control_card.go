package engine

// Effect op gain-control-card (ADR-0027): the block's controller takes the block's control card.
// Catalog: spec/engine/ops.json (gain-control-card). Mirror: impl/ts/src/engine/op-gain-control-card.ts.
func init() {
	registerOp(OpDef{
		ID: "gain-control-card", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "gain-control-card", Triggers: []string{"underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			if err := GainBlockControlCard(ctx.State, *ctx.Coord, ctx.Events); err != nil {
				return nil, err
			}
			return &EffectResolution{Kind: "block-control-card"}, nil
		},
	})
}
