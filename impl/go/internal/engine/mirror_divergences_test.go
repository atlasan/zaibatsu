package engine

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Mirrors mirror-divergences.test.ts (T-DATA-015, T-DATA-016); golden/mirror-divergences.json is shared.
type mirrorDivergencesGolden struct {
	FirstOpenSpace            map[string]string `json:"firstOpenSpace"`
	ControlledPlacementGuards map[string]string `json:"controlledPlacementGuards"`
	GainPawnControlGuardOrder string            `json:"gainPawnControlGuardOrder"`
}

func mirrorDivergencesGoldenData(t *testing.T) mirrorDivergencesGolden {
	var g mirrorDivergencesGolden
	if err := json.Unmarshal([]byte(readGolden(t, "mirror-divergences.json")), &g); err != nil {
		t.Fatal(err)
	}
	return g
}

type mirrorFixture struct {
	gd           *domain.GameData
	s            *domain.GameState
	mover, other *domain.PawnOnBoard
}

func newMirrorFixture(t *testing.T) mirrorFixture {
	t.Helper()
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	s, err := NewGame(Config{Data: gd, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42})
	if err != nil {
		t.Fatal(err)
	}
	edges := []bool{true, true, true, true, true, true}
	bounds := [][]string{{"a"}, {"a"}, {"a"}, {"a"}, {"a"}, {"a"}}
	gd.Blocks = append(gd.Blocks,
		domain.Block{ID: "fixture-open", Name: "Synthetic", Expansion: domain.ExpSpeedrunners, Edges: edges, BoundarySpaces: bounds, Spaces: []domain.Space{{ID: "a", Type: "normal", Neighbors: []string{"b"}}, {ID: "b", Type: "special", Capacity: domain.UnlimitedCapacity, Neighbors: []string{"a"}}}, Provisional: true},
		domain.Block{ID: "fixture-full", Name: "Synthetic", Expansion: domain.ExpSpeedrunners, Edges: edges, BoundarySpaces: bounds, Spaces: []domain.Space{{ID: "a", Type: "normal"}}, Provisional: true})
	s.Cybernet.Blocks = append(s.Cybernet.Blocks, &domain.PlacedBlock{BlockID: "fixture-open", Coord: domain.Coord{Q: 1}}, &domain.PlacedBlock{BlockID: "fixture-full", Coord: domain.Coord{Q: 2}})
	for _, p := range s.Cybernet.Pawns {
		p.Coord = domain.Coord{Q: 9, R: 9}
		p.SpaceID = "x"
	}
	return mirrorFixture{gd: gd, s: s, mover: s.Cybernet.Pawns[0], other: s.Cybernet.Pawns[1]}
}

func TestFirstOpenSpaceSharedGolden(t *testing.T) {
	got := map[string]string{}
	run := func(name string, q int, setup func(f mirrorFixture)) {
		f := newMirrorFixture(t)
		setup(f)
		got[name] = firstOpenSpace(f.gd, f.s.Cybernet, domain.Coord{Q: q}, f.mover.PawnID)
	}
	run("free", 1, func(mirrorFixture) {})
	run("occupied", 1, func(f mirrorFixture) { f.other.Coord, f.other.SpaceID = domain.Coord{Q: 1}, "a" })
	run("self", 1, func(f mirrorFixture) { f.mover.Coord, f.mover.SpaceID = domain.Coord{Q: 1}, "a" })
	run("full", 2, func(f mirrorFixture) { f.other.Coord, f.other.SpaceID = domain.Coord{Q: 2}, "a" })
	run("noBlock", 5, func(mirrorFixture) {})
	if !reflect.DeepEqual(got, mirrorDivergencesGoldenData(t).FirstOpenSpace) {
		t.Fatalf("firstOpenSpace mismatch: %v", got)
	}
}

func TestControlledPlacementGuardsSharedGolden(t *testing.T) {
	guard := func(f mirrorFixture, q int, pawnID string) string {
		if _, err := placeControlledPawn(f.s, f.gd, domain.Coord{Q: q}, pawnID, &[]EngineEvent{}); err != nil {
			return err.Error()
		}
		return ""
	}
	owned := func() mirrorFixture {
		f := newMirrorFixture(t)
		f.s.RulesVersion = "source-v25"
		f.s.Cybernet.At(domain.Coord{Q: 1}).OwnerID = f.s.Players[0].ID
		return f
	}
	got := map[string]string{}
	f := owned()
	got["noBlock"] = guard(f, 5, f.mover.PawnID)
	f = owned()
	f.s.RulesVersion = ""
	got["noRules"] = guard(f, 1, f.mover.PawnID)
	f = owned()
	f.s.Cybernet.At(domain.Coord{Q: 1}).OwnerID = ""
	got["unowned"] = guard(f, 1, f.mover.PawnID)
	f = owned()
	got["unknownPawn"] = guard(f, 1, "no-such-pawn")
	f = owned()
	got["noSpaceOrCard"] = guard(f, 1, f.mover.PawnID)
	if !reflect.DeepEqual(got, mirrorDivergencesGoldenData(t).ControlledPlacementGuards) {
		t.Fatalf("controlled placement guard mismatch: %v", got)
	}
}

func TestGainPawnControlRejectsUnsupportedEffectBeforeDuplicateAllocation(t *testing.T) {
	f := newMirrorFixture(t)
	id := f.mover.PawnID
	f.s.RulesVersion = "source-v25"
	for i := range f.gd.Pawns {
		if f.gd.Pawns[i].ID == id {
			f.gd.Pawns[i].ControlMarkerEffect = &domain.ControlMarkerEffect{Kind: "unbound-kind", Amount: 1}
		}
	}
	f.s.ControlCards = []domain.ControlCardState{{CardID: "fixture-card", Subject: domain.CardSubject{Kind: "pawn", ID: id}, Zone: "common"}}
	f.s.ControlCardMarkers = []domain.ControlCardMarker{{PlayerID: f.s.Players[0].ID, CardID: "fixture-card", Amount: 1}, {PlayerID: f.s.Players[1].ID, CardID: "fixture-card", Amount: 1}}
	err := GainPawnControl(f.s, f.gd, id, f.s.Players[0].ID)
	if err == nil || !strings.Contains(err.Error(), mirrorDivergencesGoldenData(t).GainPawnControlGuardOrder) {
		t.Fatalf("got %v", err)
	}
}

func TestBlockOpPredicatesReadEmptyTargetAsAbsent(t *testing.T) {
	block := newMirrorFixture(t).gd.Blocks[0]
	for _, kind := range []string{"gain-bonus-all-players", "discard-per-controlled-pawn", "place-block-bonus", "area-attack", "sacrifice-per-player"} {
		op := boundOp(OpSurfaceBlock, kind)
		base := domain.BlockEffect{Kind: kind, Amount: 1}
		if kind == "discard-per-controlled-pawn" {
			base.Amount = 0
		}
		if kind == "sacrifice-per-player" {
			base.MinimumControlledPawns = 1
		}
		withTarget := base
		withTarget.Target = "x"
		if !op.Eligible(OpEligibility{Block: &block, Effect: &base}) || op.Eligible(OpEligibility{Block: &block, Effect: &withTarget}) {
			t.Fatalf("%s: eligibility must follow the target (absent and empty are the same)", kind)
		}
	}
}
