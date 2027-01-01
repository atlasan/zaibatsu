package engine

import (
	"encoding/json"
	"slices"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Deja Vu (SR-CARD-031). Mirrors impl/ts/test/op-activate-block-effect.test.ts.

// TestOpActivateBlockEffectCatalogVectors runs this op's spec/engine/ops.json vectors.
func TestOpActivateBlockEffectCatalogVectors(t *testing.T) { runOpVectors(t, "activate-block-effect") }

// dejaVu gives player 1's pawn Deja Vu on the Central Core, whose in-Cybernet effect is replaced by effect.
func dejaVu(t *testing.T, effect domain.BlockEffect) (*domain.GameData, *domain.GameState) {
	t.Helper()
	gd, s := hazardGame(t)
	hazardDeckTake(t, s, "deja-vu")
	s.Cybernet.PawnByID(s.Players[0].PawnID).Attachments = []domain.Attachment{{CardID: "deja-vu", Slot: "add-on"}}
	for i := range gd.Blocks {
		if gd.Blocks[i].IsCentralCore {
			gd.Blocks[i].Effects = domain.BlockEffects{InCybernet: &effect}
		}
	}
	for i := range s.Players {
		s.Players[i].BonusCounters = 0
	}
	return gd, s
}

func TestOpActivateBlockEffectDejaVuActivatesItsBlock(t *testing.T) {
	gd, s := dejaVu(t, domain.BlockEffect{Kind: "gain-bonus-all-players", Amount: 1})
	card := cardByID(gd, "deja-vu")
	if card == nil || card.Type != "add-on" || card.Copies != 1 || card.Movement != 3 || card.Attach == nil || len(card.Attach.PhaseEffects) != 1 || card.Attach.PhaseEffects[0].Kind != "activate-block-effect" || card.Attach.PhaseEffects[0].Trigger != "begin-turn" || !slices.Equal(card.AssetRefs, []string{"sp-en-action-cards-p05-c03"}) {
		t.Fatalf("record %+v", card)
	}
	if r := AdvancePhase(s, gd); !r.Accepted {
		t.Fatal(r.Error)
	}
	if !slices.Equal(s.Discard, []string{"deja-vu"}) || len(s.Cybernet.PawnByID(s.Players[0].PawnID).Attachments) != 0 || s.Players[0].BonusCounters != 1 || s.Players[1].BonusCounters != 1 || s.Phase != domain.PhaseAction {
		t.Fatalf("discard %v bonus %d/%d phase %s", s.Discard, s.Players[0].BonusCounters, s.Players[1].BonusCounters, s.Phase)
	}
}

func TestOpActivateBlockEffectDecisionsPauseThePhase(t *testing.T) {
	gd, s := dejaVu(t, domain.BlockEffect{Kind: "discard-per-controlled-pawn"})
	if r := AdvancePhase(s, gd); !r.Accepted {
		t.Fatal(r.Error)
	}
	if !slices.Equal(s.Discard, []string{"deja-vu"}) || s.PendingBlockDiscards == nil || s.Phase != domain.PhaseBeginning || s.PendingPhase != "beginning" {
		t.Fatal("the block discards did not pause the phase")
	}
	// Each player answers their own discard with the first cards of their hand.
	for _, d := range slices.Clone(s.PendingBlockDiscards.Decisions) {
		hand := s.PlayerByID(d.PlayerID).Hand
		answer := Action{Type: ActResolveChoice, PlayerID: d.PlayerID, ChoiceID: d.ID, OptionID: "discard", CardIDs: slices.Clone(hand[:min(d.Amount, len(hand))])}
		if r := ApplyWithEvents(s, gd, answer); !r.Accepted {
			t.Fatal(r.Error)
		}
	}
	if s.PendingBlockDiscards != nil || s.PendingPhase != "" || s.Phase != domain.PhaseAction {
		t.Fatal("the phase did not resume")
	}
}

// ADR-0045: on an Arms Industry-style block whose single counter was already placed, Deja Vu is discarded and
// adds nothing, so the beginning phase is never stuck; a block still without its counter receives it.
func TestOpActivateBlockEffectDejaVuOnASpentBlockCounter(t *testing.T) {
	for _, placed := range []bool{true, false} {
		gd, s := dejaVu(t, domain.BlockEffect{Kind: "place-block-bonus", Amount: 1})
		var core *domain.PlacedBlock
		for i := range gd.Blocks {
			if gd.Blocks[i].IsCentralCore {
				gd.Blocks[i].Effects.UnderControl = &domain.BlockEffect{Kind: "collect-block-bonus"}
				core = s.Cybernet.At(domain.Coord{})
			}
		}
		if placed {
			core.BonusCounter = &domain.BlockBonusCounter{}
		}
		r := AdvancePhase(s, gd)
		if !r.Accepted {
			t.Fatal(placed, r.Error)
		}
		got := slices.ContainsFunc(r.Events, func(e EngineEvent) bool { return e.Type == EventBonusCounterPlaced })
		if !slices.Equal(s.Discard, []string{"deja-vu"}) || core.BonusCounter == nil || got == placed || s.Phase != domain.PhaseAction {
			t.Fatalf("placed %v: discard %v counter %+v placement event %v phase %s", placed, s.Discard, core.BonusCounter, got, s.Phase)
		}
	}
}

func TestOpActivateBlockEffectDejaVuOnASpentPawn(t *testing.T) {
	gd, s := dejaVu(t, domain.BlockEffect{Kind: "place-neutral-pawn", Target: "idoru"})
	s.Reserve = slices.DeleteFunc(s.Reserve, func(id string) bool { return id == "idoru" })
	if r := AdvancePhase(s, gd); !r.Accepted {
		t.Fatal(r.Error)
	}
	if !slices.Equal(s.Discard, []string{"deja-vu"}) || s.Cybernet.PawnByID("idoru") != nil || s.Phase != domain.PhaseAction {
		t.Fatalf("discard %v phase %s", s.Discard, s.Phase)
	}
}

// TestOpActivateBlockEffectSharedGolden compares the evidence with golden/op-activate-block-effect.json, written by
// UPDATE_GOLDEN=1 bun test impl/ts/test/op-activate-block-effect.test.ts.
func TestOpActivateBlockEffectSharedGolden(t *testing.T) {
	gd, s := dejaVu(t, domain.BlockEffect{Kind: "gain-bonus-all-players", Amount: 1})
	before := json.RawMessage(Snapshot(s))
	r := AdvancePhase(s, gd)
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	hazardGolden(t, "op-activate-block-effect.json", before, s, r.Events)
}
