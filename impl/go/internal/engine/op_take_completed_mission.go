package engine

// Effect op take-completed-mission (ADR-0027): the block's controller takes another player's completed Mission card and replaces its
// control markers with their own (NORAD). It opens choice take-mission (completed_missions.go).
// Catalog: spec/engine/ops.json (take-completed-mission). Mirror: impl/ts/src/engine/op-take-completed-mission.ts.
func init() {
	registerOp(OpDef{
		ID: "take-completed-mission", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Params:   []string{"text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "take-completed-mission", Triggers: []string{"underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return &EffectResolution{Kind: "take-completed-mission"}, beginTakeMission(ctx)
		},
	})
}
