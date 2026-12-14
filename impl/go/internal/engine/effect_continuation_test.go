package engine

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect continuation stack (ADR-0027, T-DATA-024). Mirrors impl/ts/test/effect-continuation.test.ts.
// Reuses the node-data helpers of op_choice_test.go, op_sequence_test.go and op_for_each_test.go.

const (
	// The playing player gains 1, then every player in turn order picks 2 or 1 counters, then the playing
	// player gains 1 more: sequence → for-each → choice.
	nestedCardNode = `{"op":"sequence","params":{"steps":[{"op":"gain-bonus"},{"op":"for-each","target":"each-player","params":{"steps":[{"op":"choice","params":{"options":[{"op":"gain-bonus","params":{"amount":2}},{"op":"gain-bonus"}]}}]}},{"op":"gain-bonus"}]}}`
	// A later on-play effect of the same card, deferred behind the nested node.
	trailingCardEffect = `{"kind":"gain-bonus","amount":1}`
	// The controller may place Cracker, then Cracker is placed if it is still in reserve.
	icebreakBlockNode = `{"op":"sequence","params":{"steps":[{"op":"optional","params":{"options":[{"op":"place-pawn","params":{"target":"cracker"}}]}},{"op":"place-pawn","params":{"target":"cracker"}}]}}`
	// The Icebreak card's on-icebreak effects: an optional counter, then one counter.
	icebreakCardChoice = `{"op":"optional","trigger":"on-icebreak","params":{"options":[{"op":"gain-bonus"}]}}`
	icebreakCardGain   = `{"kind":"gain-bonus","amount":1,"trigger":"on-icebreak"}`
)

func resolveChoiceAs(s *domain.GameState, gd *domain.GameData, playerID, option string) TransitionResult {
	return ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, PlayerID: playerID, ChoiceID: s.PendingChoice.ID, OptionID: option})
}

func bonusOf(s *domain.GameState) []int {
	out := []int{}
	for _, p := range s.Players {
		out = append(out, p.BonusCounters)
	}
	return out
}

// continuationEvidence plays the nested card node and answers both players' choices, then opens the Icebreak
// block's underControl sequence with deferred on-icebreak card effects and answers both choices.
func continuationEvidence(t *testing.T) map[string]any {
	t.Helper()
	gd := choiceNodeData(t, icebreakBlockNode, nestedCardNode, trailingCardEffect, icebreakCardChoice, icebreakCardGain)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	opened, err := ApplyCardEffectsForTrigger(s, gd, "p1", sequenceCard, "on-play", nil)
	if err != nil {
		t.Fatal(err)
	}
	nestedOpen, nestedOptions := Snapshot(s), AvailableActions(s, gd)
	wrongPlayer := resolveChoiceAs(s, gd, "p2", "option:0")
	first := resolveChoiceAs(s, gd, "p1", "option:0")
	afterFirst, secondOptions := Snapshot(s), AvailableActions(s, gd)
	second := resolveChoiceAs(s, gd, "p2", "option:1")
	afterNested := Snapshot(s)

	pb := placeNodeBlock(t, s, gd)
	pb.OwnerID = "p1"
	s.Players[0].ControlMarkersPlaced++
	base := len(s.EffectContinuations)
	underControl, err := ApplyBlockEffectForTrigger(s, gd, pb.Coord, BlockEffectUnderControl)
	if err != nil {
		t.Fatal(err)
	}
	deferred := deferIcebreakCardEffects(s, gd, base, "p1", sequenceCard, pb.Coord)
	icebreakOpen := Snapshot(s)
	skipped := resolveChoiceAs(s, gd, "p1", "skip")
	afterUnderControl := Snapshot(s)
	cardChosen := resolveChoiceAs(s, gd, "p1", "option:0")
	value := map[string]any{
		"opened": opened, "nestedOpen": nestedOpen, "nestedOptions": nestedOptions, "wrongPlayer": wrongPlayer,
		"first": first, "afterFirst": afterFirst, "secondOptions": secondOptions, "second": second, "afterNested": afterNested,
		"placed": map[string]any{"coord": pb.Coord, "rotation": pb.Rotation}, "underControl": underControl, "deferred": deferred,
		"icebreakOpen": icebreakOpen, "skipped": skipped, "afterUnderControl": afterUnderControl, "cardChosen": cardChosen,
		"afterIcebreak": Snapshot(s),
	}
	raw, _ := json.Marshal(value)
	var got map[string]any
	_ = json.Unmarshal(raw, &got)
	return got
}

