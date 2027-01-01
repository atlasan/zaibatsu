package engine

// Effect op discard-hands-by-missions (ADR-0027): players with at least `markerThreshold` completed Mission cards discard their hands (Shooter).
// Catalog: spec/engine/ops.json (discard-hands-by-missions). Mirror: impl/ts/src/engine/op-discard-hands-by-missions.ts.
func init() {
	registerOp(OpDef{
		ID: "discard-hands-by-missions", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"markerThreshold", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "discard-hands-by-missions", Triggers: []string{"inCybernet"}}},
		Eligible: boardEffectEligible,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			discardHandsByMissions(ctx, e.Block.MarkerThreshold)
			return &EffectResolution{Kind: "discard-hands-by-missions"}, nil
		},
	})
}
