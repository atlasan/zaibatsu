package engine

import (
	"reflect"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op `optional` (ADR-0027, T-DATA-014). Mirrors impl/ts/test/op-optional.test.ts; the shared
// golden and the address, construction and dispatch tests live in op_choice_test.go.

// TestOpOptionalSkipOrResolve: a card optional is addressed by its effect index, offers `skip` and every
// affordable option, closes on `skip` without effect, and resolves one option for the playing player.
func TestOpOptionalSkipOrResolve(t *testing.T) {
	gd := choiceNodeData(t, choiceBlockNode, `{"kind":"gain-bonus","amount":1,"trigger":"end-turn"}`, optionalCardNode)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	resolved, err := ApplyCardEffectsForTrigger(s, gd, "p2", sequenceCard, "on-play", nil)
	if err != nil || len(resolved) != 1 || resolved[0].Kind != "pending-effect-choice" {
		t.Fatalf("open: %+v %v", resolved, err)
	}
	c := s.PendingChoice
	want := domain.PendingChoice{ID: c.ID, PlayerID: "p2", Kind: "effect-choice", EffectID: "card:move-1:on-play#/effects/1", CardID: sequenceCard}
	if !reflect.DeepEqual(*c, want) {
		t.Fatalf("pending choice %+v, want %+v", *c, want)
	}
	if got := responseOptions(EffectChoiceResponses(s, gd)); got != "skip,option:0,option:1" {
		t.Fatalf("responses %s", got)
	}
	before := s.Players[1].BonusCounters
	result := ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, PlayerID: "p2", ChoiceID: c.ID, OptionID: "skip"})
	if !result.Accepted || s.PendingChoice != nil || s.Players[1].BonusCounters != before {
		t.Fatalf("skip: %+v", result)
	}
	if result.Events[0].Type != EventChoiceResolved || result.Events[0].CardID != sequenceCard || result.Events[0].ElementID != c.ID {
		t.Fatalf("skip events %+v", result.Events)
	}
	if _, err := ApplyCardEffectsForTrigger(s, gd, "p2", sequenceCard, "on-play", nil); err != nil {
		t.Fatal(err)
	}
	if result := ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: "option:0"}); result.Accepted || result.Error != "only the pending choice's player may resolve it" {
		t.Fatalf("p1 answering p2's choice: %+v", result)
	}
	if result := ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, PlayerID: "p2", ChoiceID: s.PendingChoice.ID, OptionID: "option:0"}); !result.Accepted || s.Players[1].BonusCounters != before+2 {
		t.Fatalf("option 0: %+v, counters %d", result, s.Players[1].BonusCounters)
	}
	// An option that would not resolve is not offered (a dry run): with one counter left, only the
	// sequence (one counter and Cracker) remains; with none, no option does and the optional does not open.
	pool, err := BonusCounterPool(s)
	if err != nil || pool == nil {
		t.Fatalf("bonus pool %+v %v", pool, err)
	}
	s.Players[0].BonusCounters += pool.Reserve - 1
	if _, err := ApplyCardEffectsForTrigger(s, gd, "p2", sequenceCard, "on-play", nil); err != nil {
		t.Fatal(err)
	}
	if got := responseOptions(EffectChoiceResponses(s, gd)); got != "skip,option:1" {
		t.Fatalf("responses with one reserve counter: %s", got)
	}
	s.PendingChoice = nil
	s.Players[0].BonusCounters++
	if resolved, err := ApplyCardEffectsForTrigger(s, gd, "p2", sequenceCard, "on-play", nil); err != nil || len(resolved) != 0 || s.PendingChoice != nil {
		t.Fatalf("empty reserve: %+v %v %+v", resolved, err, s.PendingChoice)
	}
}
