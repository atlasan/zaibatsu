package engine

import (
	"encoding/json"
	"reflect"
	"slices"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Financial Crisis (SR-CARD-022). Mirrors impl/ts/test/op-discard-all-hands.test.ts.

// TestOpDiscardAllHandsCatalogVectors runs this op's spec/engine/ops.json vectors.
func TestOpDiscardAllHandsCatalogVectors(t *testing.T) { runOpVectors(t, "discard-all-hands") }

func hazardGame(t *testing.T) (*domain.GameData, *domain.GameState) {
	t.Helper()
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	s, err := NewGame(Config{AllowProvisional: true, Data: gd, PlayerNames: []string{"A", "B"}, Seed: 42})
	if err != nil {
		t.Fatal(err)
	}
	return gd, s
}

// hazardDeckTake takes one physical copy of an action card out of the deck or, failing that, any hand, so a
// fixture can place it elsewhere without duplicating it. Mirror: pullCard in impl/ts/test/physical-card.ts.
func hazardDeckTake(t *testing.T, s *domain.GameState, id string) {
	t.Helper()
	if at := slices.Index(s.Deck, id); at >= 0 {
		s.Deck = slices.Delete(s.Deck, at, at+1)
		return
	}
	for i := range s.Players {
		if at := slices.Index(s.Players[i].Hand, id); at >= 0 {
			s.Players[i].Hand = slices.Delete(s.Players[i].Hand, at, at+1)
			return
		}
	}
	t.Fatalf("%s is neither in the deck nor in a hand", id)
}

// financialCrisis: player 1's pawn carries Financial Crisis; both hands hold known cards when player 1's turn begins.
func financialCrisis(t *testing.T) (*domain.GameData, *domain.GameState, string) {
	t.Helper()
	gd, s := hazardGame(t)
	for i := range s.Players {
		s.Deck = append(s.Deck, s.Players[i].Hand...)
		s.Players[i].Hand = nil
	}
	for _, take := range []struct {
		player int
		id     string
	}{{0, "dj"}, {0, "move-1"}, {1, "move-2"}} {
		hazardDeckTake(t, s, take.id)
		s.Players[take.player].Hand = append(s.Players[take.player].Hand, take.id)
	}
	hazardDeckTake(t, s, "financial-crisis")
	pawn := s.Cybernet.PawnByID(s.Players[0].PawnID)
	pawn.Attachments = []domain.Attachment{{CardID: "financial-crisis", Slot: "add-on"}}
	return gd, s, pawn.PawnID
}

func TestOpDiscardAllHandsFinancialCrisisAtBeginning(t *testing.T) {
	gd, s, pawnID := financialCrisis(t)
	card := cardByID(gd, "financial-crisis")
	if card.Type != "add-on" || !reflect.DeepEqual(card.Class, []string{"hazard"}) || card.Copies != 1 || card.Movement != 3 || !reflect.DeepEqual(card.Activates, []string{"delete"}) || card.Attach.Slot != "add-on" || card.Attach.Cost != 0 || !reflect.DeepEqual(card.Attach.PhaseEffects, []domain.PhaseEffect{{Trigger: "begin-turn", Kind: "discard-all-hands"}}) || !reflect.DeepEqual(card.AssetRefs, []string{"sp-en-action-cards-p05-c01"}) {
		t.Fatalf("record = %+v", *card)
	}
	if r := AdvancePhase(s, gd); !r.Accepted {
		t.Fatal(r.Error)
	}
	if len(s.Cybernet.PawnByID(pawnID).Attachments) != 0 || len(s.Players[0].Hand) != 0 || len(s.Players[1].Hand) != 0 {
		t.Fatalf("attachments %+v hands %v %v", s.Cybernet.PawnByID(pawnID).Attachments, s.Players[0].Hand, s.Players[1].Hand)
	}
	if want := []string{"financial-crisis", "dj", "move-1", "move-2"}; !reflect.DeepEqual(s.Discard, want) || s.Phase != domain.PhaseAction {
		t.Fatalf("discard %v phase %s", s.Discard, s.Phase)
	}
}

// TestOpDiscardAllHandsSharedGolden compares the evidence with golden/op-discard-all-hands.json, written by
// UPDATE_GOLDEN=1 bun test impl/ts/test/op-discard-all-hands.test.ts.
func TestOpDiscardAllHandsSharedGolden(t *testing.T) {
	gd, s, _ := financialCrisis(t)
	before := json.RawMessage(Snapshot(s))
	r := AdvancePhase(s, gd)
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	hazardGolden(t, "op-discard-all-hands.json", before, s, r.Events)
}

func hazardGolden(t *testing.T, name string, before json.RawMessage, s *domain.GameState, events []EngineEvent) {
	t.Helper()
	raw, _ := json.Marshal(map[string]any{"before": before, "after": json.RawMessage(Snapshot(s)), "events": events})
	var got, want any
	_ = json.Unmarshal(raw, &got)
	if err := json.Unmarshal([]byte(readGolden(t, name)), &want); err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("%s shared evidence mismatch:\n got %s", name, raw)
	}
}
