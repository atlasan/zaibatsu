package engine

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Characterization of block and card effect dispatch (T-DATA-004, ADR-0027). The table is
// shared literally with impl/ts/test/ops-characterization.test.ts and was recorded on the
// pre-registry switch dispatchers; the registry move left every row unchanged. T-DATA-009 then
// deliberately flipped the reserved-kind rows from inert to "unsupported <surface> effect" errors.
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
	{"block", "all-players", "inCybernet", true, "", "", "unsupported block effect \"all-players\"", false},
	{"block", "all-players", "underControl", true, "", "", "unsupported block effect \"all-players\"", false},
	{"block", "all-players", "", true, "", "", "unsupported block effect \"all-players\"", false},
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
	{"block", "custom", "inCybernet", true, "", "", "unsupported block effect \"custom\"", false},
	{"block", "custom", "underControl", true, "", "", "unsupported block effect \"custom\"", false},
	{"block", "custom", "", true, "", "", "unsupported block effect \"custom\"", false},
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
	{"block", "gain-control-card", "inCybernet", true, "", "", "a block control card requires exactly one physical card for the block", false},
	{"block", "gain-control-card", "underControl", true, "", "", "a block control card requires exactly one physical card for the block", false},
	{"block", "gain-control-card", "", true, "", "", "a block control card requires exactly one physical card for the block", false},
	{"block", "modify-ice", "inCybernet", true, "", "", "unsupported block effect \"modify-ice\"", false},
	{"block", "modify-ice", "underControl", true, "", "", "unsupported block effect \"modify-ice\"", false},
	{"block", "modify-ice", "", true, "", "", "unsupported block effect \"modify-ice\"", false},
	{"block", "place-block-bonus", "inCybernet", true, "", "block-bonus", "block bonus requires placement of one counter and collection on control", false},
	{"block", "place-block-bonus", "underControl", true, "", "block-bonus", "block bonus requires placement of one counter and collection on control", false},
	{"block", "place-block-bonus", "", true, "", "block-bonus", "no block counter placement effect", false},
	// Guard messages are shared (T-DATA-016): both mirrors end "matching physical pawn/card".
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
	{"card", "all-players", "on-icebreak", false, "p1", "", "unsupported card effect \"all-players\"", false},
	{"card", "all-players", "on-icebreak", true, "p1", "", "unsupported card effect \"all-players\"", false},
	{"card", "area-attack", "on-icebreak", false, "p1", "", "unsupported card effect \"area-attack\"", false},
	{"card", "area-attack", "on-icebreak", true, "p1", "", "unsupported card effect \"area-attack\"", false},
	{"card", "custom", "on-icebreak", false, "p1", "", "unsupported card effect \"custom\"", false},
	{"card", "custom", "on-icebreak", true, "p1", "", "unsupported card effect \"custom\"", false},
	{"card", "draw-cards", "on-icebreak", false, "p1", "", "unsupported card effect \"draw-cards\"", false},
	{"card", "draw-cards", "on-icebreak", true, "p1", "", "unsupported card effect \"draw-cards\"", false},
	{"card", "gain-bonus", "on-icebreak", false, "p1", "gain-bonus", "", true},
	{"card", "gain-bonus", "on-icebreak", true, "p1", "gain-bonus", "", true},
	{"card", "gain-control-card", "on-icebreak", false, "p1", "", "unsupported card effect \"gain-control-card\"", false},
	{"card", "gain-control-card", "on-icebreak", true, "p1", "", "unsupported card effect \"gain-control-card\"", false},
	{"card", "gain-target-control", "on-icebreak", false, "p1", "", "", false},
	{"card", "gain-target-control", "on-icebreak", true, "p1", "", "", false},
	{"card", "modify-ice", "on-icebreak", false, "p1", "", "unsupported card effect \"modify-ice\"", false},
	{"card", "modify-ice", "on-icebreak", true, "p1", "", "unsupported card effect \"modify-ice\"", false},
	{"card", "place-pawn", "on-icebreak", false, "p1", "", "", false},
	{"card", "place-pawn", "on-icebreak", true, "p1", "place-pawn", "", true},
	{"card", "sacrifice-pawn", "on-icebreak", false, "p1", "", "unsupported card effect \"sacrifice-pawn\"", false},
	{"card", "sacrifice-pawn", "on-icebreak", true, "p1", "", "unsupported card effect \"sacrifice-pawn\"", false},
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
	// Reseed after setup so the dice rows do not depend on how many draws the canonical setup used (mirrors TS).
	s.RNG = domain.NewRNG(3)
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

