package engine

// Effect op attack-pawn (ADR-0027): the source block's controller may attack one adjacent-block pawn.
// Catalog: spec/engine/ops.json (attack-pawn). Mirror: impl/ts/src/engine/op-attack-pawn.ts.
func init() {
	registerOp(OpDef{
		ID: "attack-pawn", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Params:   []string{"amount", "optional", "scope", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "attack-pawn", Triggers: []string{"underControl"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return &EffectResolution{Kind: "pending-block-attack"}, BeginBlockAttack(ctx.State, ctx.Data, *ctx.Coord, e.Block)
		},
	})
}
