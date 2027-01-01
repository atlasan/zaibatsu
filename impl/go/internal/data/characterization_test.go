package data

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Loader characterization (T-DATA-030): what each public loader entry point returns today, recorded before the
// content-pack loader work (Phase 3) touches any loader. Mirrors impl/ts/src/data/characterization.test.ts.
//
// golden/loader-characterization.json is written by TS only:
//
//	UPDATE_GOLDEN=1 bun test impl/ts/src/data/characterization.test.ts
//
// It is never refreshed during the content-pack migration: a diff means a loader changed behaviour.

// gameDataSummary is the characterized view of a GameData; field order matches the TS mirror.
type gameDataSummary struct {
	Blocks            []string `json:"blocks"`
	Pawns             []string `json:"pawns"`
	Cards             []string `json:"cards"`
	ControlCards      []string `json:"controlCards"`
	Threats           []string `json:"threats"`
	Missions          []string `json:"missions"`
	Layouts           []string `json:"layouts"`
	Mode              string   `json:"mode"`
	ModeProvisional   bool     `json:"modeProvisional"`
	Modes             []string `json:"modes"`
	RegressionFixture string   `json:"regressionFixture"`
}

type threatsSummary struct {
	Threats []string `json:"threats"`
}

type characterizedCall struct {
	Fn     string `json:"fn"`
	Args   []any  `json:"args"`
	Result any    `json:"result"`
}

func recordIDs[T any](records []T, id func(T) string) []string {
	out := make([]string, 0, len(records))
	for _, record := range records {
		out = append(out, id(record))
	}
	return out
}

func summarizeGameData(gd *domain.GameData) gameDataSummary {
	return gameDataSummary{
		Blocks:            recordIDs(gd.Blocks, func(r domain.Block) string { return r.ID }),
		Pawns:             recordIDs(gd.Pawns, func(r domain.Pawn) string { return r.ID }),
		Cards:             recordIDs(gd.Cards, func(r domain.ActionCard) string { return r.ID }),
		ControlCards:      recordIDs(gd.ControlCards, func(r domain.ControlCard) string { return r.ID }),
		Threats:           recordIDs(gd.Threats, func(r domain.Threat) string { return r.ID }),
		Missions:          recordIDs(gd.Missions, func(r domain.MissionCard) string { return r.ID }),
		Layouts:           recordIDs(gd.Layouts, func(r domain.BlockLayout) string { return r.ID }),
		Mode:              gd.Mode.ID,
		ModeProvisional:   gd.Mode.Provisional,
		Modes:             recordIDs(gd.Modes, func(r domain.Mode) string { return r.ID }),
		RegressionFixture: gd.RegressionFixture,
	}
}

func summarizeThreats(threats []domain.Threat) threatsSummary {
	return threatsSummary{Threats: recordIDs(threats, func(r domain.Threat) string { return r.ID })}
}

// loaderCharacterization runs the characterized calls in golden order.
func loaderCharacterization(t *testing.T) []characterizedCall {
	t.Helper()
	gameData := func(gd *domain.GameData, err error) any {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return summarizeGameData(gd)
	}
	threats := func(list []domain.Threat, err error) any {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return summarizeThreats(list)
	}
	return []characterizedCall{
		{"loadDefault", []any{"speedrunners"}, gameData(LoadDefault("speedrunners"))},
		{"loadMode", []any{"speedrunners", "speedrunners-quick-match"}, gameData(LoadMode("speedrunners", "speedrunners-quick-match"))},
		{"loadRegression", []any{"speedrunners"}, gameData(LoadRegression("speedrunners"))},
		{"loadRegression", []any{"speedrunners", "speedrunners-quick-match"}, gameData(LoadRegression("speedrunners", "speedrunners-quick-match"))},
		{"loadThreats", []any{"shadowraiders"}, threats(LoadThreats("shadowraiders"))},
		{"loadThreats", []any{"shadowraiders", true}, threats(LoadThreats("shadowraiders", true))},
	}
}

func TestLoaderCharacterization(t *testing.T) {
	// Mirrors "loader characterization".
	raw, err := os.ReadFile(filepath.Join(repoRootForTests(t), "golden", "loader-characterization.json"))
	if err != nil {
		t.Fatal(err)
	}
	var golden struct {
		Comment string            `json:"$comment"`
		Calls   []json.RawMessage `json:"calls"`
	}
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	if golden.Comment == "" {
		t.Fatal("golden/loader-characterization.json has no $comment")
	}
	calls := loaderCharacterization(t)
	if len(calls) != len(golden.Calls) {
		t.Fatalf("golden has %d calls, Go characterizes %d", len(golden.Calls), len(calls))
	}
	for i, call := range calls {
		var want any
		if err := json.Unmarshal(golden.Calls[i], &want); err != nil {
			t.Fatal(err)
		}
		if got := plainJSON(t, call); !reflect.DeepEqual(got, want) {
			gotJSON, _ := json.Marshal(got)
			t.Errorf("call %d (%s %v) differs from golden:\n got  %s\n want %s", i, call.Fn, call.Args, gotJSON, golden.Calls[i])
		}
	}
}

func TestLoaderCharacterizationBoundaries(t *testing.T) {
	// Mirrors "loader characterization: today's boundaries". Facts the content-pack plan relies on.
	threats, err := LoadThreats("shadowraiders")
	if err != nil {
		t.Fatal(err)
	}
	if got := summarizeThreats(threats).Threats; !reflect.DeepEqual(got, []string{"guard", "rhino", "gui-shen", "pushka", "tk-352", "token-4-2", "token-4-3", "token-5-3", "token-5-4", "chaos-a", "chaos-b", "chaos-c", "chaos-d"}) {
		t.Fatalf("LoadThreats(shadowraiders) = %v, want the four drones and the token kinds", got)
	}
	gd, err := LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	if len(gd.Threats) != 0 {
		t.Fatalf("LoadDefault(speedrunners).Threats = %v, want empty", gd.Threats)
	}
	if gd.RegressionFixture != "" {
		t.Fatalf("LoadDefault(speedrunners).RegressionFixture = %q, want empty", gd.RegressionFixture)
	}
	regression, err := LoadRegression("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	if regression.RegressionFixture != "provisional-v1" {
		t.Fatalf("LoadRegression(speedrunners).RegressionFixture = %q, want provisional-v1", regression.RegressionFixture)
	}
}
