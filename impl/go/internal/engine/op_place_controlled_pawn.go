package engine

// Effect op place-controlled-pawn (ADR-0027): the named pawn enters its printed space under the block controller.
// Catalog: spec/engine/ops.json (place-controlled-pawn). Mirror: impl/ts/src/engine/op-place-controlled-pawn.ts.
func init() {
	registerOp(OpDef{
		ID: "place-controlled-pawn", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params: []string{"target", "text"}, ValidatesNodes: true,
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "place-controlled-pawn", Triggers: []string{"underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			pawn, err := placeControlledPawn(ctx.State, ctx.Data, *ctx.Coord, e.Block.Target, ctx.Events)
			return &EffectResolution{Kind: "place-pawn", Pawn: pawn}, err
		},
	})
}
