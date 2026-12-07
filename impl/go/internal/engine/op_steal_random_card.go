package engine

import (
	"fmt"
	"slices"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op steal-random-card (ADR-0027): at turn beginning the source pawn's controller may steal one random
// hand card from another pawn's controller in the Cybernet, or decline (Gynoid). Pawn-phase kind
// steal-random-card; it opens and answers choice steal-card (T-DATA-018).
// Catalog: spec/engine/ops.json (steal-random-card). Mirror: impl/ts/src/engine/op-steal-random-card.ts.
func init() {
	registerOp(OpDef{
		ID: "steal-random-card", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Params:   []string{"amount", "optional", "scope", "target"},
		Bindings: []OpBinding{{Surface: OpSurfacePawnPhase, Kind: "steal-random-card", Triggers: []string{"begin-turn"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			openPhaseChoice(ctx, e, "steal-card")
			return nil, nil
		},
		Choices: map[string]OpChoice{"steal-card": {Responses: stealCardResponses, Resolve: resolveStealCard}},
	})
}

// stealCardResponses offers the open steal-card choice's responses (PawnTheftResponses never errors).
func stealCardResponses(s *domain.GameState, gd *domain.GameData) ([]Action, error) {
	return PawnTheftResponses(s, gd), nil
}

// resolveStealCard answers the open steal-card choice: decline, or take one seeded-random card from the
// chosen pawn's controller. Previews and a decline read no randomness.
func resolveStealCard(ctx *OpContext, _ OpEffect, c *domain.PendingChoice, a Action) (OpChoiceOutcome, error) {
	s, gd, events := ctx.State, ctx.Data, ctx.Events
	if a.CardID != "" || len(a.CardIDs) > 0 || len(a.TargetIDs) > 0 || a.Coord != nil || a.SpaceID != "" || len(a.Path) > 0 || a.PawnID != "" && a.PawnID != c.PawnID || a.MovementIndex != 0 || a.Dir != 0 || a.Rotation != 0 || a.ExtraSkulls != 0 || a.ExtraRollDice != 0 || a.Joint {
		return OpChoiceOutcome{}, fmt.Errorf("a pawn theft cannot spend cards, move or change its source")
	}
	if !slices.ContainsFunc(PawnTheftResponses(s, gd), func(r Action) bool { return r.OptionID == a.OptionID && r.TargetID == a.TargetID }) {
		return OpChoiceOutcome{}, fmt.Errorf("select a current pawn theft target or decline")
	}
	if a.OptionID == "steal" {
		target := s.Cybernet.PawnByID(a.TargetID)
		from := s.PlayerByID(target.OwnerID)
		to := s.PlayerByID(c.PlayerID)
		at := s.RNG.Intn(len(from.Hand))
		cardID := from.Hand[at]
		from.Hand = slices.Delete(from.Hand, at, at+1)
		to.Hand = append(to.Hand, cardID)
		*events = append(*events, EngineEvent{Type: "card-stolen", PlayerID: to.ID, PawnID: c.PawnID, Element: "pawn", ElementID: target.PawnID, FromOwnerID: from.ID, ToOwnerID: to.ID, CardID: cardID, CardRevealed: ControllerHandRevealed(s, gd, from.ID) || ControllerHandRevealed(s, gd, to.ID)})
	}
	return OpChoiceOutcome{}, nil
}
