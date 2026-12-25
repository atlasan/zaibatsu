package engine

import (
	"encoding/json"
	"fmt"
	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func toxinGame(t *testing.T) (*domain.GameData, *domain.GameState, string) {
	t.Helper()
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	s, err := NewGame(Config{AllowProvisional: true, Data: gd, PlayerNames: []string{"A", "B"}, Seed: 42})
	if err != nil {
		t.Fatal(err)
	}
	pawn := s.Cybernet.PawnByID(s.Players[0].PawnID)
	pawn.Attachments = []domain.Attachment{{CardID: "toxin", Slot: "add-on"}}
	s.Players[0].Hand = []string{"dj", "dj"}
	s.Players[0].OncePerTurnUsed = map[string]bool{"old": true}
	return gd, s, pawn.PawnID
}

func TestPhaseToxinChoiceAuthorityAndDiscard(t *testing.T) {
	gd, s, _ := toxinGame(t)
	rng := *s.RNG
	started := AdvancePhase(s, gd)
	if !started.Accepted || len(started.Events) != 1 || started.Events[0].Type != EventChoiceRequired || s.Phase != domain.PhaseBeginning || !s.Players[0].OncePerTurnUsed["old"] {
		t.Fatal(started)
	}
	opts := AvailableActions(s, gd)
	if len(opts) != 1 || opts[0].Action.Type != ActResolveChoice || opts[0].Action.ChoiceID != s.PendingChoice.ID {
		t.Fatal(opts)
	}
	before := Snapshot(s)
	id := s.PendingChoice.ID
	for _, a := range []Action{{Type: ActPass}, {Type: ActResolveChoice, ChoiceID: "stale", OptionID: "sacrifice"}, {Type: ActResolveChoice, ChoiceID: id, OptionID: "discard", CardIDs: []string{"dj", "dj"}}, {Type: ActResolveChoice, PlayerID: "p2", ChoiceID: id, OptionID: "discard", CardIDs: []string{"dj"}}} {
		if ApplyWithEvents(s, gd, a).Accepted || Snapshot(s) != before {
			t.Fatal("invalid response changed state")
		}
	}
	if AdvancePhase(s, gd).Accepted || Snapshot(s) != before {
		t.Fatal("phase skipped choice")
	}
	copy := CloneState(s)
	copy.PendingEffects[0].CardID = "changed"
	if s.PendingEffects[0].CardID != "toxin" {
		t.Fatal("queue shared")
	}
	result := ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, ChoiceID: id, OptionID: "discard", CardIDs: []string{"dj"}})
	types := []string{}
	for _, e := range result.Events {
		types = append(types, string(e.Type))
	}
	if !result.Accepted || !slices.Equal(types, []string{"choice-resolved", "card-discarded", "phase-advanced"}) || !slices.Equal(s.Players[0].Hand, []string{"dj"}) || !slices.Equal(s.Discard, []string{"dj"}) || s.Phase != domain.PhaseAction || len(s.Players[0].OncePerTurnUsed) != 0 || s.PendingChoice != nil || len(s.PendingEffects) != 0 || s.PendingPhase != "" {
		t.Fatal(result)
	}
	if s.RNG.Intn(10000) != rng.Intn(10000) {
		t.Fatal("choice changed RNG")
	}
	if ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, ChoiceID: id, OptionID: "sacrifice"}).Accepted {
		t.Fatal("replayed choice accepted")
	}
}

func TestPhaseToxinSacrificeAndRefund(t *testing.T) {
	gd, s, pawnID := toxinGame(t)
	s.Players[0].Hand = nil
	s.Cybernet.PawnByID(pawnID).Attachments[0].BonusPaid = 2
	AdvancePhase(s, gd)
	if ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: "discard", CardIDs: []string{"dj"}}).Accepted {
		t.Fatal("missing discard accepted")
	}
	if !ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: "sacrifice"}).Accepted || !slices.Contains(s.Eliminated, pawnID) || s.Players[0].BonusCounters != 2 || !slices.Equal(s.Discard, []string{"toxin"}) || s.Phase != domain.PhaseAction {
		t.Fatal("sacrifice failed")
	}
}

