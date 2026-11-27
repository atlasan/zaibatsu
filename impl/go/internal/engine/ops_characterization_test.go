package engine

import (
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Characterization of block and card effect dispatch (T-DATA-004, ADR-0027). The table is
// shared literally with impl/ts/test/ops-characterization.test.ts and was recorded on the
// pre-registry switch dispatchers; the registry move must leave every row unchanged.
//
// Fixture: canonical speedrunners data (experimental profile, two players, seed 42), a fresh
// game per row, and the origin block marked as controlled by p1. Block rows author the effect
// into the origin block's slot and call ApplyBlockEffectForTrigger; trigger "" calls
// ApplyBlockEffect directly with the origin block unchanged. Card rows author one synthetic
// on-icebreak card and call ApplyCardEffectsForTrigger. A row expects the resolution kind
// ("" for none), the error substring ("" for success; Go also returns the resolution with
// that error where a resolution is listed, while TS throws), and whether the canonical
// snapshot changed. OPS_CHARACTERIZATION_DUMP=1 logs the observed rows instead of asserting
// them (for a deliberate behaviour change such as T-DATA-009; never in a pure move).
type opCharacterizationRow struct {
	surface    string
	kind       string
	trigger    string
	coord      bool
	player     string
	resolution string
	err        string
	mutates    bool
}

// opCharacterizationEffects holds the authored descriptor for each kind (block and card share one map).
var opCharacterizationEffects = map[string]domain.BlockEffect{
	"all-players":                 {},
	"area-attack":                 {Amount: 1},
	"attack-pawn":                 {Amount: 1, Scope: "adjacent-blocks", Optional: true},
	"collect-block-bonus":         {},
	"controller-core":             {Target: "broadcast"},
	"custom":                      {Text: "characterization"},
	"discard-hands-above-markers": {MarkerThreshold: 5},
	"discard-pawn-attachments":    {Scope: "cybernet"},
	"discard-per-controlled-pawn": {},
	"draw-cards":                  {Amount: 1},
	"gain-bonus":                  {Amount: 1},
	"gain-bonus-all-players":      {Amount: 1},
	"gain-control-card":           {},
	"gain-target-control":         {},
	"modify-ice":                  {},
	"place-block-bonus":           {Amount: 1},
	"place-controlled-pawn":       {Target: "gynoid"},
	"place-neutral-pawn":          {Target: "idoru"},
	"place-pawn":                  {Target: "idoru"},
	"return-control-marker":       {Amount: 1},
	"sacrifice-pawn":              {},
	"sacrifice-per-player":        {Amount: 1, MinimumControlledPawns: 2},
}

var opCharacterizationRows = []opCharacterizationRow{
	{"block", "", "inCybernet", true, "", "", "", false},
	{"block", "", "underControl", true, "", "", "", false},
	{"block", "", "", true, "", "", "", false},
	{"block", "all-players", "inCybernet", true, "", "", "", false},
	{"block", "all-players", "underControl", true, "", "", "", false},
	{"block", "all-players", "", true, "", "", "", false},
	{"block", "area-attack", "inCybernet", true, "", "area-attack", "", true},
	{"block", "area-attack", "underControl", true, "", "area-attack", "", true},
	{"block", "area-attack", "", true, "", "area-attack", "", true},
	{"block", "attack-pawn", "inCybernet", true, "", "pending-block-attack", "targeted block attack requires under-control timing, adjacent scope, optional choice and positive skulls", false},
	{"block", "attack-pawn", "underControl", true, "", "pending-block-attack", "", true},
	{"block", "attack-pawn", "", true, "", "pending-block-attack", "", true},
	{"block", "collect-block-bonus", "inCybernet", true, "", "block-bonus", "block bonus requires placement of one counter and collection on control", false},
	{"block", "collect-block-bonus", "underControl", true, "", "block-bonus", "block bonus requires placement of one counter and collection on control", false},
	{"block", "collect-block-bonus", "", true, "", "block-bonus", "the placed physical block counter is missing", false},
	{"block", "controller-core", "inCybernet", true, "", "controller-core", "", false},
	{"block", "controller-core", "underControl", true, "", "controller-core", "", false},
	{"block", "controller-core", "", true, "", "controller-core", "", false},
	{"block", "custom", "inCybernet", true, "", "", "", false},
	{"block", "custom", "underControl", true, "", "", "", false},
	{"block", "custom", "", true, "", "", "", false},
	{"block", "discard-hands-above-markers", "inCybernet", true, "", "marker-hand-discard", "marker hand discard requires under-control timing and a positive exclusive threshold without other costs/targets", false},
	{"block", "discard-hands-above-markers", "underControl", true, "", "marker-hand-discard", "", false},
	{"block", "discard-hands-above-markers", "", true, "", "marker-hand-discard", "marker hand discard requires the source descriptor", false},
	{"block", "discard-pawn-attachments", "inCybernet", true, "", "pending-block-detach", "pawn detachment requires mandatory under-control timing and Cybernet scope without extra costs or targets", false},
	{"block", "discard-pawn-attachments", "underControl", true, "", "pending-block-detach", "", true},
	{"block", "discard-pawn-attachments", "", true, "", "pending-block-detach", "pawn detachment source is unavailable", false},
	{"block", "discard-per-controlled-pawn", "inCybernet", true, "", "pending-discard", "", true},
	{"block", "discard-per-controlled-pawn", "underControl", true, "", "pending-discard", "", true},
	{"block", "discard-per-controlled-pawn", "", true, "", "pending-discard", "", true},
	{"block", "gain-bonus-all-players", "inCybernet", true, "", "gain-bonus-all-players", "", true},
	{"block", "gain-bonus-all-players", "underControl", true, "", "gain-bonus-all-players", "", true},
	{"block", "gain-bonus-all-players", "", true, "", "gain-bonus-all-players", "", true},
	{"block", "gain-control-card", "inCybernet", true, "", "", "", false},
	{"block", "gain-control-card", "underControl", true, "", "", "", false},
	{"block", "gain-control-card", "", true, "", "", "", false},
	{"block", "modify-ice", "inCybernet", true, "", "", "", false},
	{"block", "modify-ice", "underControl", true, "", "", "", false},
	{"block", "modify-ice", "", true, "", "", "", false},
	{"block", "place-block-bonus", "inCybernet", true, "", "block-bonus", "block bonus requires placement of one counter and collection on control", false},
	{"block", "place-block-bonus", "underControl", true, "", "block-bonus", "block bonus requires placement of one counter and collection on control", false},
	{"block", "place-block-bonus", "", true, "", "block-bonus", "no block counter placement effect", false},
	// Known message divergence (T-DATA-016): Go reports its second guard, TS its combined first guard; both end "matching physical pawn/card".
	{"block", "place-controlled-pawn", "inCybernet", true, "", "place-pawn", "matching physical pawn/card", false},
	{"block", "place-controlled-pawn", "underControl", true, "", "place-pawn", "matching physical pawn/card", false},
	{"block", "place-controlled-pawn", "", true, "", "place-pawn", "matching physical pawn/card", false},
	{"block", "place-neutral-pawn", "inCybernet", true, "", "", "neutral placement requires one matching printed pawn space and a known pawn", false},
	{"block", "place-neutral-pawn", "underControl", true, "", "", "neutral placement requires one matching printed pawn space and a known pawn", false},
	{"block", "place-neutral-pawn", "", true, "", "", "neutral placement requires one matching printed pawn space and a known pawn", false},
	{"block", "place-pawn", "inCybernet", true, "", "place-pawn", "", true},
	{"block", "place-pawn", "underControl", true, "", "place-pawn", "", true},
	{"block", "place-pawn", "", true, "", "place-pawn", "", true},
	{"block", "return-control-marker", "inCybernet", true, "", "", "Cybernet marker removal is unresolved; Hacktivism remains provisional", false},
	{"block", "return-control-marker", "underControl", true, "", "", "Cybernet marker removal is unresolved; Hacktivism remains provisional", false},
	{"block", "return-control-marker", "", true, "", "", "Cybernet marker removal is unresolved; Hacktivism remains provisional", false},
	{"block", "sacrifice-per-player", "inCybernet", true, "", "pending-sacrifice", "", false},
	{"block", "sacrifice-per-player", "underControl", true, "", "", "unsupported per-player sacrifice descriptor", false},
	{"block", "sacrifice-per-player", "", true, "", "pending-sacrifice", "", false},
	{"card", "all-players", "on-icebreak", false, "p1", "", "", false},
	{"card", "all-players", "on-icebreak", true, "p1", "", "", false},
	{"card", "area-attack", "on-icebreak", false, "p1", "", "", false},
	{"card", "area-attack", "on-icebreak", true, "p1", "", "", false},
	{"card", "custom", "on-icebreak", false, "p1", "", "", false},
	{"card", "custom", "on-icebreak", true, "p1", "", "", false},
	{"card", "draw-cards", "on-icebreak", false, "p1", "", "", false},
	{"card", "draw-cards", "on-icebreak", true, "p1", "", "", false},
	{"card", "gain-bonus", "on-icebreak", false, "p1", "gain-bonus", "", true},
	{"card", "gain-bonus", "on-icebreak", true, "p1", "gain-bonus", "", true},
	{"card", "gain-control-card", "on-icebreak", false, "p1", "", "", false},
	{"card", "gain-control-card", "on-icebreak", true, "p1", "", "", false},
	{"card", "gain-target-control", "on-icebreak", false, "p1", "", "", false},
	{"card", "gain-target-control", "on-icebreak", true, "p1", "", "", false},
	{"card", "modify-ice", "on-icebreak", false, "p1", "", "", false},
	{"card", "modify-ice", "on-icebreak", true, "p1", "", "", false},
	{"card", "place-pawn", "on-icebreak", false, "p1", "", "", false},
	{"card", "place-pawn", "on-icebreak", true, "p1", "place-pawn", "", true},
	{"card", "sacrifice-pawn", "on-icebreak", false, "p1", "", "", false},
	{"card", "sacrifice-pawn", "on-icebreak", true, "p1", "", "", false},
	{"card", "gain-bonus", "on-icebreak", true, "", "", "", false},
	{"card", "place-pawn", "on-icebreak", true, "", "", "", false},
}

func opCharacterizationGame(t *testing.T) (*domain.GameState, *domain.GameData, domain.Coord) {
	t.Helper()
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	s, err := NewGame(Config{Data: gd, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42})
	if err != nil {
		t.Fatal(err)
	}
	origin := domain.Coord{}
	placed := s.Cybernet.At(origin)
	if placed == nil {
		t.Fatal("characterization fixture needs a block at the origin")
	}
	placed.OwnerID = "p1"
	cloned := *gd
	cloned.Blocks = append([]domain.Block{}, gd.Blocks...)
	cloned.Cards = append([]domain.ActionCard{}, gd.Cards...)
	return s, &cloned, origin
}

func runOpCharacterization(t *testing.T, row opCharacterizationRow) (resolution string, errText string, mutates bool) {
	t.Helper()
	s, gd, origin := opCharacterizationGame(t)
	var res *EffectResolution
	var err error
	before := Snapshot(s)
	switch row.surface {
	case "block":
		effect := opCharacterizationEffects[row.kind]
		if row.kind == "" {
			effect = domain.BlockEffect{ID: "sp-characterization"}
		} else {
			effect.Kind = row.kind
		}
		if row.trigger == "" {
			res, err = ApplyBlockEffect(s, gd, origin, &effect)
			break
		}
		block, _ := gd.BlockByID(s.Cybernet.At(origin).BlockID)
		block.Effects = domain.BlockEffects{}
		if row.trigger == string(BlockEffectInCybernet) {
			block.Effects.InCybernet = &effect
		} else {
			block.Effects.UnderControl = &effect
		}
		res, err = ApplyBlockEffectForTrigger(s, gd, origin, BlockEffectTrigger(row.trigger))
	case "card":
		authored := opCharacterizationEffects[row.kind]
		gd.Cards = append(gd.Cards, domain.ActionCard{ID: "characterization", Effects: []domain.CardEffect{{Kind: row.kind, Amount: authored.Amount, Target: authored.Target, Text: authored.Text, Trigger: row.trigger}}})
		var coord *domain.Coord
		if row.coord {
			coord = &origin
		}
		var out []*EffectResolution
		out, err = ApplyCardEffectsForTrigger(s, gd, row.player, "characterization", row.trigger, coord)
		if len(out) > 0 {
			res = out[0]
		}
	default:
		t.Fatalf("unknown surface %q", row.surface)
	}
	if res != nil {
		resolution = res.Kind
	}
	if err != nil {
		errText = err.Error()
	}
	return resolution, errText, Snapshot(s) != before
}

func TestOpDispatchCharacterization(t *testing.T) {
	if os.Getenv("OPS_CHARACTERIZATION_DUMP") == "1" {
		var b strings.Builder
		for _, row := range opCharacterizationRows {
			res, errText, mutates := runOpCharacterization(t, row)
			fmt.Fprintf(&b, "%q %q %q %v %q -> %q %q %v\n", row.surface, row.kind, row.trigger, row.coord, row.player, res, errText, mutates)
		}
		t.Log("\n" + b.String())
		return
	}
	for _, row := range opCharacterizationRows {
		name := fmt.Sprintf("%s/%s@%s coord=%v player=%q", row.surface, row.kind, row.trigger, row.coord, row.player)
		res, errText, mutates := runOpCharacterization(t, row)
		if row.err == "" && errText != "" || row.err != "" && !strings.Contains(errText, row.err) {
			t.Errorf("%s: error %q, want %q", name, errText, row.err)
		}
		if res != row.resolution {
			t.Errorf("%s: resolution %q, want %q", name, res, row.resolution)
		}
		if mutates != row.mutates {
			t.Errorf("%s: snapshot changed %v, want %v", name, mutates, row.mutates)
		}
	}
}

// TestReservedOpKindsStayInert pins the legacy default branch for every reserved catalog binding:
// no resolution, no error and no state change. T-DATA-009 turns these into construction and
// dispatch errors (TestReservedOpKindsFailClosed).
func TestReservedOpKindsStayInert(t *testing.T) {
	cat, _ := readOpCatalog(t)
	count := 0
	for _, b := range cat.Bindings {
		if b.Disposition != "reserved" {
			continue
		}
		for _, trigger := range b.Triggers {
			count++
			row := opCharacterizationRow{surface: b.Surface, kind: b.Kind, trigger: trigger, coord: true, player: "p1"}
			if b.Surface == "card" {
				row.trigger = "on-icebreak"
			}
			if res, errText, mutates := runOpCharacterization(t, row); res != "" || errText != "" || mutates {
				t.Errorf("reserved %s/%s@%s: resolution %q, error %q, snapshot changed %v", b.Surface, b.Kind, trigger, res, errText, mutates)
			}
		}
	}
	if count == 0 {
		t.Fatal("spec/engine/ops.json lists no reserved bindings")
	}
}