// TestEffectContinuationSharedGolden compares the evidence with golden/effect-continuation.json, written by
// UPDATE_GOLDEN=1 bun test impl/ts/test/effect-continuation.test.ts.
func TestEffectContinuationSharedGolden(t *testing.T) {
	got := continuationEvidence(t)
	var want map[string]any
	if err := json.Unmarshal([]byte(readGolden(t, "effect-continuation.json")), &want); err != nil || !reflect.DeepEqual(got, want) {
		for key := range want {
			if !reflect.DeepEqual(got[key], want[key]) {
				t.Errorf("effect continuation evidence %s: got %v, want %v", key, got[key], want[key])
			}
		}
		t.Fatal("effect continuation shared evidence mismatch")
	}
}

// TestEffectContinuationResumesNestedSuspension: a choice under a for-each under a sequence suspends the card's
// whole on-play resolution; the stack holds, innermost last, the card's remaining effects, the sequence's remaining
// step and the for-each's remaining iteration, and each answer resumes them in order.
func TestEffectContinuationResumesNestedSuspension(t *testing.T) {
	gd := choiceNodeData(t, choiceBlockNode, nestedCardNode, trailingCardEffect)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	before := bonusOf(s)
	resolutions, err := ApplyCardEffectsForTrigger(s, gd, "p1", sequenceCard, "on-play", nil)
	if err != nil || len(resolutions) != 1 || !effectSuspended(resolutions[0]) {
		t.Fatalf("open: %+v %v", resolutions, err)
	}
	address := "card:move-1:on-play#/effects/0"
	want := []domain.EffectContinuation{
		{Kind: "card-effects", Address: "card:move-1:on-play#/effects", Actor: "p1", Next: 1},
		{Kind: "sequence", Address: address, Actor: "p1", Next: 2},
		{Kind: "for-each", Address: address + "/params/steps/1", Actor: "p1", Next: 1, Iterations: []domain.EffectIteration{{Actor: "p1", Step: 0}, {Actor: "p2", Step: 0}}},
	}
	if !reflect.DeepEqual(s.EffectContinuations, want) {
		t.Fatalf("stack %+v, want %+v", s.EffectContinuations, want)
	}
	if c := s.PendingChoice; c == nil || c.PlayerID != "p1" || c.EffectID != address+"/params/steps/1/params/steps/0" {
		t.Fatalf("p1's choice: %+v", c)
	}
	if got := bonusOf(s); got[0] != before[0]+1 || got[1] != before[1] {
		t.Fatalf("only the first step resolved: %v (before %v)", got, before)
	}
	if result := resolveChoiceAs(s, gd, "p1", "option:0"); !result.Accepted {
		t.Fatalf("p1 answers: %+v", result)
	}
	if c := s.PendingChoice; c == nil || c.PlayerID != "p2" || len(s.EffectContinuations) != 2 {
		t.Fatalf("p2's choice opens from the for-each frame: %+v %+v", c, s.EffectContinuations)
	}
	if result := resolveChoiceAs(s, gd, "p2", "option:1"); !result.Accepted {
		t.Fatalf("p2 answers: %+v", result)
	}
	if got := bonusOf(s); s.PendingChoice != nil || s.EffectContinuations != nil || got[0] != before[0]+1+2+1+1 || got[1] != before[1]+1 {
		t.Fatalf("after both answers: bonus %v (before %v), choice %+v, stack %+v", got, before, s.PendingChoice, s.EffectContinuations)
	}
}

// TestEffectContinuationIsSerializableState: the stack is part of the state, so a snapshot shows it, a clone (a JSON
// round trip) resumes identically and a rejected answer leaves it unchanged.
func TestEffectContinuationIsSerializableState(t *testing.T) {
	gd := choiceNodeData(t, choiceBlockNode, nestedCardNode, trailingCardEffect)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ApplyCardEffectsForTrigger(s, gd, "p1", sequenceCard, "on-play", nil); err != nil {
		t.Fatal(err)
	}
	var snap map[string]any
	if err := json.Unmarshal([]byte(Snapshot(s)), &snap); err != nil || snap["effectContinuations"] == nil {
		t.Fatalf("snapshot shows the stack: %v", snap["effectContinuations"])
	}
	before := Snapshot(s)
	if result := resolveChoiceAs(s, gd, "p1", "option:7"); result.Accepted || Snapshot(s) != before {
		t.Fatalf("a rejected answer leaves the state unchanged: %+v", result)
	}
	clone := CloneState(s)
	for _, state := range []*domain.GameState{s, clone} {
		if !resolveChoiceAs(state, gd, "p1", "option:1").Accepted || !resolveChoiceAs(state, gd, "p2", "option:0").Accepted {
			t.Fatal("answers rejected")
		}
	}
	if Snapshot(s) != Snapshot(clone) {
		t.Fatalf("the clone resumes differently:\n%s\n%s", Snapshot(s), Snapshot(clone))
	}
	var done map[string]any
	_ = json.Unmarshal([]byte(Snapshot(s)), &done)
	if _, present := done["effectContinuations"]; present {
		t.Fatal("an empty stack is absent from the snapshot")
	}
}

