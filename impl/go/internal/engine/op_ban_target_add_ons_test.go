package engine

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Spammer (SR-CARD-016, ADR-0032). Mirrors impl/ts/test/op-ban-target-add-ons.test.ts.

// TestOpBanTargetAddOnsCatalogVectors runs this op's spec/engine/ops.json vectors.
func TestOpBanTargetAddOnsCatalogVectors(t *testing.T) { runOpVectors(t, "ban-target-add-ons") }

// spammerGame: player 1 holds Spammer; player 2's pawn, in the same block, wears Combat Armour (three counters paid).
func spammerGame(t *testing.T) (*domain.GameData, *domain.GameState, string, string) {
	t.Helper()
	gd, s := hazardGame(t)
	s.Phase = domain.PhaseAction
	for _, id := range []string{"spammer", "combat-armour", "selective-disclosure"} {
		hazardDeckTake(t, s, id)
	}
	s.Players[0].Hand = append(s.Players[0].Hand, "spammer")
	s.Players[1].Hand = append(s.Players[1].Hand, "selective-disclosure")
	actor, target := s.Players[0].PawnID, s.Players[1].PawnID
	s.Cybernet.PawnByID(target).Attachments = []domain.Attachment{{CardID: "combat-armour", Slot: "armor", SlotRef: "pawn:armor", BonusPaid: 3}}
	for i := range s.Players {
		s.Players[i].BonusCounters = 0
	}
	return gd, s, actor, target
}

func TestOpBanTargetAddOnsSpammerDiscardsAllThenBans(t *testing.T) {
	gd, s, actor, target := spammerGame(t)
	card := cardByID(gd, "spammer")
	if card == nil || card.Type != "add-on" || !slices.Equal(card.Class, []string{"malware"}) || card.Movement != 1 || card.Attach.As != "enemy" || card.Attach.Slot != "add-on" || len(card.Effects) != 1 || card.Effects[0].Kind != "ban-target-add-ons" || !slices.Equal(card.AssetRefs, []string{"sp-en-action-cards-p02-c07"}) {
		t.Fatalf("record %+v", card)
	}
	if r := ApplyWithEvents(s, gd, Action{Type: ActAttachEnemy, PawnID: actor, TargetID: target, CardID: "spammer"}); !r.Accepted {
		t.Fatal(r.Error)
	}
	pawn := s.Cybernet.PawnByID(target)
	discard := slices.Sorted(slices.Values(s.Discard))
	if len(pawn.Attachments) != 0 || !pawn.AddOnsBanned || !slices.Equal(discard, []string{"combat-armour", "spammer"}) || s.Players[1].BonusCounters != 3 {
		t.Fatalf("attachments %v banned %v discard %v bonus %d", pawn.Attachments, pawn.AddOnsBanned, discard, s.Players[1].BonusCounters)
	}
	var snap struct {
		Pawns []struct {
			PawnID       string `json:"pawnId"`
			AddOnsBanned bool   `json:"addOnsBanned"`
		} `json:"pawns"`
	}
	if err := json.Unmarshal([]byte(Snapshot(s)), &snap); err != nil {
		t.Fatal(err)
	}
	if !slices.ContainsFunc(snap.Pawns, func(p struct {
		PawnID       string `json:"pawnId"`
		AddOnsBanned bool   `json:"addOnsBanned"`
	}) bool {
		return p.PawnID == target && p.AddOnsBanned
	}) {
		t.Fatal("snapshot lacks the ban")
	}
}

func TestOpBanTargetAddOnsBannedPawnRefusesAddOns(t *testing.T) {
	gd, s, actor, target := spammerGame(t)
	if r := ApplyWithEvents(s, gd, Action{Type: ActAttachEnemy, PawnID: actor, TargetID: target, CardID: "spammer"}); !r.Accepted {
		t.Fatal(r.Error)
	}
	s.CurrentPlayer = 1
	s.Discard = slices.DeleteFunc(s.Discard, func(id string) bool { return id == "combat-armour" })
	s.Players[1].Hand = append(s.Players[1].Hand, "combat-armour")
	before := Snapshot(s)
	refused := ApplyWithEvents(s, gd, Action{Type: ActAttachPawn, TargetID: target, CardID: "selective-disclosure"})
	if refused.Accepted || !strings.Contains(refused.Error, "can no longer attach Add-on cards") || Snapshot(s) != before {
		t.Fatal("banned Add-on accepted", refused)
	}
	if r := ApplyWithEvents(s, gd, Action{Type: ActAttachPawn, TargetID: target, CardID: "combat-armour"}); !r.Accepted {
		t.Fatal(r.Error)
	}
	if atts := s.Cybernet.PawnByID(target).Attachments; len(atts) != 1 || atts[0].CardID != "combat-armour" {
		t.Fatalf("attachments %v", atts)
	}
}
