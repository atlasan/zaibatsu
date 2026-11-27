package engine

// Effect op place-block-bonus (ADR-0027): put one reserve bonus counter on the placed block.
// Catalog: spec/engine/ops.json (place-block-bonus). Mirror: impl/ts/src/engine/op-place-block-bonus.ts.
func init() {
	registerOp(OpDef{
		ID: "place-block-bonus", Status: OpImplemented,
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "place-block-bonus", Triggers: []string{"inCybernet"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return &EffectResolution{Kind: "block-bonus"}, PlaceBlockBonus(ctx.State, ctx.Data, *ctx.Coord, ctx.Events)
		},
	})
}
