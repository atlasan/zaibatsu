package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// blockPawnSpent reports whether the block places its printed pawn, but that one physical pawn is not in the reserve or
// its space is taken.
func blockPawnSpent(s *domain.GameState, gd *domain.GameData, coord domain.Coord) bool {
	placed := s.Cybernet.At(coord)
	if placed == nil {
		return false
	}
	block, ok := gd.BlockByID(placed.BlockID)
	if !ok || block.Effects.InCybernet == nil || block.Effects.InCybernet.Kind != "place-neutral-pawn" {
		return false
	}
	pawnID := block.Effects.InCybernet.Target
	if !containsString(s.Reserve, pawnID) {
		return true
	}
	for _, space := range block.Spaces {
		if space.Type == "pawn" && space.PawnID == pawnID {
			return CanEndOn(gd, s.Cybernet, coord, space.ID, pawnID) != nil
		}
	}
	return false
}

// Effect op activate-block-effect (ADR-0027): discard the attachment carrying this phase effect, then activate
// the in-Cybernet effect of the block its pawn occupies (Deja Vu, beginning of the turn, SR-CARD-031). A block
// effect that needs a decision pauses the phase until it is answered. On Arms Industry whose counter was
// already placed it does nothing more (ADR-0045); the same holds for a block whose pawn cannot enter. Attach-phase kind activate-block-effect.
// Catalog: spec/engine/ops.json (activate-block-effect). Mirror: impl/ts/src/engine/op-activate-block-effect.ts.
func init() {
	registerOp(OpDef{
		ID:       "activate-block-effect",
		Status:   OpImplemented,
		Class:    OpPrimitive,
		Suspends: OpSuspendsNever,
		Params:   []string{},
		Bindings: []OpBinding{
			{Surface: OpSurfaceAttachPhase, Kind: "activate-block-effect", Triggers: []string{"begin-turn"}},
		},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			pawn := ctx.State.Cybernet.PawnByID(e.Phase.PawnID)
			discardPhaseSource(ctx.State, ctx.Data, *e.Phase, ctx.Events)
			// Arms Industry's single counter is placed once per match; a re-activation adds nothing (ADR-0045).
			if pawn == nil || BlockBonusPlaced(ctx.State, ctx.Data, pawn.Coord) || blockPawnSpent(ctx.State, ctx.Data, pawn.Coord) {
				return nil, nil
			}
			return ApplyBlockEffectForTrigger(ctx.State, ctx.Data, pawn.Coord, BlockEffectInCybernet, ctx.Events)
		},
	})
}