// TestReservedOpKindsFailClosed pins T-DATA-009 for every reserved catalog binding: dispatch
// returns "unsupported <surface> effect" without resolving or changing state, and NewGame rejects
// content that declares the kind in any of the binding's triggers, even with AllowProvisional.
// Twin: "reserved effect kinds fail closed" in impl/ts/test/ops-characterization.test.ts.
func TestReservedOpKindsFailClosed(t *testing.T) {
	cat, _ := readOpCatalog(t)
	count := 0
	for _, b := range cat.Bindings {
		if b.Disposition != "reserved" {
			continue
		}
		for _, trigger := range b.Triggers {
			count++
			name := fmt.Sprintf("reserved %s/%s@%s", b.Surface, b.Kind, trigger)
			row := opCharacterizationRow{surface: b.Surface, kind: b.Kind, trigger: trigger, coord: true, player: "p1"}
			if b.Surface == "card" {
				row.trigger = "on-icebreak"
			}
			want := fmt.Sprintf("unsupported %s effect %q", b.Surface, b.Kind)
			if res, errText, mutates := runOpCharacterization(t, row); res != "" || errText != want || mutates {
				t.Errorf("%s dispatch: resolution %q, error %q, snapshot changed %v; want error %q", name, res, errText, mutates, want)
			}
			gd, core := failClosedData(t)
			if b.Surface == "block" {
				effect := opCharacterizationEffects[b.Kind]
				effect.Kind = b.Kind
				setBlockSlot(&gd.Blocks[core], trigger, &effect)
				want = fmt.Sprintf("unsupported block effect %q on %s", b.Kind, trigger)
			} else {
				gd.Cards = append(gd.Cards, domain.ActionCard{ID: "fail-closed", Effects: []domain.CardEffect{{Kind: b.Kind, Trigger: trigger}}})
			}
			if _, err := NewGame(Config{Data: gd, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42}); err == nil || err.Error() != want {
				t.Errorf("%s construction: error %v, want %q", name, err, want)
			}
		}
	}
	if count == 0 {
		t.Fatal("spec/engine/ops.json lists no reserved bindings")
	}
}

