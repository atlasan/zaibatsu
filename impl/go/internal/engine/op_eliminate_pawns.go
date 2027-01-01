package engine

// Effect op eliminate-pawns (ADR-0027): every pawn with an attached card is eliminated (Hot-Zone).
// Catalog: spec/engine/ops.json (eliminate-pawns). Mirror: impl/ts/src/engine/op-eliminate-pawns.ts.
func init() {
	registerOp(OpDef{
		ID: "eliminate-pawns", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"scope", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "eliminate-pawns", Triggers: []string{"inCybernet"}}},
		Eligible: boardEffectEligible,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			pawns, err := pawnsMatching(ctx.State, ctx.Data, e.Block.Scope, "")
			if err != nil {
				return nil, err
			}
			ids := []string{}
			for _, pawn := range pawns {
				ids = append(ids, pawn.PawnID)
			}
			return &EffectResolution{Kind: "eliminate-pawns"}, eliminateTogether(ctx, ids)
		},
	})
}
