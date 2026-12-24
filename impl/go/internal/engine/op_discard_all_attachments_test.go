package engine

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Zero-Day Attack (SR-CARD-022). Mirrors impl/ts/test/op-discard-all-attachments.test.ts.

// TestOpDiscardAllAttachmentsCatalogVectors runs this op's spec/engine/ops.json vectors.
func TestOpDiscardAllAttachmentsCatalogVectors(t *testing.T) {
	runOpVectors(t, "discard-all-attachments")
}

// zeroDay: player 1's pawn carries Zero-Day Attack and Phase-Loop; player 2's pawn carries Hyper; each paid one counter.
func zeroDay(t *testing.T) (*domain.GameData, *domain.GameState) {
	t.Helper()
	gd, s := hazardGame(t)
	for _, id := range []string{"zero-day-attack", "phase-loop", "hyper-accelerator"} {
		hazardDeckTake(t, s, id)
	}
	s.Cybernet.PawnByID(s.Players[0].PawnID).Attachments = []domain.Attachment{{CardID: "zero-day-attack", Slot: "add-on", BonusPaid: 1}, {CardID: "phase-loop", Slot: "gadget", BonusPaid: 1}}
	s.Cybernet.PawnByID(s.Players[1].PawnID).Attachments = []domain.Attachment{{CardID: "hyper-accelerator", Slot: "add-on", BonusPaid: 1}}
	for i := range s.Players {
		s.Players[i].BonusCounters = 0
	}
	return gd, s
}

func TestOpDiscardAllAttachmentsZeroDayStripsEveryPawn(t *testing.T) {
	gd, s := zeroDay(t)
	card := cardByID(gd, "zero-day-attack")
	if card.Type != "add-on" || !reflect.DeepEqual(card.Class, []string{"hazard"}) || card.Copies != 1 || card.Movement != 3 || !reflect.DeepEqual(card.Activates, []string{"delete"}) || card.Attach.Slot != "add-on" || card.Attach.Cost != 1 || !reflect.DeepEqual(card.Attach.PhaseEffects, []domain.PhaseEffect{{Trigger: "begin-turn", Kind: "discard-all-attachments"}}) || !reflect.DeepEqual(card.AssetRefs, []string{"sp-en-action-cards-p05-c02"}) {
		t.Fatalf("record = %+v", *card)
	}
	if r := AdvancePhase(s, gd); !r.Accepted {
		t.Fatal(r.Error)
	}
	for _, p := range s.Cybernet.Pawns {
		if len(p.Attachments) != 0 {
			t.Fatalf("%s still holds %+v", p.PawnID, p.Attachments)
		}
	}
	if want := []string{"zero-day-attack", "phase-loop", "hyper-accelerator"}; !reflect.DeepEqual(s.Discard, want) {
		t.Fatalf("discard %v", s.Discard)
	}
	if s.Players[0].BonusCounters != 2 || s.Players[1].BonusCounters != 1 || s.Phase != domain.PhaseAction {
		t.Fatalf("counters %d %d phase %s", s.Players[0].BonusCounters, s.Players[1].BonusCounters, s.Phase)
	}
}

// TestOpDiscardAllAttachmentsSharedGolden compares the evidence with golden/op-discard-all-attachments.json, written
// by UPDATE_GOLDEN=1 bun test impl/ts/test/op-discard-all-attachments.test.ts.
func TestOpDiscardAllAttachmentsSharedGolden(t *testing.T) {
	gd, s := zeroDay(t)
	before := json.RawMessage(Snapshot(s))
	r := AdvancePhase(s, gd)
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	hazardGolden(t, "op-discard-all-attachments.json", before, s, r.Events)
}
