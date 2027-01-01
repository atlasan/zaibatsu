package data

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// validationManifestFixture is the part of spec/validation/manifest.json the fixture copy needs: entries are keyed
// by pack (v2, written since T-DATA-036) or by expansion (v1, the frozen corpus).
type validationManifestFixture struct {
	ManifestVersion int                              `json:"manifestVersion"`
	Entries         []validationManifestEntryFixture `json:"entries"`
}

type validationManifestEntryFixture struct {
	Pack      string `json:"pack"`
	Expansion string `json:"expansion"`
	Files     []struct {
		Path string `json:"path"`
	} `json:"files"`
}

func repoRootForTests(t *testing.T) string {
	t.Helper()
	return filepath.Clean(filepath.Join("..", "..", "..", ".."))
}

// copyValidatedSpecFixture copies the canonical manifest and every file of the pack's entry (keyed as the manifest
// version says) into a temporary repository and returns its root.
func copyValidatedSpecFixture(t *testing.T, pack string) string {
	t.Helper()
	root := repoRootForTests(t)
	manifestPath := filepath.Join(root, "spec", "validation", "manifest.json")
	content, err := os.ReadFile(manifestPath)
	if err != nil {
		t.Fatalf("read manifest: %v", err)
	}
	var manifest validationManifestFixture
	if err := json.Unmarshal(content, &manifest); err != nil {
		t.Fatalf("parse manifest: %v", err)
	}
	var entry *validationManifestEntryFixture
	for i := range manifest.Entries {
		key := manifest.Entries[i].Expansion
		if manifest.ManifestVersion == 2 {
			key = manifest.Entries[i].Pack
		}
		if key == pack {
			entry = &manifest.Entries[i]
			break
		}
	}
	if entry == nil {
		t.Fatalf("manifest v%d has no entry for %s", manifest.ManifestVersion, pack)
	}
	tempRoot := t.TempDir()
	if err := os.MkdirAll(filepath.Join(tempRoot, "spec", "validation"), 0o755); err != nil {
		t.Fatalf("mkdir validation dir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(tempRoot, "spec", "validation", "manifest.json"), content, 0o644); err != nil {
		t.Fatalf("write manifest copy: %v", err)
	}
	for _, file := range entry.Files {
		from := filepath.Join(root, filepath.FromSlash(file.Path))
		to := filepath.Join(tempRoot, filepath.FromSlash(file.Path))
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", filepath.Dir(to), err)
		}
		data, err := os.ReadFile(from)
		if err != nil {
			t.Fatalf("read fixture %s: %v", from, err)
		}
		if err := os.WriteFile(to, data, 0o644); err != nil {
			t.Fatalf("write fixture %s: %v", to, err)
		}
	}
	return tempRoot
}

func TestLoadProvidesOptionalContentCollections(t *testing.T) {
	data, err := LoadDefault("speedrunners")
	if err != nil {
		t.Fatalf("LoadDefault: %v", err)
	}
	if data.ControlCards == nil || data.Threats == nil || data.Missions == nil {
		t.Fatal("optional content collections must be initialized")
	}
	if len(data.ControlCards) != 18 {
		t.Fatal("expected four starters plus Idoru, Cracker, Gynoid, Automata, Drone MK-2, Drone Probe, Drone Turret, Cleaner B, Cleaner A, Drone Hulk, Cleaner C and Cleaner D cards")
	}
	starters := 0
	for _, card := range data.ControlCards {
		if card.IsStarter {
			starters++
		}
		if card.ID == "idoru-control" && card.Provisional {
			t.Fatal("Idoru card is settled by ADR-0037")
		}
	}
	if starters != 4 {
		t.Fatal("starter cards changed")
	}
	if len(data.Modes) != 1 || data.Modes[0].ID != "speedrunners-quick-match" || !data.Modes[0].Provisional {
		t.Fatalf("modes fallback = %#v, want primary mode", data.Modes)
	}
}

func TestLoadRejectsStaleValidationManifest(t *testing.T) {
	tempRoot := copyValidatedSpecFixture(t, "speedrunners")
	blocksPath := filepath.Join(tempRoot, "spec", "data", "speedrunners", "blocks.json")
	original, err := os.ReadFile(blocksPath)
	if err != nil {
		t.Fatalf("read blocks fixture: %v", err)
	}
	if err := os.WriteFile(blocksPath, append(original, '\n'), 0o644); err != nil {
		t.Fatalf("mutate blocks fixture: %v", err)
	}
	_, err = Load(filepath.Join(tempRoot, "spec", "data"), "speedrunners")
	if err == nil {
		t.Fatal("Load should reject stale validated spec content")
	}
	if got := err.Error(); !strings.Contains(got, "spec validation manifest is stale") {
		t.Fatalf("Load error = %q, want stale manifest guidance", got)
	}
}

func TestLoadGuardThreatSidecar(t *testing.T) {
	threats, err := LoadThreats("shadowraiders")
	if err != nil {
		t.Fatal(err)
	}
	if len(threats) != 13 || threats[0].ID != "guard" || threats[0].AttackDie != 5 || len(threats[0].Defense) != 6 {
		t.Fatal(threats)
	}
	for i, d := range threats[0].Defense {
		if d.Value != i+1 || d.Shielded != (i < 4) {
			t.Fatal(threats)
		}
	}
}

// TestLoadKeepsOpenPackIDInExpansion: Expansion is an open pack id (T-DATA-032). A validated bundle whose first
// block, pawn and control card name a pack other than the two official ones loads unchanged: the loaders never
// enumerate games, and every other field matches the canonical record. Mirrors "the loader keeps an open pack id
// in expansion".
func TestLoadKeepsOpenPackIDInExpansion(t *testing.T) {
	const packID = "neon-heist"
	canonical, err := LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ path, collection string }{
		{"spec/data/speedrunners/blocks.json", "blocks"},
		{"spec/data/speedrunners/pawns.json", "pawns"},
		{"spec/data/speedrunners/control-cards.json", "controlCards"},
	} {
		dir := rewrittenBundle(t, tc.path, func(value map[string]any) {
			value[tc.collection].([]any)[0].(map[string]any)["expansion"] = packID
		})
		got, err := Load(dir, "speedrunners")
		if err != nil {
			t.Fatalf("%s: %v", tc.collection, err)
		}
		switch tc.collection {
		case "blocks":
			if got.Blocks[0].Expansion != packID {
				t.Fatalf("blocks[0].Expansion = %q, want %q", got.Blocks[0].Expansion, packID)
			}
			got.Blocks[0].Expansion = canonical.Blocks[0].Expansion
			if !reflect.DeepEqual(got.Blocks, canonical.Blocks) {
				t.Fatal("blocks differ beyond the rewritten expansion")
			}
		case "pawns":
			if got.Pawns[0].Expansion != packID {
				t.Fatalf("pawns[0].Expansion = %q, want %q", got.Pawns[0].Expansion, packID)
			}
			got.Pawns[0].Expansion = canonical.Pawns[0].Expansion
			if !reflect.DeepEqual(got.Pawns, canonical.Pawns) {
				t.Fatal("pawns differ beyond the rewritten expansion")
			}
		case "controlCards":
			if got.ControlCards[0].Expansion != packID {
				t.Fatalf("controlCards[0].Expansion = %q, want %q", got.ControlCards[0].Expansion, packID)
			}
			got.ControlCards[0].Expansion = canonical.ControlCards[0].Expansion
			if !reflect.DeepEqual(got.ControlCards, canonical.ControlCards) {
				t.Fatal("control cards differ beyond the rewritten expansion")
			}
		}
	}
}
