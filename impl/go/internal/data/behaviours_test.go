package data

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Shared behaviours library and load-time {use, with} expansion (ADR-0027, T-DATA-012).
// Mirrors impl/ts/src/data/behaviours.test.ts.

// behaviourGolden is golden/behaviours-expansion.json, written by
// UPDATE_GOLDEN=1 bun test impl/ts/src/data/behaviours.test.ts. It carries the synthetic library and the shared
// cases (inputs), so Go expands exactly what TS expanded and must reach the same results.
type behaviourGolden struct {
	Site      string          `json:"site"`
	Synthetic json.RawMessage `json:"synthetic"`
	Examples  []struct {
		Behaviour string `json:"behaviour"`
		Example   int    `json:"example"`
		Surface   string `json:"surface"`
		Expands   any    `json:"expands"`
	} `json:"examples"`
	Cases []struct {
		Name    string          `json:"name"`
		Library string          `json:"library"`
		Surface string          `json:"surface"`
		Entry   json.RawMessage `json:"entry"`
		Expands any             `json:"expands"`
		Error   string          `json:"error"`
	} `json:"cases"`
}

func readBehaviourGolden(t *testing.T) behaviourGolden {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(repoRootForTests(t), "golden", "behaviours-expansion.json"))
	if err != nil {
		t.Fatal(err)
	}
	var golden behaviourGolden
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	return golden
}

func canonicalBehaviours(t *testing.T) map[string]behaviour {
	t.Helper()
	library, err := loadBehaviours(filepath.Join(repoRootForTests(t), "spec", "data"))
	if err != nil {
		t.Fatal(err)
	}
	return library
}