// TestValidateDeclaredOps covers the remaining fail-closed cases (T-DATA-009): canonical content
// passes, string-form ids, unknown kinds and bound kinds outside their binding triggers are
// rejected, the attachment-time card kind (gain-target-control, bound to its op since T-DATA-023) is accepted
// while a card node naming that op is rejected on any trigger and as a composer step, and the regression
// fixture skips the check.
// Twin: "validateDeclaredOps fails closed" in impl/ts/test/ops-characterization.test.ts.
func TestValidateDeclaredOps(t *testing.T) {
	gd, core := failClosedData(t)
	coreID := gd.Blocks[core].ID
	if err := validateDeclaredOps(gd); err != nil {
		t.Fatalf("canonical content: %v", err)
	}
	const attachOnlyNode = `card fail-closed: op "gain-target-control" resolves only when its card is attached and cannot be authored as an effect node`
	cases := []struct {
		name string
		edit func(gd *domain.GameData)
		want string
	}{
		{"string-form id", func(gd *domain.GameData) {
			setBlockSlot(&gd.Blocks[core], "underControl", &domain.BlockEffect{ID: "sp-hacktivism"})
		}, fmt.Sprintf("legacy block effect id %q on %s is supported only by the provisional-v1 fixture", "sp-hacktivism", coreID)},
		{"unknown block kind", func(gd *domain.GameData) {
			setBlockSlot(&gd.Blocks[core], "inCybernet", &domain.BlockEffect{Kind: "no-such-kind"})
		}, `unsupported block effect "no-such-kind" on inCybernet`},
		{"bound kind outside its triggers", func(gd *domain.GameData) {
			setBlockSlot(&gd.Blocks[core], "underControl", &domain.BlockEffect{Kind: "gain-bonus-all-players", Amount: 1})
		}, `unsupported block effect "gain-bonus-all-players" on underControl`},
		{"bound kind inside its triggers", func(gd *domain.GameData) {
			setBlockSlot(&gd.Blocks[core], "inCybernet", &domain.BlockEffect{Kind: "gain-bonus-all-players", Amount: 1})
		}, ""},
		{"attachment-time card kind", func(gd *domain.GameData) {
			gd.Cards = append(gd.Cards, domain.ActionCard{ID: "fail-closed", Effects: []domain.CardEffect{{Kind: "gain-target-control", Trigger: "on-attach"}}})
		}, ""},
		{"card node gain-target-control on-play", func(gd *domain.GameData) {
			gd.Cards = append(gd.Cards, domain.ActionCard{ID: "fail-closed", Effects: []domain.CardEffect{{Trigger: "on-play", Node: &domain.EffectNode{Op: "gain-target-control", Trigger: "on-play"}}}})
		}, attachOnlyNode},
		{"card node gain-target-control on-attach", func(gd *domain.GameData) {
			gd.Cards = append(gd.Cards, domain.ActionCard{ID: "fail-closed", Effects: []domain.CardEffect{{Trigger: "on-attach", Node: &domain.EffectNode{Op: "gain-target-control", Trigger: "on-attach"}}}})
		}, attachOnlyNode},
		{"card node gain-target-control as a composer step", func(gd *domain.GameData) {
			steps := map[string]json.RawMessage{"steps": json.RawMessage(`[{"op":"gain-target-control"}]`)}
			gd.Cards = append(gd.Cards, domain.ActionCard{ID: "fail-closed", Effects: []domain.CardEffect{{Trigger: "on-play", Node: &domain.EffectNode{Op: "sequence", Trigger: "on-play", Params: steps}}}})
		}, attachOnlyNode},
		{"unknown card kind", func(gd *domain.GameData) {
			gd.Cards = append(gd.Cards, domain.ActionCard{ID: "fail-closed", Effects: []domain.CardEffect{{Kind: "no-such-kind"}}})
		}, `unsupported card effect "no-such-kind"`},
		{"null block slot", func(gd *domain.GameData) {
			setBlockSlot(&gd.Blocks[core], "inCybernet", nil)
		}, ""},
		{"kind-less card effect", func(gd *domain.GameData) {
			gd.Cards = append(gd.Cards, domain.ActionCard{ID: "fail-closed", Effects: []domain.CardEffect{{Trigger: "on-play"}}})
		}, `unsupported card effect ""`},
	}
	for _, tc := range cases {
		gd, _ := failClosedData(t)
		tc.edit(gd)
		err := validateDeclaredOps(gd)
		if tc.want == "" && err != nil || tc.want != "" && (err == nil || err.Error() != tc.want) {
			t.Errorf("%s: error %v, want %q", tc.name, err, tc.want)
		}
	}
	fixture, core := failClosedData(t)
	fixture.RegressionFixture = "provisional-v1"
	setBlockSlot(&fixture.Blocks[core], "underControl", &domain.BlockEffect{Kind: "custom"})
	if _, err := NewGame(Config{Data: fixture, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42}); err != nil {
		t.Fatalf("regression fixture must skip validateDeclaredOps: %v", err)
	}
}

// failClosedData is canonical speedrunners data with fresh block and card slices, plus the index
// of the Central Core block (which authors no effects).
func failClosedData(t *testing.T) (*domain.GameData, int) {
	t.Helper()
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	cloned := *gd
	cloned.Blocks = append([]domain.Block{}, gd.Blocks...)
	cloned.Cards = append([]domain.ActionCard{}, gd.Cards...)
	for i := range cloned.Blocks {
		if cloned.Blocks[i].IsCentralCore {
			if cloned.Blocks[i].Effects.InCybernet != nil || cloned.Blocks[i].Effects.UnderControl != nil {
				t.Fatal("fail-closed fixture expects a Central Core without effects")
			}
			return &cloned, i
		}
	}
	t.Fatal("fail-closed fixture needs a Central Core")
	return nil, 0
}

func setBlockSlot(b *domain.Block, trigger string, effect *domain.BlockEffect) {
	b.Effects = domain.BlockEffects{}
	if trigger == string(BlockEffectInCybernet) {
		b.Effects.InCybernet = effect
	} else {
		b.Effects.UnderControl = effect
	}
}
