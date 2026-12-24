package engine

import (
	"reflect"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Cardboard Box Delete immunity (SR-CARD-025). Mirror: impl/ts/test/cardboard-box.test.ts.

// boxedGame: player 1's pawn wears the box (one counter paid); player 2's pawn shares the Core and can Delete by card.
func boxedGame(t *testing.T) (*domain.GameData, *domain.GameState, string, string) {
	t.Helper()
	gd, s := hazardGame(t)
	hazardDeckTake(t, s, "cardboard-box")
	boxed, attacker := s.Players[0].PawnID, s.Players[1].PawnID
	s.Cybernet.PawnByID(boxed).Attachments = []domain.Attachment{{CardID: "cardboard-box", Slot: "armor", BonusPaid: 1}}
	s.Players[0].BonusCounters = 0
	def, _ := gd.PawnByID(attacker)
	def.Abilities = append(def.Abilities, domain.Ability{Ability: "delete", Activation: "card"})
	return gd, s, boxed, attacker
}

func allUnshielded() []domain.DefenseDie {
	row := make([]domain.DefenseDie, 6)
	for i := range row {
		row[i] = domain.DefenseDie{Value: i + 1}
	}
	return row
}

func TestCardboardBoxBilingualRecordAndDefenseRow(t *testing.T) {
	gd, s, boxed, _ := boxedGame(t)
	card := cardByID(gd, "cardboard-box")
	attach := domain.Attach{As: "pawn", Slot: "armor", Cost: 1, DeleteImmune: true, PhaseEffects: []domain.PhaseEffect{{Trigger: "begin-turn", Kind: "discard-self"}}, DefenseOverride: allUnshielded()}
	want := domain.ActionCard{ID: "cardboard-box", Name: "Cardboard Box", Type: "armor", Copies: 1, Movement: 3, Activates: []string{"reboot"}, Attach: &attach, AssetRefs: []string{"sp-en-action-cards-p06-c04"}, Summary: card.Summary}
	if !reflect.DeepEqual(*card, want) {
		t.Fatalf("record = %+v", *card)
	}
	if got := EffectiveDefenseDice(gd, s.Cybernet.PawnByID(boxed)); !reflect.DeepEqual(got, allUnshielded()) {
		t.Fatalf("defense = %+v", got)
	}
}

func TestCardboardBoxDeleteImmunityUntilTurnBeginning(t *testing.T) {
	gd, s, boxed, attacker := boxedGame(t)
	before := Snapshot(s)
	if _, err := Delete(s, gd, attacker, boxed, 0, "card"); err == nil || !strings.Contains(err.Error(), "cannot be targeted by Delete abilities") {
		t.Fatalf("Delete err = %v", err)
	}
	if _, err := DeleteMulti(s, gd, attacker, []string{boxed}, 0, "card"); err == nil || !strings.Contains(err.Error(), "cannot be targeted by Delete abilities") {
		t.Fatalf("DeleteMulti err = %v", err)
	}
	if Snapshot(s) != before {
		t.Fatal("a refused Delete changed state")
	}
	if r := AdvancePhase(s, gd); !r.Accepted {
		t.Fatal(r.Error)
	}
	if len(s.Cybernet.PawnByID(boxed).Attachments) != 0 || !reflect.DeepEqual(s.Discard, []string{"cardboard-box"}) || s.Players[0].BonusCounters != 1 {
		t.Fatalf("attachments %+v discard %v counters %d", s.Cybernet.PawnByID(boxed).Attachments, s.Discard, s.Players[0].BonusCounters)
	}
	if _, err := Delete(s, gd, attacker, boxed, 0, "card"); err != nil && strings.Contains(err.Error(), "cannot be targeted by Delete abilities") {
		t.Fatalf("immunity outlived the box: %v", err)
	}
}
