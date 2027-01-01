package engine

import (
	"fmt"
	"strings"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Whole-board block effects printed on Shadowraiders blocks (T-DATA-052): their shared descriptor table, pawn filter
// and state changes. Each op_*.go file only names its binding and calls one function here.
// Mirror: impl/ts/src/engine/board-effects.ts.

// boardEffectShape is one accepted descriptor: the slot, the exact scope and which positive amount, target and
// threshold it takes.
type boardEffectShape struct {
	kind, slot, scope         string
	amount, target, threshold bool
}

var boardEffectShapes = []boardEffectShape{
	{kind: "attack-cybernet", slot: "inCybernet", scope: "controlled-pawns", amount: true},
	{kind: "discard-all-attachments", slot: "inCybernet"},
	{kind: "discard-hands-by-missions", slot: "inCybernet", threshold: true},
	{kind: "draw-cards", slot: "inCybernet", scope: "all-players", amount: true},
	{kind: "draw-cards", slot: "underControl", scope: "controlled-pawns", amount: true},
	{kind: "eliminate-pawns", slot: "inCybernet", scope: "with-attachments"},
	{kind: "lose-bonus", slot: "inCybernet", scope: "all-players", amount: true},
	{kind: "release-pawns", slot: "inCybernet", scope: "with-ice"},
	{kind: "relocate-pawns", slot: "inCybernet", target: true},
	{kind: "seed-event-spaces", slot: "inCybernet"},
	{kind: "take-completed-mission", slot: "underControl"},
}

// isBoardEffect reports whether a block effect kind is described by boardEffectShapes.
func isBoardEffect(kind string) bool {
	for _, s := range boardEffectShapes {
		if s.kind == kind {
			return true
		}
	}
	return false
}

// landingSpace is the block's one unlimited special space, where a relocation lands ("" without exactly one).
func landingSpace(block *domain.Block) string {
	id, count := "", 0
	for _, sp := range block.Spaces {
		if sp.Type == "special" && sp.Capacity == domain.UnlimitedCapacity {
			id = sp.ID
			count++
		}
	}
	if count != 1 {
		return ""
	}
	return id
}

func boardEffectMatches(block *domain.Block, e *domain.BlockEffect, slot string) bool {
	if e.Optional || e.MinimumControlledPawns != 0 || e.Kind == "relocate-pawns" && landingSpace(block) == "" {
		return false
	}
	positive := func(value int, wanted bool) bool { return wanted && value >= 1 || !wanted && value == 0 }
	for _, s := range boardEffectShapes {
		if s.kind == e.Kind && s.slot == slot && s.scope == e.Scope && positive(e.Amount, s.amount) && positive(e.MarkerThreshold, s.threshold) && (e.Target != "") == s.target {
			return true
		}
	}
	return false
}

func boardEffectEligible(q OpEligibility) bool {
	return boardEffectMatches(q.Block, q.Effect, "inCybernet")
}

// ValidateBoardEffects rejects a whole-board effect whose descriptor is not one of the printed shapes.
func ValidateBoardEffects(block *domain.Block) error {
	for _, entry := range []struct {
		slot string
		e    *domain.BlockEffect
	}{{"inCybernet", block.Effects.InCybernet}, {"underControl", block.Effects.UnderControl}} {
		if entry.e == nil || !isBoardEffect(entry.e.Kind) {
			continue
		}
		if !boardEffectMatches(block, entry.e, entry.slot) {
			return fmt.Errorf("unsupported %q block effect descriptor", entry.e.Kind)
		}
	}
	return nil
}

// pawnsMatching lists the pawns in the Cybernet that match a printed condition, in board order. A className selects
// by class; otherwise scope names the condition.
func pawnsMatching(s *domain.GameState, gd *domain.GameData, scope, className string) ([]*domain.PawnOnBoard, error) {
	out := []*domain.PawnOnBoard{}
	for _, p := range s.Cybernet.Pawns {
		definition, ok := gd.PawnByID(p.PawnID)
		if !ok {
			continue
		}
		match := false
		switch {
		case className != "":
			for _, c := range EffectivePawnClasses(gd, p) {
				match = match || strings.EqualFold(c, className)
			}
		case scope == "with-ice":
			match = len(definition.IceFaces) > 0
		case scope == "with-attachments":
			match = len(p.Attachments) > 0
		case scope == "controlled-pawns":
			match = s.PlayerByID(p.OwnerID) != nil
		default:
			return nil, fmt.Errorf("unknown pawn filter %q", scope)
		}
		if match {
			out = append(out, p)
		}
	}
	return out, nil
}

// detachAll discards every card attached to a pawn; paid counters return to its controller.
func detachAll(s *domain.GameState, pawn *domain.PawnOnBoard, events *[]EngineEvent) {
	cards := make([]string, 0, len(pawn.Attachments))
	for _, att := range pawn.Attachments {
		cards = append(cards, att.CardID)
	}
	discardAttachments(s, pawn)
	for _, id := range cards {
		*events = append(*events, EngineEvent{Type: "card-discarded", PawnID: pawn.PawnID, CardID: id})
	}
}

// releasePawn frees a pawn from player control: its attached cards are discarded and its control card returns to the
// common area. A control marker on the card stays, as after an elimination (ADR-0037).
func releasePawn(s *domain.GameState, pawn *domain.PawnOnBoard, events *[]EngineEvent) {
	previous := pawn.OwnerID
	if previous == "" {
		return
	}
	detachAll(s, pawn, events)
	SetPawnControl(s, pawn.PawnID, "")
	for _, card := range s.ControlCards {
		if card.Subject.Kind == "pawn" && card.Subject.ID == pawn.PawnID {
			*events = append(*events, EngineEvent{Type: "control-card-released", PlayerID: previous, CardID: card.CardID, PawnID: pawn.PawnID})
			break
		}
	}
}

// drawForPlayer draws up to amount cards, recycling the discard pile when the deck runs out.
func drawForPlayer(ctx *OpContext, playerID string, amount int) {
	player := ctx.State.PlayerByID(playerID)
	for drawn := 0; drawn < amount; drawn++ {
		cardID, ok := draw(ctx.State)
		if !ok {
			return
		}
		player.Hand = append(player.Hand, cardID)
		*ctx.Events = append(*ctx.Events, EngineEvent{Type: EventDraw, PlayerID: playerID, CardID: cardID})
	}
}

// fromActivePlayer lists the players in turn order from the active player.
func fromActivePlayer(s *domain.GameState) []*domain.Player {
	out := make([]*domain.Player, 0, len(s.Players))
	for i := range s.Players {
		out = append(out, s.Players[(s.CurrentPlayer+i)%len(s.Players)])
	}
	return out
}

// loseCounters takes up to amount free counters from a player. A counter that is a collected threat token goes back
// to the token pile, which is shuffled so later draws stay random (rulebook pp.5, 9); the earliest collected token
// returns first.
func loseCounters(s *domain.GameState, playerID string, amount int) int {
	player := s.PlayerByID(playerID)
	lost := min(amount, player.BonusCounters)
	player.BonusCounters -= lost
	if n := min(lost, len(s.CollectedTokens)); n > 0 {
		if s.MixedCounters {
			*s.BonusCounterSupply -= n
		}
		s.ThreatPile = append(append([]string{}, s.ThreatPile...), s.CollectedTokens[:n]...)
		s.CollectedTokens = append([]string{}, s.CollectedTokens[n:]...)
		s.RNG.Shuffle(s.ThreatPile)
	}
	return lost
}

// seedEventSpaces places a token on every event space without one, including spaces whose token was collected earlier.
func seedEventSpaces(s *domain.GameState, gd *domain.GameData, coords []domain.Coord) (int, error) {
	before := len(s.Threats)
	for _, coord := range coords {
		placed := s.Cybernet.At(coord)
		if placed == nil {
			return 0, fmt.Errorf("unknown event-space block")
		}
		block, ok := gd.BlockByID(placed.BlockID)
		if !ok {
			return 0, fmt.Errorf("unknown event-space block")
		}
		keys := map[string]bool{}
		for _, sp := range block.Spaces {
			if sp.Type == "event" {
				keys[fmt.Sprintf("%d,%d:%s", coord.Q, coord.R, sp.ID)] = true
			}
		}
		var kept []string
		for _, key := range s.ClearedEvents {
			if !keys[key] {
				kept = append(kept, key)
			}
		}
		s.ClearedEvents = kept
		if err := DeployThreats(s, gd, coord); err != nil {
			return 0, err
		}
	}
	return len(s.Threats) - before, nil
}

// relocateToBlock puts every pawn of a class on the source block's unlimited special space. It is a placement, not a
// movement.
func relocateToBlock(ctx *OpContext, className string) error {
	block, ok := ctx.Data.BlockByID(ctx.SourceID)
	if !ok || landingSpace(block) == "" {
		return fmt.Errorf("a relocation needs one unlimited special landing space")
	}
	spaceID := landingSpace(block)
	pawns, err := pawnsMatching(ctx.State, ctx.Data, "", className)
	if err != nil {
		return err
	}
	for _, pawn := range pawns {
		if pawn.Coord == *ctx.Coord && pawn.SpaceID == spaceID {
			continue
		}
		pawn.Coord, pawn.SpaceID = *ctx.Coord, spaceID
		at := pawn.Coord
		*ctx.Events = append(*ctx.Events, EngineEvent{Type: "pawn-relocated", PawnID: pawn.PawnID, Coord: &at, SpaceID: spaceID})
	}
	return nil
}

// eliminateTogether eliminates pawns chosen by one printed effect. One pawn that may prevent it gets its decision;
// two at once stay refused, as for an area attack (ADR-0034, PREVENTION-SIMULTANEOUS).
func eliminateTogether(ctx *OpContext, pawnIDs []string) error {
	protected := 0
	for _, id := range pawnIDs {
		if len(PreventionCards(ctx.State, ctx.Data, id)) > 0 {
			protected++
		}
	}
	if protected > 1 {
		return fmt.Errorf("simultaneous elimination-prevention ordering is unresolved; this combination remains provisional")
	}
	for _, id := range pawnIDs {
		if _, err := attemptEliminatePawn(ctx.State, ctx.Data, id, "attack", ctx.Events); err != nil {
			return err
		}
	}
	return nil
}

// discardHandsByMissions makes players with at least threshold completed Mission cards discard their hands.
func discardHandsByMissions(ctx *OpContext, threshold int) {
	s := ctx.State
	for _, p := range s.Players {
		count := 0
		for _, m := range s.CompletedMissions {
			if m.OwnerID == p.ID {
				count++
			}
		}
		if count < threshold {
			continue
		}
		*ctx.Events = append(*ctx.Events, EngineEvent{Type: "block-hand-discarded", PlayerID: p.ID, Amount: len(p.Hand), Element: "block", ElementID: ctx.SourceID})
		for _, id := range p.Hand {
			s.Discard = append(s.Discard, id)
			*ctx.Events = append(*ctx.Events, EngineEvent{Type: "card-discarded", PlayerID: p.ID, CardID: id})
		}
		p.Hand = []string{}
	}
}
