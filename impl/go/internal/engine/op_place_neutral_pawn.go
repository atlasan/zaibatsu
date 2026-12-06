package engine

// Effect op place-neutral-pawn (ADR-0027): the named pawn enters its printed pawn space without control.
// Catalog: spec/engine/ops.json (place-neutral-pawn). Mirror: impl/ts/src/engine/op-place-neutral-pawn.ts.
func init() {
	registerOp(OpDef{
		ID: "place-neutral-pawn", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"target", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "place-neutral-pawn", Triggers: []string{"inCybernet", "underControl"}}},
		// T-DATA-006: search clause moved verbatim from the SupportsSearchBlockEffect whitelist:
		// the target names exactly one printed pawn space on the block (Go absent==zero kept; T-DATA-016).
		Eligible: func(q OpEligibility) bool {
			if q.Effect.Target == "" || q.Effect.Amount != 0 {
				return false
			}
			count := 0
			for _, space := range q.Block.Spaces {
				if space.Type == "pawn" && space.PawnID == q.Effect.Target {
					count++
				}
			}
			return count == 1
		},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			return PlaceNeutralPawn(ctx.State, ctx.Data, *ctx.Coord, e.Block.Target)
		},
	})
}
