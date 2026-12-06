package engine

// Effect op discard-hands-above-markers (ADR-0027): players above the marker threshold discard their hands.
// Catalog: spec/engine/ops.json (discard-hands-above-markers). Mirror: impl/ts/src/engine/op-discard-hands-above-markers.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-hands-above-markers", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"markerThreshold", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "discard-hands-above-markers", Triggers: []string{"underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return &EffectResolution{Kind: "marker-hand-discard"}, DiscardHandsAboveMarkers(ctx.State, ctx.Data, *ctx.Coord, e.Block, ctx.Events)
		},
	})
}
