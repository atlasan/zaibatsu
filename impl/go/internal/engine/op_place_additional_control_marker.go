package engine

// Effect op place-additional-control-marker (ADR-0027): the new controller places one more marker on the block.
// Catalog: spec/engine/ops.json (place-additional-control-marker). Mirror: impl/ts/src/engine/op-place-additional-control-marker.ts.
func init() {
	registerOp(OpDef{
		ID: "place-additional-control-marker", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "place-additional-control-marker", Triggers: []string{"underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return &EffectResolution{Kind: "extra-control-marker"}, PlaceAdditionalControlMarker(ctx.State, *ctx.Coord, e.Block, ctx.Events)
		},
	})
}
