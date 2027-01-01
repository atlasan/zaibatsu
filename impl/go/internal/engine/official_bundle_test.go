package engine

import (
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// ADR-0044. Mirrors impl/ts/test/official-bundle.test.ts.

// TestOfficialBundleIsThePrintedInventory checks that the official mode starts from exactly the printed components:
// 24 blocks (23 and the Central Core), 54 action cards, 16 pawns and 18 control cards, with no pilot record.
func TestOfficialBundleIsThePrintedInventory(t *testing.T) {
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	bundle, err := OfficialBundle(gd)
	if err != nil {
		t.Fatal(err)
	}
	copies := 0
	for _, c := range bundle.Cards {
		copies += max(c.Copies, 1)
		if c.Provisional || len(c.AssetRefs) == 0 {
			t.Fatalf("card %s", c.ID)
		}
	}
	for _, b := range bundle.Blocks {
		if b.Provisional || len(b.AssetRefs) == 0 {
			t.Fatalf("block %s", b.ID)
		}
	}
	for _, p := range bundle.Pawns {
		if p.Provisional {
			t.Fatalf("pawn %s", p.ID)
		}
	}
	if len(bundle.Blocks) != 24 || copies != 54 || len(bundle.Pawns) != 16 || len(bundle.ControlCards) != 18 {
		t.Fatalf("blocks %d cards %d pawns %d control %d", len(bundle.Blocks), copies, len(bundle.Pawns), len(bundle.ControlCards))
	}
	if len(gd.Blocks) == len(bundle.Blocks) || len(gd.Cards) == len(bundle.Cards) || len(gd.Pawns) == len(bundle.Pawns) {
		t.Fatal("the caller's pilot records were removed from its own data")
	}
	for n, markers := range map[int]int{2: 10, 3: 8, 4: 6} {
		s, err := NewGame(Config{Data: gd, PlayerNames: []string{"A", "B", "C", "D"}[:n], Seed: 42, RollStartingPlayer: true})
		if err != nil {
			t.Fatal(n, err)
		}
		dealt := len(s.Deck)
		for _, p := range s.Players {
			dealt += len(p.Hand)
			if p.ControlMarkersTotal != markers {
				t.Fatalf("%d players: %d markers", n, p.ControlMarkersTotal)
			}
		}
		if dealt != 54 || len(s.BlockPile) != 23 || slices.ContainsFunc(s.Deck, func(id string) bool { return id == "move-1" }) {
			t.Fatalf("%d players: %d cards, %d blocks", n, dealt, len(s.BlockPile))
		}
	}
}

// TestOfficialBundleRefusesUnacceptedPrintedContent keeps the official gate: a printed record still provisional, or a
// provisional control card, refuses the match instead of being dropped.
func TestOfficialBundleRefusesUnacceptedPrintedContent(t *testing.T) {
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	refuse := func(label string, edit func(*domain.GameData)) {
		clone := *gd
		clone.Blocks, clone.Cards, clone.ControlCards = slices.Clone(gd.Blocks), slices.Clone(gd.Cards), slices.Clone(gd.ControlCards)
		edit(&clone)
		if _, err := OfficialBundle(&clone); err == nil || !strings.Contains(err.Error(), "official mode requires non-provisional content") {
			t.Fatalf("%s: %v", label, err)
		}
	}
	refuse("printed card", func(d *domain.GameData) {
		d.Cards[slices.IndexFunc(d.Cards, func(c domain.ActionCard) bool { return len(c.AssetRefs) > 0 })].Provisional = true
	})
	refuse("control card", func(d *domain.GameData) { d.ControlCards[0].Provisional = true })
}

// TestShadowraidersBundleIsThePrintedInventory checks that the Shadowraiders mode starts from exactly its printed
// components: 24 blocks, 54 action cards, 16 pawns, 18 control cards and 13 kinds of threat.
func TestShadowraidersBundleIsThePrintedInventory(t *testing.T) {
	gd, err := data.LoadDefault("shadowraiders")
	if err != nil {
		t.Fatal(err)
	}
	bundle, err := OfficialBundle(gd)
	if err != nil {
		t.Fatal(err)
	}
	copies := 0
	for _, c := range bundle.Cards {
		copies += max(c.Copies, 1)
		if c.Provisional || len(c.AssetRefs) == 0 {
			t.Fatalf("card %s", c.ID)
		}
	}
	for _, b := range bundle.Blocks {
		if b.Provisional || len(b.AssetRefs) == 0 {
			t.Fatalf("block %s", b.ID)
		}
	}
	for _, p := range bundle.Pawns {
		if p.Provisional || len(p.AssetRefs) == 0 {
			t.Fatalf("pawn %s", p.ID)
		}
	}
	if got := []int{len(bundle.Blocks), copies, len(bundle.Pawns), len(bundle.ControlCards), len(bundle.Threats)}; !slices.Equal(got, []int{24, 54, 16, 18, 13}) {
		t.Fatalf("inventory %v", got)
	}
	for n := 2; n <= 4; n++ {
		s, err := NewGame(Config{Data: gd, PlayerNames: []string{"A", "B", "C", "D"}[:n], Seed: 42, RollStartingPlayer: true})
		if err != nil {
			t.Fatal(err)
		}
		cards := len(s.Deck)
		for _, p := range s.Players {
			cards += len(p.Hand)
			if p.ControlMarkersTotal != 8 {
				t.Fatalf("%d players: %d markers", n, p.ControlMarkersTotal)
			}
		}
		if cards != 54 {
			t.Fatalf("%d players: %d cards", n, cards)
		}
	}
}
