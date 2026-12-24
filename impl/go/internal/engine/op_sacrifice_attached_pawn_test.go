package engine

import (
	"encoding/json"
	"reflect"
	"slices"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Berserker (SR-CARD-026). Mirrors impl/ts/test/op-sacrifice-attached-pawn.test.ts.

// TestOpSacrificeAttachedPawnCatalogVectors runs this op's spec/engine/ops.json vectors.
func TestOpSacrificeAttachedPawnCatalogVectors(t *testing.T) {
	runOpVectors(t, "sacrifice-attached-pawn")
}

// berserkerGame: player 1's pawn wears Berserker (three counters paid) on the Core beside player 2's pawn.
func berserkerGame(t *testing.T) (*domain.GameData, *domain.GameState, string, string) {
	t.Helper()
	gd, s := hazardGame(t)
	hazardDeckTake(t, s, "berserker")
	pawnID := s.Players[0].PawnID
	s.Cybernet.PawnByID(pawnID).Attachments = []domain.Attachment{{CardID: "berserker", Slot: "armor", BonusPaid: 3}}
	for i := range s.Players {
		s.Players[i].BonusCounters = 0
	}
	return gd, s, pawnID, s.Players[1].PawnID
}

func TestOpSacrificeAttachedPawnBerserkerRecordAndFreeDelete(t *testing.T) {
	gd, s, pawnID, target := berserkerGame(t)
	card := cardByID(gd, "berserker")
	if card.Type != "armor" || card.Copies != 1 || card.Movement != 3 || !reflect.DeepEqual(card.Activates, []string{"reboot"}) || card.Attach.Slot != "armor" || card.Attach.Cost != 3 || !reflect.DeepEqual(card.Attach.Delete, &domain.DeleteAttribute{Skulls: 3, Activation: "once-per-turn"}) || !reflect.DeepEqual(card.Attach.PhaseEffects, []domain.PhaseEffect{{Trigger: "begin-turn", Kind: "sacrifice-self"}}) || !reflect.DeepEqual(card.AssetRefs, []string{"sp-en-action-cards-p06-c08"}) {
		t.Fatalf("record = %+v", *card)
	}
	if got := EffectiveDefenseDice(gd, s.Cybernet.PawnByID(pawnID)); !reflect.DeepEqual(got, armorRow(4)) {
		t.Fatalf("defense = %+v", got)
	}
	pawn, _ := gd.PawnByID(pawnID)
	options := DeleteActivationOptions(gd, pawn, s.Cybernet.PawnByID(pawnID).Attachments)
	if len(DeleteActivationOptions(gd, pawn, nil)) != 0 || len(options) != 1 || options[0].Activation != "once-per-turn" {
		t.Fatalf("options = %+v", options)
	}
	s.Phase = domain.PhaseAction
	r, err := Delete(s, gd, pawnID, target, 0, "once-per-turn")
	if err != nil || len(r.Roll) != 3 {
		t.Fatalf("Delete = %+v, %v", r, err)
	}
	if !r.Eliminated {
		before := Snapshot(s)
		if _, err := Delete(s, gd, pawnID, target, 0, "once-per-turn"); err == nil || Snapshot(s) != before {
			t.Fatalf("second free Delete err = %v", err)
		}
	}
}

func TestOpSacrificeAttachedPawnBerserkerSacrificeAtBeginning(t *testing.T) {
	gd, s, pawnID, target := berserkerGame(t)
	r := AdvancePhase(s, gd)
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	eliminated := []string{}
	for _, e := range r.Events {
		if e.Type == EventElimination {
			eliminated = append(eliminated, e.PawnID)
		}
	}
	if !reflect.DeepEqual(eliminated, []string{pawnID}) || s.Cybernet.PawnByID(pawnID) != nil || !slices.Contains(s.Discard, "berserker") || s.Players[0].BonusCounters != 3 || s.Cybernet.PawnByID(target) == nil {
		t.Fatalf("eliminated %v discard %v counters %d", eliminated, s.Discard, s.Players[0].BonusCounters)
	}
}

// TestOpSacrificeAttachedPawnSharedGolden compares the evidence with golden/op-sacrifice-attached-pawn.json, written
// by UPDATE_GOLDEN=1 bun test impl/ts/test/op-sacrifice-attached-pawn.test.ts.
func TestOpSacrificeAttachedPawnSharedGolden(t *testing.T) {
	gd, s, _, _ := berserkerGame(t)
	before := json.RawMessage(Snapshot(s))
	r := AdvancePhase(s, gd)
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	hazardGolden(t, "op-sacrifice-attached-pawn.json", before, s, r.Events)
}
