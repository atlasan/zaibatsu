package engine

// Effect op controller-core (ADR-0027): the controller may use the block's special space as a Core.
// Catalog: spec/engine/ops.json (controller-core). Mirror: impl/ts/src/engine/op-controller-core.ts.
func init() {
	registerOp(OpDef{
		ID: "controller-core", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"target", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "controller-core", Triggers: []string{"underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return &EffectResolution{Kind: "controller-core"}, nil
		},
	})
}