// TestEffectContinuationNestsEffectChoices: an option that is itself an effect choice opens it when chosen, and the
// enclosing sequence resumes once the inner choice is answered.
func TestEffectContinuationNestsEffectChoices(t *testing.T) {
	inner := `{"op":"optional","params":{"options":[{"op":"gain-bonus","params":{"amount":2}}]}}`
	node := `{"op":"sequence","params":{"steps":[{"op":"choice","params":{"options":[` + inner + `,{"op":"gain-bonus"}]}},{"op":"gain-bonus"}]}}`
	gd := choiceNodeData(t, choiceBlockNode, node)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	before := bonusOf(s)[0]
	if _, err := ApplyCardEffectsForTrigger(s, gd, "p1", sequenceCard, "on-play", nil); err != nil {
		t.Fatal(err)
	}
	if !resolveChoiceAs(s, gd, "p1", "option:0").Accepted {
		t.Fatal("outer answer rejected")
	}
	if c := s.PendingChoice; c == nil || c.EffectID != "card:move-1:on-play#/effects/0/params/steps/0/params/options/0" || len(s.EffectContinuations) != 1 {
		t.Fatalf("inner choice: %+v %+v", c, s.EffectContinuations)
	}
	if !resolveChoiceAs(s, gd, "p1", "option:0").Accepted || bonusOf(s)[0] != before+3 || s.EffectContinuations != nil {
		t.Fatalf("inner answer: bonus %d (before %d), stack %+v", bonusOf(s)[0], before, s.EffectContinuations)
	}
}

// TestEffectContinuationDefersIcebreakCardEffects: when a successful Icebreak's underControl effect opens an effect
// choice, the card's on-icebreak effects wait below the underControl remainder and resolve after it.
func TestEffectContinuationDefersIcebreakCardEffects(t *testing.T) {
	gd := choiceNodeData(t, icebreakBlockNode, icebreakCardChoice, icebreakCardGain)
	if got := sequenceConstructionError(gd); got != "ok" {
		t.Fatalf("construction: %s", got)
	}
	s, pb := choicePlaced(t, gd)
	if deferIcebreakCardEffects(s, gd, 0, "p1", sequenceCard, pb.Coord) {
		t.Fatal("nothing is deferred without an open effect choice")
	}
	if _, err := ApplyBlockEffectForTrigger(s, gd, pb.Coord, BlockEffectUnderControl); err != nil {
		t.Fatal(err)
	}
	if !deferIcebreakCardEffects(s, gd, 0, "p1", sequenceCard, pb.Coord) {
		t.Fatal("the on-icebreak effects are deferred")
	}
	coord := pb.Coord
	want := []domain.EffectContinuation{
		{Kind: "card-effects", Address: "card:move-1:on-icebreak#/effects", Actor: "p1", Coord: &coord, Next: 0},
		{Kind: "sequence", Address: "block:server-farm:underControl#/effects/underControl", Actor: "p1", Coord: &coord, Next: 1},
	}
	if !reflect.DeepEqual(s.EffectContinuations, want) {
		t.Fatalf("stack %+v, want %+v", s.EffectContinuations, want)
	}
	before := bonusOf(s)[0]
	if !resolveChoiceAs(s, gd, "p1", "skip").Accepted {
		t.Fatal("skip rejected")
	}
	if pawn := s.Cybernet.PawnByID("cracker"); pawn == nil || pawn.OwnerID != "p1" {
		t.Fatalf("the underControl remainder resolved first: %+v", pawn)
	}
	if c := s.PendingChoice; c == nil || c.EffectID != "card:move-1:on-icebreak#/effects/0" || bonusOf(s)[0] != before {
		t.Fatalf("then the card's on-icebreak choice opens: %+v", c)
	}
	if !resolveChoiceAs(s, gd, "p1", "option:0").Accepted || bonusOf(s)[0] != before+2 || s.EffectContinuations != nil {
		t.Fatalf("the card's remaining on-icebreak effect resolves: bonus %d (before %d), stack %+v", bonusOf(s)[0], before, s.EffectContinuations)
	}
}

// TestEffectContinuationRejectsBlockEffectChoiceUnderForEach: a block effect choice asks the block's controller, so it
// cannot run once per selected actor; batch and primitive suspensions still cannot run inside a composer.
func TestEffectContinuationRejectsBlockEffectChoiceUnderForEach(t *testing.T) {
	node := `{"op":"for-each","target":"each-player","params":{"steps":[{"op":"optional","params":{"options":[{"op":"place-pawn","params":{"target":"cracker"}}]}}]}}`
	if got := sequenceConstructionError(choiceNodeData(t, node)); got != `block server-farm underControl: composer "optional" under "for-each" would ask each selected actor, but a block effect choice asks the source block's controller` {
		t.Fatalf("block for-each choice: %q", got)
	}
}
