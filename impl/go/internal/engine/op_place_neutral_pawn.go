package engine

// Effect op place-neutral-pawn (ADR-0027): the named pawn enters its printed pawn space without control.
// Catalog: spec/engine/ops.json (place-neutral-pawn). Mirror: impl/ts/src/engine/op-place-neutral-pawn.ts.
func init() {
	registerOp(OpDef{
		ID: "place-neutral-pawn", Status: OpImplemented,
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "place-neutral-pawn", Triggers: []string{"inCybernet", "underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return PlaceNeutralPawn(ctx.State, ctx.Data, *ctx.Coord, e.Block.Target)
		},
	})
}
