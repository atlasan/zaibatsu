package engine

import (
	"reflect"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// homebrewRecordIDs lists the neon-heist-* records of gd's play collections (T-DATA-042). Modes is not one: it
// lists every mode available in the loaded closure (D11), so a neon-heist root still offers neon-heist-run.
func homebrewRecordIDs(gd *domain.GameData) []string {
	ids := []string{}
	add := func(id string) {
		if strings.HasPrefix(id, "neon-heist-") {
			ids = append(ids, id)
		}
	}
	for _, b := range gd.Blocks {
		add(b.ID)
	}
	for _, p := range gd.Pawns {
		add(p.ID)
	}
	for _, c := range gd.Cards {
		add(c.ID)
	}
	for _, c := range gd.ControlCards {
		add(c.ID)
	}
	return ids
}

// TestHomebrewPackLoadsWithoutEngineChanges is the Phase 6 proof (T-DATA-042): the homebrew pack
// spec/data/neon-heist, built only with the Phase 3 tools, loads and plays with no engine, loader or tool change.
// Its mode neon-heist-run plays [speedrunners, neon-heist]: the 21 Speedrunners blocks plus the extend
// neon-heist-data-vault (owned by neon-heist), and the Speedrunners cards plus neon-heist-payday, whose
// {use: neon-heist-payout} reference expands to the implemented gain-bonus card op. Official play never sees the
// pack (ADR-0028 D3). Loads the canonical data. Mirrors impl/ts/test/homebrew-pack.test.ts.
func TestHomebrewPackLoadsWithoutEngineChanges(t *testing.T) {
	gd, err := data.LoadMode("neon-heist", "neon-heist-run")
	if err != nil {
		t.Fatal(err)
	}
	if gd.Mode.ID != "neon-heist-run" || len(gd.Blocks) != 22 {
		t.Fatalf("neon-heist-run loaded mode %s with %d blocks, want neon-heist-run with 22", gd.Mode.ID, len(gd.Blocks))
	}
	var vault *domain.Block
	for i := range gd.Blocks {
		if gd.Blocks[i].ID == "neon-heist-data-vault" {
			vault = &gd.Blocks[i]
		}
	}
	if vault == nil || vault.Name != "Neon Heist Data Vault" || vault.Expansion != "neon-heist" || !vault.Provisional || len(vault.AssetRefs) != 0 {
		t.Fatalf("neon-heist-data-vault = %+v", vault)
	}
	var payday *domain.ActionCard
	for i := range gd.Cards {
		if gd.Cards[i].ID == "neon-heist-payday" {
			payday = &gd.Cards[i]
		}
	}
	if payday == nil || !payday.Provisional {
		t.Fatalf("neon-heist-payday = %+v", payday)
	}
	if want := []domain.CardEffect{{Kind: "gain-bonus", Amount: 2}}; !reflect.DeepEqual(payday.Effects, want) {
		t.Fatalf("neon-heist-payday effects = %+v, want %+v", payday.Effects, want)
	}
	if def, err := data.LoadDefault("neon-heist"); err != nil || def.Mode.ID != "neon-heist-run" {
		t.Fatalf("LoadDefault(neon-heist) mode = %v, %v; want neon-heist-run", def, err)
	}

	// NewGame accepts it under AllowProvisional (the experimental profile). The mode being provisional is not
	// enough: strict construction rejects any mode that plays the canonical Speedrunners blocks, as it rejects
	// speedrunners-quick-match, through the block placement effect check.
	if _, err := NewGame(Config{Data: gd, PlayerNames: []string{"Ana", "Bo"}, Seed: 1}); err == nil || !strings.Contains(err.Error(), "unsupported block placement effects in official content") {
		t.Fatalf("strict NewGame(neon-heist-run) = %v, want the block placement effect rejection", err)
	}
	s, err := NewGame(Config{Data: gd, PlayerNames: []string{"Ana", "Bo"}, Seed: 1, AllowProvisional: true})
	if err != nil {
		t.Fatalf("NewGame(neon-heist-run) = %v", err)
	}
	// The card's expanded effect (default trigger on-play) resolves through the existing gain-bonus op: two
	// counters from the reserve.
	player := s.Players[0]
	before := player.BonusCounters
	got, err := ApplyCardEffectsForTrigger(s, gd, player.ID, "neon-heist-payday", "on-play", nil)
	if err != nil {
		t.Fatal(err)
	}
	if want := []*EffectResolution{{Kind: "gain-bonus", PlayerID: player.ID, Amount: 2}}; !reflect.DeepEqual(got, want) || s.Players[0].BonusCounters != before+2 {
		t.Fatalf("payday resolved %+v (bonus %d -> %d), want %+v and +2", got, before, s.Players[0].BonusCounters, want)
	}

	// Official play never sees the homebrew pack, even when it is the load root (ADR-0028 D3).
	for _, c := range []struct {
		name string
		load func() (*domain.GameData, error)
	}{
		{"LoadDefault(speedrunners)", func() (*domain.GameData, error) { return data.LoadDefault("speedrunners") }},
		{"LoadMode(neon-heist, speedrunners-quick-match)", func() (*domain.GameData, error) {
			return data.LoadMode("neon-heist", "speedrunners-quick-match")
		}},
	} {
		official, err := c.load()
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if ids := homebrewRecordIDs(official); len(ids) != 0 || len(official.Blocks) != 21 || strings.HasPrefix(official.Mode.ID, "neon-heist-") {
			t.Fatalf("%s: mode %s, %d blocks, homebrew records %v", c.name, official.Mode.ID, len(official.Blocks), ids)
		}
	}
}
