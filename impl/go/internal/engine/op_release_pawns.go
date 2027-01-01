package engine

// Effect op release-pawns (ADR-0027): pawns with an ICE value leave player control (Synthetic Sunrise).
// Catalog: spec/engine/ops.json (release-pawns). Mirror: impl/ts/src/engine/op-release-pawns.ts.
func init() {
	registerOp(OpDef{
		ID: "release-pawns", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"scope", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "release-pawns", Triggers: []string{"inCybernet"}}},
		Eligible: boardEffectEligible,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			pawns, err := pawnsMatching(ctx.State, ctx.Data, e.Block.Scope, "")
			for _, pawn := range pawns {
				releasePawn(ctx.State, pawn, ctx.Events)
			}
			return &EffectResolution{Kind: "release-pawns"}, err
		},
	})
}
