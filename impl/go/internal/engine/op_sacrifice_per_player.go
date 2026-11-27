package engine

// Effect op sacrifice-per-player (ADR-0027): each qualifying player must sacrifice one controlled pawn.
// Catalog: spec/engine/ops.json (sacrifice-per-player). Mirror: impl/ts/src/engine/op-sacrifice-per-player.ts.
func init() {
	registerOp(OpDef{
		ID: "sacrifice-per-player", Status: OpImplemented,
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "sacrifice-per-player", Triggers: []string{"inCybernet"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			if err := BeginBlockSacrifices(ctx.State, ctx.Data, *ctx.Coord, e.Block); err != nil {
				return nil, err
			}
			return &EffectResolution{Kind: "pending-sacrifice"}, nil
		},
	})
}
