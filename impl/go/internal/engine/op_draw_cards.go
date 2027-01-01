package engine

// Effect op draw-cards (ADR-0027): every player draws `amount` cards, or the controller draws `amount` for each pawn they control in the
// Cybernet (Akasen, Senso-Red).
// Catalog: spec/engine/ops.json (draw-cards). Mirror: impl/ts/src/engine/op-draw-cards.ts.
func init() {
	registerOp(OpDef{
		ID: "draw-cards", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount", "scope", "text"},
		Bindings: []OpBinding{{Surface: OpSurfaceBlock, Kind: "draw-cards", Triggers: []string{"inCybernet", "underControl"}}},
		Eligible: boardEffectEligible,
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			if e.Block.Scope == "all-players" {
				for _, p := range fromActivePlayer(ctx.State) {
					drawForPlayer(ctx, p.ID, e.Block.Amount)
				}
			} else {
				pawns, err := pawnsMatching(ctx.State, ctx.Data, "controlled-pawns", "")
				if err != nil {
					return nil, err
				}
				owned := 0
				for _, pawn := range pawns {
					if pawn.OwnerID == ctx.Actor {
						owned++
					}
				}
				drawForPlayer(ctx, ctx.Actor, e.Block.Amount*owned)
			}
			return &EffectResolution{Kind: "draw-cards"}, nil
		},
	})
}
