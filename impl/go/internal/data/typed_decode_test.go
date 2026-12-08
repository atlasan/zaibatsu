package data

import (
	"encoding/json"
	"fmt"
	"os"
	"sort"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/datatest"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// jsonLeafPaths lists the paths of the non-zero leaves under value: Go's typed decode omits 0, false,
// "", null and empty containers on re-marshal, which loses no information the engine reads.
func jsonLeafPaths(value any, path string, out map[string]bool) {
	switch v := value.(type) {
	case map[string]any:
		for key, item := range v {
			jsonLeafPaths(item, path+"."+key, out)
		}
	case []any:
		for i, item := range v {
			jsonLeafPaths(item, fmt.Sprintf("%s[%d]", path, i), out)
		}
	case nil:
	case bool:
		if v {
			out[path] = true
		}
	case float64:
		if v != 0 {
			out[path] = true
		}
	case string:
		if v != "" {
			out[path] = true
		}
	}
}

// droppedPaths decodes raw into typed, re-marshals it and returns the
// non-zero leaf paths of raw that the typed round trip lost.
func droppedPaths(t *testing.T, raw []byte, typed any) []string {
	t.Helper()
	if err := json.Unmarshal(raw, typed); err != nil {
		t.Fatalf("typed decode: %v", err)
	}
	again, err := json.Marshal(typed)
	if err != nil {
		t.Fatalf("re-marshal: %v", err)
	}
	var before, after any
	_ = json.Unmarshal(raw, &before)
	_ = json.Unmarshal(again, &after)
	want, got := map[string]bool{}, map[string]bool{}
	jsonLeafPaths(before, "$", want)
	jsonLeafPaths(after, "$", got)
	var lost []string
	for path := range want {
		if !got[path] {
			lost = append(lost, path)
		}
	}
	sort.Strings(lost)
	return lost
}

// typedRecord returns a fresh typed value for a record of a play collection.
var typedRecord = map[string]func() any{
	"blocks":       func() any { return &domain.Block{} },
	"pawns":        func() any { return &domain.Pawn{} },
	"cards":        func() any { return &domain.ActionCard{} },
	"controlCards": func() any { return &domain.ControlCard{} },
	"threats":      func() any { return &domain.Threat{} },
	"missions":     func() any { return &domain.MissionCard{} },
}

// materializedMode is one mode a pack declares, composed with that pack as load root (as pack-lib's
// materializeAllModes composes it) and with its behaviour references expanded at their origin sites.
type materializedMode struct {
	pack, mode string
	records    map[string][]any
}

// materializedModes composes every mode of every non-library pack of a temporary copy of the canonical data under a
// v2 manifest (the loader's pack path), in pack id order and declaration order (mode file, then modes records).
func materializedModes(t *testing.T) (string, []materializedMode) {
	t.Helper()
	root := datatest.CopyCanonical(t)
	datatest.WriteManifestV2(t, root)
	dir := datatest.SpecData(root)
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var out []materializedMode
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		src, err := openPackSource(dir, entry.Name())
		if err != nil {
			t.Fatal(err)
		}
		packs, err := src.resolve()
		if err != nil {
			if strings.Contains(err.Error(), "is a library") {
				continue
			}
			t.Fatal(err)
		}
		records, libraries, err := src.records(packs)
		if err != nil {
			t.Fatal(err)
		}
		own := records[entry.Name()]
		for _, tree := range append(append([]any{}, own["mode"]...), own["modes"]...) {
			id, _ := packRecordID(tree)
			comp, err := ComposePacks(packs, records, id)
			if err != nil {
				t.Fatal(err)
			}
			mode := materializedMode{pack: entry.Name(), mode: id, records: map[string][]any{}}
			for _, collection := range PackPlayCollections {
				origins := src.origins(packs, records, comp, collection)
				for index, record := range comp.Collections[collection] {
					expanded, err := expandRecordRefs(collection, cloneTree(record), behaviourLibrary(libraries), origins[index].site)
					if err != nil {
						t.Fatal(err)
					}
					mode.records[collection] = append(mode.records[collection], expanded)
				}
			}
			out = append(out, mode)
		}
	}
	return dir, out
}

// TestTypedDecodeDropsNothing guards against Go's json.Unmarshal silently dropping authored fields: every composed
// record of every collection of every materialized mode (each mode of each pack under the pack loader, extend
// results included, after behaviour expansion, T-DATA-012/T-DATA-035) survives decode and re-marshal with every
// non-zero leaf intact; each mode loads or fails with the play-set diagnostic; block and card effects authored as
// vocabulary nodes (T-DATA-011) and every behaviour example expansion survive too.
// Mirrors "typed decode drops nothing" in impl/ts/test/effect-node.test.ts.
func TestTypedDecodeDropsNothing(t *testing.T) {
	behaviours := canonicalBehaviours(t)
	dir, modes := materializedModes(t)
	if len(modes) == 0 {
		t.Fatal("no materialized modes")
	}
	for _, mode := range modes {
		if _, err := Load(dir, mode.pack, mode.mode); err != nil && !strings.Contains(err.Error(), "\" plays packs ") {
			t.Errorf("%s/%s: %v", mode.pack, mode.mode, err)
		}
		for _, collection := range PackPlayCollections {
			for i, record := range mode.records[collection] {
				raw, err := json.Marshal(record)
				if err != nil {
					t.Fatal(err)
				}
				if lost := droppedPaths(t, raw, typedRecord[collection]()); len(lost) > 0 {
					t.Errorf("%s/%s %s record %d: typed decode drops %s", mode.pack, mode.mode, collection, i, strings.Join(lost, ", "))
				}
			}
		}
	}
	node := `{"id":"node-block","name":"Node","expansion":"speedrunners","effects":{"inCybernet":{"op":"sequence","text":"Both.","params":{"steps":[{"op":"area-attack","params":{"amount":2}},{"op":"place-pawn","params":{"target":"cracker"}}]}},"underControl":{"op":"area-attack","when":{"test":"has-pawn","params":{"pawn":"cracker"}},"target":"source-block"}}}`
	if lost := droppedPaths(t, []byte(node), &domain.Block{}); len(lost) > 0 {
		t.Errorf("block effect nodes: typed decode drops %s", strings.Join(lost, ", "))
	}
	for _, b := range behaviours {
		for index, example := range b.Examples {
			for _, surface := range b.Surfaces {
				effect, err := expandBehaviourEntry(map[string]any{"use": b.ID, "with": example.With}, behaviours, surface, "example")
				if err != nil {
					t.Fatal(err)
				}
				record, typed := map[string]any{"id": "behaviour-block", "name": "Behaviour", "effects": map[string]any{"inCybernet": effect}}, any(&domain.Block{})
				if surface == behaviourSurfaceCard {
					record, typed = map[string]any{"id": "behaviour-card", "name": "Behaviour", "effects": []any{effect}}, &domain.ActionCard{}
				}
				raw, _ := json.Marshal(record)
				if lost := droppedPaths(t, raw, typed); len(lost) > 0 {
					t.Errorf("behaviour %s example %d on %s: typed decode drops %s", b.ID, index, surface, strings.Join(lost, ", "))
				}
			}
		}
	}
	card := `{"id":"node-card","name":"Node","effects":[{"op":"sequence","trigger":"end-turn","params":{"steps":[{"op":"gain-bonus","params":{"amount":2}}]}},{"kind":"gain-bonus","amount":1}]}`
	if lost := droppedPaths(t, []byte(card), &domain.ActionCard{}); len(lost) > 0 {
		t.Errorf("card effect nodes: typed decode drops %s", strings.Join(lost, ", "))
	}
}