// decodeNumbers decodes raw as the loader decodes a raw tree (json.Number kept).
func decodeNumbers(t *testing.T, raw []byte) any {
	t.Helper()
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	var value any
	if err := decoder.Decode(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

// plainJSON round-trips value through JSON so json.Number and float64 compare equal.
func plainJSON(t *testing.T, value any) any {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// behaviourCaseResults expands every shared golden case: its expansion (plain JSON) or its error message.
func behaviourCaseResults(t *testing.T, golden behaviourGolden) map[string]struct {
	expands any
	err     string
} {
	t.Helper()
	synthetic, err := parseBehaviours(golden.Synthetic)
	if err != nil {
		t.Fatal(err)
	}
	canonical := canonicalBehaviours(t)
	results := map[string]struct {
		expands any
		err     string
	}{}
	for _, item := range golden.Cases {
		library := canonical
		if item.Library == "synthetic" {
			library = synthetic
		}
		expanded, err := expandBehaviourEntry(decodeNumbers(t, item.Entry), library, item.Surface, golden.Site)
		result := results[item.Name]
		if err != nil {
			result.err = err.Error()
		} else {
			result.expands = plainJSON(t, expanded)
		}
		results[item.Name] = result
	}
	return results
}

func TestBehaviourExpansionSharedGolden(t *testing.T) {
	golden := readBehaviourGolden(t)
	canonical := canonicalBehaviours(t)
	// Every canonical example, on each of its surfaces, in library order.
	index := 0
	for _, id := range behaviourOrder(t) {
		b := canonical[id]
		for example, entry := range b.Examples {
			for _, surface := range b.Surfaces {
				if index >= len(golden.Examples) {
					t.Fatalf("golden lists %d example expansions; Go expands more", len(golden.Examples))
				}
				want := golden.Examples[index]
				index++
				if want.Behaviour != id || want.Example != example || want.Surface != surface {
					t.Fatalf("example %d is %s/%d/%s, golden has %s/%d/%s", index, id, example, surface, want.Behaviour, want.Example, want.Surface)
				}
				got, err := expandBehaviourEntry(map[string]any{"use": id, "with": entry.With}, canonical, surface, golden.Site)
				if err != nil {
					t.Fatalf("%s example %d on %s: %v", id, example, surface, err)
				}
				if !reflect.DeepEqual(plainJSON(t, got), want.Expands) || !reflect.DeepEqual(plainJSON(t, got), plainJSON(t, entry.Expands)) {
					t.Errorf("%s example %d on %s expands to %v; golden %v, documented %v", id, example, surface, plainJSON(t, got), want.Expands, plainJSON(t, entry.Expands))
				}
			}
		}
	}
	if index != len(golden.Examples) {
		t.Fatalf("Go expands %d examples, golden lists %d", index, len(golden.Examples))
	}
	results := behaviourCaseResults(t, golden)
	for _, item := range golden.Cases {
		got := results[item.Name]
		if got.err != item.Error || !reflect.DeepEqual(got.expands, item.Expands) {
			t.Errorf("case %q: got (%v, %q), golden (%v, %q)", item.Name, got.expands, got.err, item.Expands, item.Error)
		}
	}
}

// behaviourOrder lists the canonical behaviour ids in file order (the library map has none).
func behaviourOrder(t *testing.T) []string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(repoRootForTests(t), "spec", "data", "shared", "behaviours.json"))
	if err != nil {
		t.Fatal(err)
	}
	var file behaviourLibraryFile
	if err := decodeStrict(raw, &file); err != nil {
		t.Fatal(err)
	}
	ids := make([]string, 0, len(file.Behaviours))
	for _, b := range file.Behaviours {
		ids = append(ids, b.ID)
	}
	return ids
}

func TestBehaviourExpansionRejectsUnknownNestedAndMissing(t *testing.T) {
	results := behaviourCaseResults(t, readBehaviourGolden(t))
	for name, want := range map[string]string{
		"unknown behaviour":                     `unknown behaviour "no-such-behaviour" at site`,
		"nested behaviour reference":            `nested behaviour reference in behaviour "nested" at site`,
		"nested reference through a with value": `nested behaviour reference in behaviour "listed" at site`,
		"missing with key":                      `behaviour "sacrifice-per-player" at site is missing with key "minimumControlledPawns"`,
		"unknown with key":                      `behaviour "sacrifice-per-player" at site has unknown with key "amount"`,
		"unknown reference key":                 `behaviour reference at site has unknown key "kind"`,
		"behaviour on another surface":          `behaviour "sacrifice-per-player" at site does not apply to card effects`,
		"trigger on a block slot":               `behaviour "sacrifice-per-player" at site cannot set a trigger on a block slot`,
		"absent with value inside an array":     `behaviour "listed" at site has no with value for "extra"`,
	} {
		if got := results[name].err; got != want {
			t.Errorf("case %q: error %q, want %q", name, got, want)
		}
	}
	// The library itself is decoded strictly (DisallowUnknownFields), as the TS mirror checks its keys.
	nested := `{"id":"nested","summary":"x","surfaces":["block"],"with":{},"effect":{"kind":"area-attack"},"examples":[]}`
	for raw, want := range map[string]string{
		`{"behaviours":[{"id":"nested","bogus":true}]}`:  `json: unknown field "bogus"`,
		`{"behaviours":[` + nested + `,` + nested + `]}`: `duplicate behaviour "nested"`,
		`{"behaviours":[{"summary":"no id"}]}`:           "behaviour 0 has no id",
	} {
		if _, err := parseBehaviours([]byte(raw)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("parseBehaviours(%s) = %v, want %q", raw, err, want)
		}
	}
}

func TestLoadWithoutBehaviourLibraryKeepsFixtureLoading(t *testing.T) {
	fixture := filepath.Join(repoRootForTests(t), "spec", "fixtures", "provisional-v1", "spec", "data")
	if _, err := os.Stat(filepath.Join(fixture, behavioursFile)); !os.IsNotExist(err) {
		t.Fatalf("the frozen fixture must not carry a behaviours library (stat: %v)", err)
	}
	library, err := loadBehaviours(fixture)
	if err != nil || len(library) != 0 {
		t.Fatalf("loadBehaviours(fixture) = %v, %v; want an empty library", library, err)
	}
	gd, err := LoadRegression("speedrunners")
	if err != nil || len(gd.Blocks) == 0 {
		t.Fatalf("LoadRegression: %v", err)
	}
	if _, err := expandBehaviourEntry(map[string]any{"use": "sacrifice-per-player", "with": map[string]any{"minimumControlledPawns": json.Number("2")}}, library, behaviourSurfaceBlock, "site"); err == nil || err.Error() != `unknown behaviour "sacrifice-per-player" at site` {
		t.Fatalf("expansion with an empty library: %v", err)
	}
}

// rewrittenBundle copies the validated speedrunners bundle, rewrites one file through edit and refreshes its
// manifest hash, returning the copy's spec/data directory.
func rewrittenBundle(t *testing.T, path string, edit func(value map[string]any)) string {
	t.Helper()
	return rewrittenBundleRaw(t, path, edit, nil)
}

// rewrittenBundleRaw is rewrittenBundle with a final rewrite of the edited file's bytes (nil keeps them).
func rewrittenBundleRaw(t *testing.T, path string, edit func(value map[string]any), rewrite func([]byte) []byte) string {
	t.Helper()
	root := copyValidatedSpecFixture(t, "speedrunners")
	target := filepath.Join(root, filepath.FromSlash(path))
	raw, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	value := decodeNumbers(t, raw).(map[string]any)
	edit(value)
	content, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if rewrite != nil {
		content = rewrite(content)
	}
	if err := os.WriteFile(target, content, 0o644); err != nil {
		t.Fatal(err)
	}
	manifestPath := filepath.Join(root, "spec", "validation", "manifest.json")
	manifestRaw, err := os.ReadFile(manifestPath)
	if err != nil {
		t.Fatal(err)
	}
	manifest := decodeNumbers(t, manifestRaw).(map[string]any)
	digest := sha256.Sum256(content)
	for _, entry := range manifest["entries"].([]any) {
		for _, file := range entry.(map[string]any)["files"].([]any) {
			if file.(map[string]any)["path"] == path {
				file.(map[string]any)["sha256"] = hex.EncodeToString(digest[:])
			}
		}
	}
	manifestRaw, _ = json.Marshal(manifest)
	if err := os.WriteFile(manifestPath, manifestRaw, 0o644); err != nil {
		t.Fatal(err)
	}
	return filepath.Join(root, "spec", "data")
}

// TestLoadExpandsBehaviourReferences: Electromagnetic Pulse and Cleaner B written as references load exactly as
// their authored descriptors, and an unknown reference fails the load with its site.
func TestLoadExpandsBehaviourReferences(t *testing.T) {
	dir := rewrittenBundle(t, "spec/data/speedrunners/blocks.json", func(value map[string]any) {
		for _, item := range value["blocks"].([]any) {
			block := item.(map[string]any)
			switch block["id"] {
			case "electromagnetic-pulse":
				block["effects"] = map[string]any{"inCybernet": map[string]any{"use": "sacrifice-per-player", "with": map[string]any{"minimumControlledPawns": json.Number("2")}}}
			case "cleaner-b":
				block["effects"] = map[string]any{"underControl": map[string]any{"use": "controlled-pawn-arrives", "with": map[string]any{"pawn": "cleaner-b"}}}
			}
		}
	})
	got, err := Load(dir, "speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	want, err := LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got.Blocks, want.Blocks) {
		t.Fatal("blocks loaded through behaviour references differ from the authored blocks")
	}
	broken := rewrittenBundle(t, "spec/data/speedrunners/blocks.json", func(value map[string]any) {
		value["blocks"].([]any)[0].(map[string]any)["effects"] = map[string]any{"inCybernet": map[string]any{"use": "no-such-behaviour"}}
	})
	if _, err := Load(broken, "speedrunners"); err == nil || !strings.Contains(err.Error(), `unknown behaviour "no-such-behaviour" at blocks[0].effects.inCybernet`) {
		t.Fatalf("Load with an unknown reference: %v", err)
	}
}

// TestReadExpandedJSONEscapedKeyAndTrailingData: a "use" key spelt with a \u escape is decoded on the raw tree
// and expands (JSON.parse decodes it in the TS mirror), and trailing data after the top-level value is rejected
// by the raw decode, as json.Unmarshal and JSON.parse reject it. Since T-DATA-035 every declared file is read as a
// raw tree (decodeRawTree, packSource.records); there is no fast path left to bypass.
func TestReadExpandedJSONEscapedKeyAndTrailingData(t *testing.T) {
	// The key is built from bytes so no tool can normalise the escape away: the file spells the key with a
	// backslash-u escape and holds no literal "use".
	key := string([]byte{92}) + "u0075se"
	content := `{"blocks":[{"id":"x","effects":{"underControl":{"` + key + `":"controlled-pawn-arrives","with":{"pawn":"cleaner-b"}}}}]}`
	if strings.Contains(content, `"use"`) || !strings.Contains(content, string([]byte{92, 'u'})) {
		t.Fatalf("test input must spell the key with an escape: %s", content)
	}
	tree, err := decodeRawTree([]byte(content))
	if err != nil {
		t.Fatal(err)
	}
	expanded, err := expandBehaviourRefs(tree, canonicalBehaviours(t))
	if err != nil {
		t.Fatal(err)
	}
	var bf struct {
		Blocks []domain.Block `json:"blocks"`
	}
	if err := remarshal(expanded, &bf); err != nil {
		t.Fatal(err)
	}
	if effect := bf.Blocks[0].Effects.UnderControl; effect == nil || effect.Kind != "place-controlled-pawn" || effect.Target != "cleaner-b" {
		t.Fatalf("escaped use key expanded to %+v", effect)
	}
	for _, content := range []string{`{"blocks":[]} []`, `{"blocks":[{"id":"x","effects":{"inCybernet":{"use":"controlled-pawn-arrives"}}}]} {}`} {
		if _, err := decodeRawTree([]byte(content)); err == nil {
			t.Errorf("decodeRawTree(%s) accepted trailing data", content)
		}
	}
	// Through the loader, as in the TS mirror: an escaped reference in a bundle's blocks.json loads as the
	// canonical Cleaner B block, and trailing data after the top-level value fails the load.
	canonical, err := LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	bundle := rewrittenBundleRaw(t, "spec/data/speedrunners/blocks.json", func(value map[string]any) {
		for _, item := range value["blocks"].([]any) {
			if block := item.(map[string]any); block["id"] == "cleaner-b" {
				block["effects"] = map[string]any{"underControl": map[string]any{"ESCAPED": "controlled-pawn-arrives", "with": map[string]any{"pawn": "cleaner-b"}}}
			}
		}
	}, func(raw []byte) []byte { return bytes.Replace(raw, []byte(`"ESCAPED"`), []byte(`"`+key+`"`), 1) })
	loaded, err := Load(bundle, "speedrunners")
	if err != nil {
		t.Fatalf("Load with an escaped reference: %v", err)
	}
	if !reflect.DeepEqual(loaded.Blocks, canonical.Blocks) {
		t.Fatal("an escaped reference did not load as the canonical blocks")
	}
	for _, trailing := range []string{" []", " {}"} {
		broken := rewrittenBundleRaw(t, "spec/data/speedrunners/blocks.json", func(map[string]any) {}, func(raw []byte) []byte {
			return append(bytes.TrimRight(raw, "\n"), trailing...)
		})
		if _, err := Load(broken, "speedrunners"); err == nil || !strings.Contains(err.Error(), "blocks.json") {
			t.Errorf("Load with trailing %q: %v", trailing, err)
		}
	}
}