func TestPhaseRootkitDiscardTiming(t *testing.T) {
	gd, s, pawnID := toxinGame(t)
	s.Phase = domain.PhaseAction
	s.Cybernet.PawnByID(pawnID).Attachments = []domain.Attachment{{CardID: "rootkit", Slot: "add-on"}}
	s.PlayedCards = []string{"octagon-dex"}
	result := AdvancePhase(s, gd)
	if !result.Accepted || s.Phase != domain.PhaseRecycle || len(s.Players[0].Hand) != 0 || !slices.Equal(s.Discard, []string{"dj", "dj"}) || !slices.Equal(s.PlayedCards, []string{"octagon-dex"}) {
		t.Fatal(result)
	}
}

func TestPhaseSelectiveDisclosureCleanup(t *testing.T) {
	gd, s, pawnID := toxinGame(t)
	s.Cybernet.PawnByID(pawnID).Attachments = []domain.Attachment{{CardID: "selective-disclosure", Slot: "add-on", BonusPaid: 1}}
	if !AdvancePhase(s, gd).Accepted || len(s.Cybernet.PawnByID(pawnID).Attachments) != 0 || !slices.Equal(s.Discard, []string{"selective-disclosure"}) || s.Players[0].BonusCounters != 1 || s.Phase != domain.PhaseAction {
		t.Fatal("self discard failed")
	}
}

// TestPhaseOrderChoice: two due effects ask the active player which resolves next (ADR-0029). Mirror:
// "phase effects: the active player orders simultaneous effects".
func TestPhaseOrderChoice(t *testing.T) {
	gd, s, pawnID := toxinGame(t)
	s.Cybernet.PlacePawn(&domain.PawnOnBoard{PawnID: "idoru", OwnerID: "p1", Coord: domain.Coord{}, SpaceID: "core", Attachments: []domain.Attachment{{CardID: "selective-disclosure", Slot: "add-on"}}})
	toxinID, idoruID := fmt.Sprintf("%d:beginning:%s:0:0", s.Turn, pawnID), fmt.Sprintf("%d:beginning:idoru:0:0", s.Turn)
	if r := AdvancePhase(s, gd); !r.Accepted {
		t.Fatal(r.Error)
	}
	if want := (domain.PendingChoice{ID: fmt.Sprintf("%d:beginning:order:2", s.Turn), PlayerID: "p1", Kind: PhaseOrderChoiceKind}); s.PendingChoice == nil || !reflect.DeepEqual(*s.PendingChoice, want) {
		t.Fatalf("choice = %+v", s.PendingChoice)
	}
	options := []string{}
	for _, r := range AvailableActions(s, gd)[0].Responses {
		options = append(options, r.OptionID)
	}
	if !reflect.DeepEqual(options, []string{toxinID, idoruID}) {
		t.Fatalf("options = %v", options)
	}
	before := Snapshot(s)
	if r := ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: "nope"}); r.Accepted || Snapshot(s) != before {
		t.Fatal("a stale order answer was accepted")
	}
	if r := ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: idoruID}); !r.Accepted {
		t.Fatal(r.Error)
	}
	if !slices.Equal(s.Discard, []string{"selective-disclosure"}) || s.PendingChoice == nil || s.PendingChoice.Kind != "discard-or-sacrifice" || s.Phase != domain.PhaseBeginning {
		t.Fatalf("discard %v choice %+v phase %s", s.Discard, s.PendingChoice, s.Phase)
	}
}

// TestPhaseOrderChosenEffectInSnapshot: a chosen effect that opens its own choice keeps its chosen mark in the
// snapshot, so a restored game does not ask for the order again (ADR-0029). Mirror: "phase effects: a chosen effect
// that suspends keeps its mark in the snapshot".
func TestPhaseOrderChosenEffectInSnapshot(t *testing.T) {
	gd, s, pawnID := toxinGame(t)
	s.Cybernet.PlacePawn(&domain.PawnOnBoard{PawnID: "idoru", OwnerID: "p1", Coord: domain.Coord{}, SpaceID: "core", Attachments: []domain.Attachment{{CardID: "selective-disclosure", Slot: "add-on"}}})
	if r := AdvancePhase(s, gd); !r.Accepted {
		t.Fatal(r.Error)
	}
	if r := ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: fmt.Sprintf("%d:beginning:%s:0:0", s.Turn, pawnID)}); !r.Accepted {
		t.Fatal(r.Error)
	}
	if s.PendingChoice == nil || s.PendingChoice.Kind != "discard-or-sacrifice" || !s.PendingEffects[0].Chosen || !strings.Contains(Snapshot(s), `"chosen":true`) {
		t.Fatalf("choice %+v effects %+v", s.PendingChoice, s.PendingEffects)
	}
}

