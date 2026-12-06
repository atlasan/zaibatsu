package engine

// Effect op sacrifice-and-draw (ADR-0027): sacrifice the pawn, then its controller draws `amount` action
// cards, recycling the discard when the deck runs out (Electric Sheep). Attach-phase kind
// sacrifice-and-draw (T-DATA-017).
// Catalog: spec/engine/ops.json (sacrifice-and-draw). Mirror: impl/ts/src/engine/op-sacrifice-and-draw.ts.
func init() {
	registerOp(OpDef{
		ID: "sacrifice-and-draw", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:   []string{"amount"},
		Bindings: []OpBinding{{Surface: OpSurfaceAttachPhase, Kind: "sacrifice-and-draw", Triggers: []string{"begin-turn", "end-action"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			s, owner := ctx.State, ctx.State.PlayerByID(ctx.Actor)
			if err := sacrificePhasePawn(s, ctx.Data, e.Phase.PawnID, ctx.Events); err != nil {
				return nil, err
			}
			for i := 0; i < e.Phase.Amount; i++ {
				cardID, ok := draw(s)
				if !ok {
					break
				}
				owner.Hand = append(owner.Hand, cardID)
				*ctx.Events = append(*ctx.Events, EngineEvent{Type: EventDraw, PlayerID: owner.ID, CardID: cardID})
			}
			return nil, nil
		},
	})
}
