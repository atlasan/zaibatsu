package engine

import (
	"fmt"
	"slices"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op search-action-deck (ADR-0027): at the beginning of their turn the holder of the source control card
// may take any one card from the action deck into their hand, then shuffles the deck, or declines (Google ex
// Machina, SR-BOARD-029). Control-card-phase kind search-action-deck; it opens and answers choice search-deck.
// Catalog: spec/engine/ops.json (search-action-deck). Mirror: impl/ts/src/engine/op-search-action-deck.ts.
func init() {
	registerOp(OpDef{
		ID: "search-action-deck", Status: OpImplemented,
		Class: OpPrimitive, Suspends: OpSuspendsPendingChoice,
		Params:   []string{"optional"},
		Bindings: []OpBinding{{Surface: OpSurfaceControlCardPhase, Kind: "search-action-deck", Triggers: []string{"begin-turn"}}},
		Resolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
			openPhaseChoice(ctx, e, "search-deck")
			return nil, nil
		},
		Choices: map[string]OpChoice{"search-deck": {Responses: searchDeckResponses, Resolve: resolveSearchDeck}},
	})
}

// searchDeckResponses offers decline and one response per distinct action-deck card id, in id order.
func searchDeckResponses(s *domain.GameState, gd *domain.GameData) ([]Action, error) {
	out := []Action{}
	c := s.PendingChoice
	if c == nil || c.Kind != "search-deck" || s.Phase != domain.PhaseBeginning || s.PendingPhase != "beginning" || c.PlayerID != s.CurrentPlayerPtr().ID || len(s.PendingEffects) == 0 {
		return out, nil
	}
	e := s.PendingEffects[0]
	if e.Source != "control-card" || c.EffectID != e.ID || !ControlCardPhaseSourceAvailable(s, gd, e) {
		return out, nil
	}
	base := Action{Type: ActResolveChoice, ChoiceID: c.ID, PlayerID: c.PlayerID, OptionID: "skip"}
	out = append(out, base)
	ids := slices.Clone(s.Deck)
	slices.Sort(ids)
	for _, id := range slices.Compact(ids) {
		a := base
		a.OptionID = "search"
		a.CardID = id
		out = append(out, a)
	}
	return out, nil
}

// resolveSearchDeck answers the open search-deck choice: decline without reading randomness, or move the chosen
// card from the action deck to the holder's hand and shuffle the deck with the seeded RNG.
func resolveSearchDeck(ctx *OpContext, _ OpEffect, c *domain.PendingChoice, a Action) (OpChoiceOutcome, error) {
	s, gd, events := ctx.State, ctx.Data, ctx.Events
	if len(a.CardIDs) > 0 || len(a.TargetIDs) > 0 || a.TargetID != "" || a.Coord != nil || a.SpaceID != "" || len(a.Path) > 0 || a.PawnID != "" || a.MovementIndex != 0 || a.Dir != 0 || a.Rotation != 0 || a.ExtraSkulls != 0 || a.ExtraRollDice != 0 || a.Joint {
		return OpChoiceOutcome{}, fmt.Errorf("a deck search takes one action-deck card and nothing else")
	}
	responses, _ := searchDeckResponses(s, gd)
	if !slices.ContainsFunc(responses, func(r Action) bool { return r.OptionID == a.OptionID && r.CardID == a.CardID }) {
		return OpChoiceOutcome{}, fmt.Errorf("select a card in the action deck or decline")
	}
	if a.OptionID == "search" {
		at := slices.Index(s.Deck, a.CardID)
		s.Deck = slices.Delete(s.Deck, at, at+1)
		player := s.PlayerByID(c.PlayerID)
		player.Hand = append(player.Hand, a.CardID)
		s.RNG.Shuffle(s.Deck)
		*events = append(*events, EngineEvent{Type: "deck-searched", PlayerID: player.ID, CardID: a.CardID, CardRevealed: ControllerHandRevealed(s, gd, player.ID)})
	}
	return OpChoiceOutcome{}, nil
}
