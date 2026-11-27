package engine

// Effect op place-pawn (ADR-0027): the named pawn enters the first open space under the actor's control.
// Catalog: spec/engine/ops.json (place-pawn). Mirror: impl/ts/src/engine/op-place-pawn.ts.
func init() {
	registerOp(OpDef{
		ID: "place-pawn", Status: OpImplemented,
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "place-pawn", Triggers: []string{"inCybernet", "underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			// Block: the placed block is uncontrolled (or absent) -> Actor "" -> nil, as before the registry.
			if ctx.Coord == nil || ctx.Actor == "" {
				return nil, nil
			}
			return placePawnEffect(ctx.State, ctx.Data, ctx.Actor, *ctx.Coord, e.Target())
		},
	})
}