func TestPhaseChoiceGoldenAndEvents(t *testing.T) {
	gd, s, _ := toxinGame(t)
	started := AdvancePhase(s, gd)
	if got, want := Snapshot(s), readGolden(t, "phase-choice.snap"); got != want {
		t.Fatalf("pending state parity\ngot %s\nwant %s", got, want)
	}
	resolved := ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: "discard", CardIDs: []string{"dj"}})
	var expected [][]EngineEvent
	if err := json.Unmarshal([]byte(readGolden(t, "phase-choice.events.json")), &expected); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual([][]EngineEvent{started.Events, resolved.Events}, expected) {
		t.Fatal("ordered event parity")
	}
}

// TestPhaseEffectsDispatchThroughAttachPhaseOps pins the attach-phase surface hook (T-DATA-017): the pending
// effect and its choice resolve through the op registry, with no legacy fallback left. ValidatePhaseEffect
// reads the bound op (its params decide amount and threat mode), an unbound kind is rejected when drained or
// validated, and an open choice no op answers is unsupported. Mirrors "phase effects: attach-phase effects and
// choices dispatch through the op registry" in impl/ts/test/phase-effects.test.ts.
func TestPhaseEffectsDispatchThroughAttachPhaseOps(t *testing.T) {
	for _, c := range []struct {
		effect domain.PhaseEffect
		want   string
	}{
		{domain.PhaseEffect{Trigger: "begin-turn", Kind: "steal-random-card"}, `unsupported phase effect "steal-random-card"`},
		{domain.PhaseEffect{Trigger: "end-action", Kind: "discard-hand", Amount: 1}, "this phase effect cannot carry a card amount"},
		{domain.PhaseEffect{Trigger: "end-action", Kind: "discard-cards"}, "phase effect requires a positive card amount"},
		{domain.PhaseEffect{Trigger: "begin-turn", Kind: "discard-or-sacrifice", ThreatMode: "placement"}, "unsupported relocation threat policy"},
		{domain.PhaseEffect{Trigger: "begin-turn", Kind: "discard-and-relocate", ThreatMode: "teleport"}, "unsupported relocation threat policy"},
		{domain.PhaseEffect{Trigger: "begin-turn", Kind: "discard-and-relocate", ThreatMode: "placement"}, ""},
		{domain.PhaseEffect{Trigger: "end-action", Kind: "sacrifice-and-draw", Amount: 2}, ""},
	} {
		err := ValidatePhaseEffect(c.effect)
		if got := fmt.Sprint(err); (c.want == "" && err != nil) || (c.want != "" && got != c.want) {
			t.Errorf("ValidatePhaseEffect(%+v) = %v, want %q", c.effect, err, c.want)
		}
	}

	gd, s, pawnID := toxinGame(t)
	if !AdvancePhase(s, gd).Accepted || s.PendingChoice == nil {
		t.Fatal("Toxin did not open its choice")
	}
	if op, answer := choiceOp(s.PendingChoice.Kind); op == nil || op.ID != "discard-or-sacrifice" || answer.Resolve == nil {
		t.Fatalf("choice %s is not answered by the discard-or-sacrifice op", s.PendingChoice.Kind)
	}
	if err := ResolvePhaseChoice(s, gd, "stale", "discard", []string{"dj"}, nil, ""); err == nil || err.Error() != "unknown or stale phase choice" {
		t.Fatalf("stale choice: %v", err)
	}
	s.PendingChoice.Kind = "unanswered"
	before := Snapshot(s)
	if err := ResolvePhaseChoice(s, gd, s.PendingChoice.ID, "discard", []string{"dj"}, nil, ""); err == nil || err.Error() != "unsupported pending phase choice" || Snapshot(s) != before {
		t.Fatalf("a choice no op answers: %v", err)
	}

	s.PendingChoice = nil
	s.PendingEffects[0].Kind = "unbound"
	if err := ResumePhaseEffects(s, gd); err == nil || err.Error() != `unsupported phase effect "unbound"` || len(s.PendingEffects) != 1 || s.PendingEffects[0].PawnID != pawnID {
		t.Fatalf("an attach-phase kind with no bound op: %v", err)
	}
}
