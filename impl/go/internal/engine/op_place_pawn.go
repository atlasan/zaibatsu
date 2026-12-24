package engine

// Effect op place-pawn (ADR-0027): the named pawn enters the first open space under the actor's control.
// Catalog: spec/engine/ops.json (place-pawn). Mirror: impl/ts/src/engine/op-place-pawn.ts.
func init() {
	registerOp(OpDef{
		ID: "place-pawn", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsNever,
		Params:      []string{"target", "text"},
		ActorScoped: true,
		Bindings: []OpBinding{
			{Surface: OpSurfaceBlock, Kind: "place-pawn", Triggers: []string{"inCybernet", "underControl"}},
			{Surface: OpSurfaceCard, Kind: "place-pawn", Triggers: []string{"on-play", "begin-turn", "end-turn", "on-control", "on-icebreak", "continuous", "on-attach"}},
		},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			// Block: the placed block is uncontrolled (or absent) -> Actor "" -> nil, as before the registry.
			// Card: no caller coord -> nil; an unknown player ("") already returned nil inside placePawnEffect.
			if ctx.Coord == nil || ctx.Actor == "" {
				return nil, nil
			}
			// A block attachment's on-attach placement uses the space the card adds (ADR-0035).
			if ctx.Trigger == "on-attach" {
				if pb := ctx.State.Cybernet.At(*ctx.Coord); pb != nil {
					for _, att := range pb.Attachments {
						if att.CardID == ctx.SourceID && att.Side != nil {
							return placePawnEffectOn(ctx.State, ctx.Data, ctx.Actor, *ctx.Coord, BlockAttachmentSpaceID(att.CardID), e.Target())
						}
					}
				}
			}
			return placePawnEffect(ctx.State, ctx.Data, ctx.Actor, *ctx.Coord, e.Target())
		},
	})
}
