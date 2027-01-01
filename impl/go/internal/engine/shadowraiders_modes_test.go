package engine

// The solitaire, Total War and alternate modes of Shadowraiders (SH-MODE-003..008).
// Mirror: impl/ts/test/shadowraiders-modes.test.ts.

import (
	"reflect"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

func modeScenarios(t *testing.T, group string) {
	t.Helper()
	runScenarios(t, "shadowraiders-modes.json", func(name string) bool { return strings.HasPrefix(name, group) })
}

func TestStartingLayoutsAndTeams(t *testing.T) { modeScenarios(t, "Setup") }
func TestChaos(t *testing.T)                   { modeScenarios(t, "Chaos") }
func TestOutbreak(t *testing.T)                { modeScenarios(t, "Outbreak") }
func TestCyberRevolutionTeams(t *testing.T)    { modeScenarios(t, "Teams") }

func soloMode(t *testing.T, mode string, change func(*domain.Mode)) (*domain.GameState, *domain.GameData, error) {
	t.Helper()
	gd, err := data.LoadMode("shadowraiders", mode)
	if err != nil {
		t.Fatal(err)
	}
	change(&gd.Mode)
	s, err := NewGame(Config{Data: gd, PlayerNames: []string{"P1"}, Seed: 1, AllowProvisional: true})
	return s, gd, err
}

func TestModeRecipeWithMissingPartsIsRefused(t *testing.T) {
	for want, change := range map[string]func(*domain.Mode){
		`unsupported lose condition "outbreak-reaches-core"`: func(m *domain.Mode) { m.Lose = []string{"outbreak-reaches-core"} },
		"the face-down ring follows the opening blocks":      func(m *domain.Mode) { m.Setup = []string{"face-down-ring"} },
		"the Cybernet arms need the Outbreak rival":          func(m *domain.Mode) { m.Setup = []string{"face-down-arms"} },
		"the Core row needs two Central Cores":               func(m *domain.Mode) { m.Setup = []string{"central-core-row", "opening-blocks"} },
		"unsupported win condition":                          func(m *domain.Mode) { m.Win = []string{"team-all-control-markers-assigned"} },
	} {
		if _, _, err := soloMode(t, "chaos", change); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("NewGame = %v, want %q", err, want)
		}
	}
}

func TestPlayerViewHidesFaceDownBlocksAndRivalCards(t *testing.T) {
	keep := func(*domain.Mode) {}
	view := func(mode string) PlayerViewState {
		s, gd, err := soloMode(t, mode, keep)
		if err != nil {
			t.Fatal(err)
		}
		v, err := PlayerView(s, gd, "p1")
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	outbreak := view("outbreak")
	if len(outbreak.FaceDown) != 18 || !reflect.DeepEqual(asJSON(t, outbreak.Rival), asJSON(t, map[string]any{"kind": "outbreak", "hand": 5, "steps": []int{0, 0, 0, 0, 0, 0}})) {
		t.Fatalf("outbreak view = %v, %v", outbreak.FaceDown, asJSON(t, outbreak.Rival))
	}
	if rival := view("chaos").Rival; rival.Hand != 5 || rival.IcePile != 6 || rival.Kind != "chaos" || len(rival.Ice) != 0 {
		t.Fatalf("chaos view = %+v", rival)
	}
}

func TestOutbreakTakesOnlyCentralCore02(t *testing.T) {
	_, gd, err := soloMode(t, "outbreak", func(*domain.Mode) {})
	if err != nil {
		t.Fatal(err)
	}
	own := []string{}
	for _, b := range gd.Blocks {
		if b.Expansion == "shadowraiders" {
			own = append(own, b.ID)
		}
	}
	for _, p := range gd.Pawns {
		if p.Expansion == "shadowraiders" {
			own = append(own, p.ID)
		}
	}
	if !reflect.DeepEqual(own, []string{"central-core-02"}) || len(gd.Threats) != 0 {
		t.Fatalf("outbreak uses %v and %d threats", own, len(gd.Threats))
	}
}
