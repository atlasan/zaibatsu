package engine

// Effect op relocate-pawns (ADR-0027): every pawn of class `target` moves to this block (SRONA Corp).
// Catalog: spec/engine/ops.json (relocate-pawns). Mirror: impl/ts/src/engine/op-relocate-pawns.ts.
func init() {
	registerOp(OpDef{
		ID: "relocate-pawns", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"target", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "relocate-pawns", Triggers: []string{"inCybernet"}}},
		Eligible: boardEffectEligible,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return &EffectResolution{Kind: "relocate-pawns"}, relocateToBlock(ctx, e.Block.Target)
		},
	})
}
