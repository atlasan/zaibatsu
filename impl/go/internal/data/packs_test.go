package data

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/datatest"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Content-pack descriptor, load-order, composition and loader tests (ADR-0028, T-DATA-031, T-DATA-033, T-DATA-035,
// T-DATA-036). Mirrors impl/ts/src/data/packs.test.ts.

type packCompositionGolden struct {
	Comment string `json:"$comment"`
	Cases   []struct {
		Name    string            `json:"name"`
		Packs   []json.RawMessage `json:"packs"`
		Legacy  bool              `json:"legacy"`
		Records json.RawMessage   `json:"records"`
		Root    string            `json:"root"`
		Mode    string            `json:"mode"`
		Expect  struct {
			Order      []string                              `json:"order"`
			PlayPacks  []string                              `json:"playPacks"`
			Mode       string                                `json:"mode"`
			IDs        map[string][]string                   `json:"ids"`
			Records    map[string]map[string]json.RawMessage `json:"records"`
			Modes      []string                              `json:"modes"`
			Behaviours []string                              `json:"behaviours"`
			Error      string                                `json:"error"`
		} `json:"expect"`
	} `json:"cases"`
}

// packCollectionSchemas is the schema each collection's file validates against (pack.schema.json consts).
var packCollectionSchemas = map[string]string{
	"behaviours":   "spec/schema/behaviour.schema.json",
	"blocks":       "spec/schema/block.schema.json",
	"pawns":        "spec/schema/pawn.schema.json",
	"cards":        "spec/schema/action-card.schema.json",
	"mode":         "spec/schema/mode.schema.json",
	"controlCards": "spec/schema/control-card.schema.json",
	"threats":      "spec/schema/threat.schema.json",
	"missions":     "spec/schema/mission-card.schema.json",
	"modes":        "spec/schema/mode.schema.json",
}

func packIDs(packs []Pack) []string {
	ids := make([]string, 0, len(packs))
	for _, pack := range packs {
		ids = append(ids, pack.ID)
	}
	return ids
}

// decodeTree decodes raw JSON with UseNumber, as the loaders read records.
func decodeTree(t *testing.T, raw []byte, v any) {
	t.Helper()
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err := decodeWhole(decoder, v); err != nil {
		t.Fatal(err)
	}
}

// treeIDs lists the ids of raw record trees.
func treeIDs(t *testing.T, trees []any) []string {
	t.Helper()
	ids := make([]string, 0, len(trees))
	for _, tree := range trees {
		id, ok := packRecordID(tree)
		if !ok {
			t.Fatalf("emitted record without an id: %v", tree)
		}
		ids = append(ids, id)
	}
	return ids
}

// orEmpty treats an absent expected id list as empty.
func orEmpty(ids []string) []string {
	if ids == nil {
		return []string{}
	}
	return ids
}

func TestPackCompositionVectors(t *testing.T) {
	// Mirrors "pack composition vectors". A case without records checks the load order only (T-DATA-031); a case
	// with records also composes them (T-DATA-033).
	raw, err := os.ReadFile(filepath.Join(repoRootForTests(t), "golden", "pack-composition.json"))
	if err != nil {
		t.Fatal(err)
	}
	var golden packCompositionGolden
	if err := decodeStrict(raw, &golden); err != nil {
		t.Fatal(err)
	}
	if golden.Comment == "" || len(golden.Cases) == 0 {
		t.Fatal("golden/pack-composition.json needs a $comment and cases")
	}
	for _, vector := range golden.Cases {
		t.Run(vector.Name, func(t *testing.T) {
			packs := map[string]Pack{}
			for _, packRaw := range vector.Packs {
				var head struct {
					ID string `json:"id"`
				}
				if err := json.Unmarshal(packRaw, &head); err != nil {
					t.Fatal(err)
				}
				pack, err := DecodePack(head.ID, packRaw)
				if err != nil {
					t.Fatal(err)
				}
				if vector.Legacy && pack.ID == vector.Root {
					pack.legacy = true
				}
				packs[pack.ID] = pack
			}
			order, err := PackLoadOrder(vector.Root, func(id string) (Pack, bool) {
				pack, ok := packs[id]
				return pack, ok
			})
			if err == nil && vector.Records != nil {
				var records map[string]PackRecords
				decodeTree(t, vector.Records, &records)
				var composition Composition
				composition, err = ComposePacks(order, records, vector.Mode)
				if err == nil && vector.Expect.Error == "" {
					if !reflect.DeepEqual(composition.Order, vector.Expect.Order) {
						t.Fatalf("composition order = %v, want %v", composition.Order, vector.Expect.Order)
					}
					checkComposition(t, composition, vector.Expect.PlayPacks, vector.Expect.Mode, vector.Expect.IDs, vector.Expect.Records, vector.Expect.Modes, vector.Expect.Behaviours)
				}
			}
			if vector.Expect.Error != "" {
				if err == nil || err.Error() != vector.Expect.Error {
					t.Fatalf("error = %v, want %q", err, vector.Expect.Error)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if got := packIDs(order); !reflect.DeepEqual(got, vector.Expect.Order) {
				t.Fatalf("order = %v, want %v", got, vector.Expect.Order)
			}
		})
	}
}

func checkComposition(t *testing.T, composition Composition, playPacks []string, mode string, ids map[string][]string, trees map[string]map[string]json.RawMessage, modes, behaviours []string) {
	t.Helper()
	if !reflect.DeepEqual(composition.PlayPacks, orEmpty(playPacks)) {
		t.Fatalf("playPacks = %v, want %v", composition.PlayPacks, playPacks)
	}
	if got, _ := packRecordID(composition.Mode); got != mode {
		t.Fatalf("mode = %q, want %q", got, mode)
	}
	for collection := range ids {
		if !slices.Contains(PackPlayCollections, collection) {
			t.Fatalf("expected ids name %q, which is not a play collection", collection)
		}
	}
	if len(composition.Collections) != len(PackPlayCollections) {
		t.Fatalf("collections = %v, want exactly %v", composition.Collections, PackPlayCollections)
	}
	emitted := map[string]map[string]any{}
	for _, collection := range PackPlayCollections {
		got := treeIDs(t, composition.Collections[collection])
		if !reflect.DeepEqual(got, orEmpty(ids[collection])) {
			t.Fatalf("%s ids = %v, want %v", collection, got, orEmpty(ids[collection]))
		}
		emitted[collection] = map[string]any{}
		for _, tree := range composition.Collections[collection] {
			id, _ := packRecordID(tree)
			emitted[collection][id] = tree
		}
	}
	for collection, byID := range trees {
		for id, rawTree := range byID {
			var want any
			decodeTree(t, rawTree, &want)
			if got := emitted[collection][id]; !reflect.DeepEqual(got, want) {
				t.Fatalf("%s %s = %#v, want %#v", collection, id, got, want)
			}
		}
	}
	if got := treeIDs(t, composition.Modes); !reflect.DeepEqual(got, orEmpty(modes)) {
		t.Fatalf("modes = %v, want %v", got, orEmpty(modes))
	}
	if got := treeIDs(t, composition.Behaviours); !reflect.DeepEqual(got, orEmpty(behaviours)) {
		t.Fatalf("behaviours = %v, want %v", got, orEmpty(behaviours))
	}
}

// mergePatchCases are RFC 7396 Appendix A, shared verbatim with the TS mirror ("mergePatch follows RFC 7396"):
// target, patch, result.
var mergePatchCases = [][3]string{
	{`{"a":"b"}`, `{"a":"c"}`, `{"a":"c"}`},
	{`{"a":"b"}`, `{"b":"c"}`, `{"a":"b","b":"c"}`},
	{`{"a":"b"}`, `{"a":null}`, `{}`},
	{`{"a":"b","b":"c"}`, `{"a":null}`, `{"b":"c"}`},
	{`{"a":["b"]}`, `{"a":"c"}`, `{"a":"c"}`},
	{`{"a":"c"}`, `{"a":["b"]}`, `{"a":["b"]}`},
	{`{"a":{"b":"c"}}`, `{"a":{"b":"d","c":null}}`, `{"a":{"b":"d"}}`},
	{`{"a":[{"b":"c"}]}`, `{"a":[1]}`, `{"a":[1]}`},
	{`["a","b"]`, `["c","d"]`, `["c","d"]`},
	{`{"a":"b"}`, `["c"]`, `["c"]`},
	{`{"a":"foo"}`, `null`, `null`},
	{`{"a":"foo"}`, `"bar"`, `"bar"`},
	{`{"e":null}`, `{"a":1}`, `{"e":null,"a":1}`},
	{`[1,2]`, `{"a":"b","c":null}`, `{"a":"b"}`},
	{`{}`, `{"a":{"bb":{"ccc":null}}}`, `{"a":{"bb":{}}}`},
}

func TestMergePatchFollowsRFC7396(t *testing.T) {
	// Mirrors "mergePatch follows RFC 7396". Neither input is modified.
	for _, tc := range mergePatchCases {
		var target, patch, want any
		decodeTree(t, []byte(tc[0]), &target)
		decodeTree(t, []byte(tc[1]), &patch)
		decodeTree(t, []byte(tc[2]), &want)
		got := mergePatch(target, patch)
		if !reflect.DeepEqual(got, want) {
			t.Errorf("mergePatch(%s, %s) = %#v, want %s", tc[0], tc[1], got, tc[2])
		}
		var targetAgain, patchAgain any
		decodeTree(t, []byte(tc[0]), &targetAgain)
		decodeTree(t, []byte(tc[1]), &patchAgain)
		if !reflect.DeepEqual(target, targetAgain) || !reflect.DeepEqual(patch, patchAgain) {
			t.Errorf("mergePatch(%s, %s) modified an input", tc[0], tc[1])
		}
	}
}

func TestComposePacksLeavesInputsUnchanged(t *testing.T) {
	// Mirrors "composePacks leaves its inputs unchanged": an extend result is a fresh tree, so editing it touches
	// neither the target record nor the patch, and file records are emitted as given.
	sr, err := DecodePack("sr", []byte(`{"packVersion":1,"id":"sr","name":"SR","kind":"base","dependsOn":[],"defaultMode":"sr-main","files":{}}`))
	if err != nil {
		t.Fatal(err)
	}
	hb, err := DecodePack("hb", []byte(`{"packVersion":1,"id":"hb","name":"HB","kind":"homebrew","dependsOn":["sr"],"defaultMode":"hb-run","files":{},"patches":[{"op":"extend","collection":"blocks","target":"a","id":"hb-a","set":{"art":{"side":"s"},"tags":["z"]}}]}`))
	if err != nil {
		t.Fatal(err)
	}
	var records map[string]PackRecords
	const recordsRaw = `{"sr":{"blocks":[{"id":"a","expansion":"sr","art":{"front":"f"},"tags":["x"]}],"mode":[{"id":"sr-main"}]},"hb":{"modes":[{"id":"hb-run","expansions":["sr","hb"]}]}}`
	decodeTree(t, []byte(recordsRaw), &records)
	setBefore := slices.Clone(hb.Patches[0].Set)
	composition, err := ComposePacks([]Pack{sr, hb}, records, "")
	if err != nil {
		t.Fatal(err)
	}
	blocks := composition.Collections["blocks"]
	if len(blocks) != 2 || !reflect.DeepEqual(blocks[0], records["sr"]["blocks"][0]) {
		t.Fatalf("blocks = %v", blocks)
	}
	// File records are emitted by reference (TS: toBe), not copied.
	if reflect.ValueOf(blocks[0]).UnsafePointer() != reflect.ValueOf(records["sr"]["blocks"][0]).UnsafePointer() {
		t.Fatal("file record was copied, want the input tree itself")
	}
	built := blocks[1].(map[string]any)
	built["art"].(map[string]any)["front"] = "changed"
	built["tags"].([]any)[0] = "changed"
	var recordsAgain map[string]PackRecords
	decodeTree(t, []byte(recordsRaw), &recordsAgain)
	if !reflect.DeepEqual(records, recordsAgain) || !bytes.Equal(hb.Patches[0].Set, setBefore) {
		t.Fatalf("ComposePacks shares trees with its inputs: records %v, set %s", records, hb.Patches[0].Set)
	}
	if _, err := ComposePacks(nil, nil, ""); err == nil || err.Error() != "compose packs: empty load order" {
		t.Fatalf("empty order error = %v", err)
	}
}

// packDecodeCases are shared verbatim with the TS mirror ("decodePack rejects unknown fields and bad values").
var packDecodeCases = []struct{ name, dir, raw, err string }{
	{"unknown top-level field", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"patches2":[]}`, `pack x: unknown field "patches2"`},
	{"unknown collection", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{"layouts":{"path":"layouts.json","schema":"spec/schema/block-layout.schema.json"}}}`, `pack x: unknown field "layouts"`},
	{"unknown file-entry field", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{"blocks":{"path":"blocks.json","schema":"spec/schema/block.schema.json","sha256":"0"}}}`, `pack x: unknown field "sha256"`},
	{"unknown rules field", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"rules":{"prefix":"XX","transcripts":[],"landing":"DOCS/rules/x.md"}}`, `pack x: unknown field "landing"`},
	{"unknown patch field", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"patches":[{"op":"extend","collection":"blocks","target":"a","id":"x-a","set":{},"where":"here"}]}`, `pack x: unknown field "where"`},
	{"case-mismatched key", "x", `{"packVersion":1,"ID":"x","id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`, `pack x: unknown field "ID"`},
	{"first unknown key in code-point order", "x", `{"zeta":1,"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"alpha":2}`, `pack x: unknown field "alpha"`},
	{"wrong scalar type", "x", `{"packVersion":1,"id":"x","name":3,"kind":"base","dependsOn":[],"files":{}}`, `pack x: field "name" has the wrong type`},
	{"wrong list item type", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":["a",2],"files":{}}`, `pack x: field "dependsOn[1]" has the wrong type`},
	{"wrong nested type", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{"blocks":{"path":7,"schema":"spec/schema/block.schema.json"}}}`, `pack x: field "files.blocks.path" has the wrong type`},
	{"wrong patch type", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"patches":["extend"]}`, `pack x: field "patches[0]" has the wrong type`},
	{"not an object", "x", `[]`, `pack x: pack.json must be a JSON object`},
	{"id differs from directory", "x", `{"packVersion":1,"id":"y","name":"Y","kind":"base","dependsOn":[],"files":{}}`, `pack.json in directory x declares id "y"`},
	{"missing id", "x", `{"packVersion":1,"name":"X","kind":"base","dependsOn":[],"files":{}}`, `pack.json in directory x declares id ""`},
	{"unsupported packVersion", "x", `{"packVersion":2,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`, `pack x: unsupported packVersion 2`},
	{"missing packVersion", "x", `{"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`, `pack x: unsupported packVersion 0`},
	{"negative zero packVersion", "x", `{"packVersion":-0,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`, `pack x: unsupported packVersion 0`},
	{"large packVersion", "x", `{"packVersion":1e21,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`, `pack x: unsupported packVersion 1e+21`},
	{"small packVersion", "x", `{"packVersion":1e-7,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`, `pack x: unsupported packVersion 1e-7`},
	{"overflowing packVersion", "x", `{"packVersion":1e400,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`, `pack x: unsupported packVersion Infinity`},
	{"unknown kind", "x", `{"packVersion":1,"id":"x","name":"X","kind":"dlc","dependsOn":[],"files":{}}`, `pack x: unknown kind "dlc"`},
	{"pack.json as a data file", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{"blocks":{"path":"pack.json","schema":"spec/schema/block.schema.json"}}}`, `pack x: file path "pack.json" must be a file name inside the pack directory`},
	{"path outside the pack directory", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{"pawns":{"path":"../pawns.json","schema":"spec/schema/pawn.schema.json"}}}`, `pack x: file path "../pawns.json" must be a file name inside the pack directory`},
	{"unsupported patch op", "x", `{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"patches":[{"op":"override","collection":"blocks","target":"a","id":"x-a","set":{}}]}`, `pack x patch x-a: unsupported op "override"`},
}

func TestDecodePackRejectsUnknownFields(t *testing.T) {
	// Mirrors "decodePack rejects unknown fields and bad values".
	for _, tc := range packDecodeCases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := DecodePack(tc.dir, []byte(tc.raw))
			if err == nil || err.Error() != tc.err {
				t.Fatalf("DecodePack error = %v, want %q", err, tc.err)
			}
		})
	}
	for _, raw := range []string{`{"packVersion":1,`, `{} {}`} {
		if _, err := DecodePack("x", []byte(raw)); err == nil || !strings.HasPrefix(err.Error(), "pack x: invalid JSON: ") {
			t.Fatalf("DecodePack(%s) error = %v, want the invalid JSON prefix", raw, err)
		}
	}
}

func TestDecodePackReadsEveryField(t *testing.T) {
	// Mirrors "decodePack reads every field". Null values are absent, as in the TS mirror.
	raw := `{"$schema":"../../schema/pack.schema.json","$comment":"c","packVersion":1,"id":"neon-heist","name":"Neon Heist","description":null,"kind":"homebrew","dependsOn":["speedrunners"],"defaultMode":"neon-heist-run","files":{"modes":{"path":"modes.json","schema":"spec/schema/mode.schema.json"},"blocks":null},"patches":[{"op":"extend","collection":"blocks","target":"data-haven","id":"neon-heist-data-vault","set":{"name":"Neon Heist Data Vault","assetRefs":null},"note":"n"}]}`
	pack, err := DecodePack("neon-heist", []byte(raw))
	if err != nil {
		t.Fatal(err)
	}
	if pack.ID != "neon-heist" || pack.Kind != PackKindHomebrew || pack.PackVersion != 1 || pack.Description != "" || pack.DefaultMode != "neon-heist-run" || pack.Comment != "c" {
		t.Fatalf("decoded header = %+v", pack)
	}
	if !reflect.DeepEqual(pack.DependsOn, []string{"speedrunners"}) || pack.Files.Blocks != nil || pack.Files.Get("modes") == nil || pack.Files.Get("modes").Path != "modes.json" {
		t.Fatalf("decoded files = %+v, dependsOn %v", pack.Files, pack.DependsOn)
	}
	if len(pack.Patches) != 1 || pack.Patches[0].Target != "data-haven" || pack.Patches[0].Note != "n" {
		t.Fatalf("decoded patches = %+v", pack.Patches)
	}
	var set any
	if err := json.Unmarshal(pack.Patches[0].Set, &set); err != nil || !reflect.DeepEqual(set, map[string]any{"name": "Neon Heist Data Vault", "assetRefs": nil}) {
		t.Fatalf("decoded set = %s (%v)", pack.Patches[0].Set, err)
	}
	if pack.Rules != nil || pack.Products != nil {
		t.Fatalf("absent rules/products decoded as %+v / %v", pack.Rules, pack.Products)
	}
}

// objectKeys returns the keys of a JSON object in document order.
func objectKeys(t *testing.T, raw json.RawMessage) []string {
	t.Helper()
	decoder := json.NewDecoder(bytes.NewReader(raw))
	if token, err := decoder.Token(); err != nil || token != json.Delim('{') {
		t.Fatalf("not an object: %s", raw)
	}
	var keys []string
	for decoder.More() {
		token, err := decoder.Token()
		if err != nil {
			t.Fatal(err)
		}
		keys = append(keys, token.(string))
		var skip json.RawMessage
		if err := decoder.Decode(&skip); err != nil {
			t.Fatal(err)
		}
	}
	return keys
}

func TestPackCollectionsMatchPackSchema(t *testing.T) {
	// Mirrors "pack collections match the pack schema".
	raw, err := os.ReadFile(filepath.Join(repoRootForTests(t), "spec", "schema", "pack.schema.json"))
	if err != nil {
		t.Fatal(err)
	}
	var schema struct {
		Properties struct {
			Files struct {
				Properties json.RawMessage `json:"properties"`
			} `json:"files"`
		} `json:"properties"`
		Defs map[string]struct {
			Properties struct {
				Schema struct {
					Const string `json:"const"`
				} `json:"schema"`
			} `json:"properties"`
		} `json:"$defs"`
	}
	if err := json.Unmarshal(raw, &schema); err != nil {
		t.Fatal(err)
	}
	if got := objectKeys(t, schema.Properties.Files.Properties); !reflect.DeepEqual(got, PackCollections) {
		t.Fatalf("pack.schema.json files properties = %v, want PackCollections %v", got, PackCollections)
	}
	var refs map[string]struct {
		Ref string `json:"$ref"`
	}
	if err := json.Unmarshal(schema.Properties.Files.Properties, &refs); err != nil {
		t.Fatal(err)
	}
	for _, collection := range PackCollections {
		def := strings.TrimPrefix(refs[collection].Ref, "#/$defs/")
		if got := schema.Defs[def].Properties.Schema.Const; got != packCollectionSchemas[collection] {
			t.Errorf("%s file schema const = %q, want %q", collection, got, packCollectionSchemas[collection])
		}
	}
}

func TestCanonicalPackClosures(t *testing.T) {
	// Mirrors "canonical pack closures". Reads spec/data/*/pack.json directly, without the manifest gate.
	dataDir := filepath.Join(repoRootForTests(t), "spec", "data")
	entries, err := os.ReadDir(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	packs := map[string]Pack{}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(dataDir, entry.Name(), "pack.json"))
		if err != nil {
			t.Fatal(err)
		}
		pack, err := DecodePack(entry.Name(), raw)
		if err != nil {
			t.Fatal(err)
		}
		packs[pack.ID] = pack
	}
	lookup := func(id string) (Pack, bool) {
		pack, ok := packs[id]
		return pack, ok
	}
	want := map[string][]string{
		"shared":        {"shared"},
		"speedrunners":  {"shared", "speedrunners"},
		"shadowraiders": {"shared", "speedrunners", "shadowraiders"},
		"neon-heist":    {"shared", "speedrunners", "neon-heist"},
	}
	if len(packs) != len(want) {
		t.Fatalf("spec/data holds %d packs, want %d (%v)", len(packs), len(want), want)
	}
	for root, ids := range want {
		order, err := PackLoadOrder(root, lookup)
		if err != nil {
			t.Fatal(err)
		}
		if got := packIDs(order); !reflect.DeepEqual(got, ids) {
			t.Errorf("closure(%s) = %v, want %v", root, got, ids)
		}
	}
	kinds := map[string]PackKind{"shared": PackKindLibrary, "speedrunners": PackKindBase, "shadowraiders": PackKindExpansion, "neon-heist": PackKindHomebrew}
	for id, kind := range kinds {
		if packs[id].Kind != kind {
			t.Errorf("pack %s kind = %s, want %s", id, packs[id].Kind, kind)
		}
	}
	for _, collection := range PackCollections {
		for id, pack := range packs {
			if file := pack.Files.Get(collection); file != nil && file.Schema != packCollectionSchemas[collection] {
				t.Errorf("pack %s %s schema = %s, want %s", id, collection, file.Schema, packCollectionSchemas[collection])
			}
		}
	}
	if _, err := PackLoadOrder("homebrew", lookup); err == nil || err.Error() != "unknown pack homebrew" {
		t.Fatalf("unknown root error = %v", err)
	}
}

// TestExpansionFieldsArePackIDs: the record expansion fields and mode expansions are open pack ids (T-DATA-032):
// each is a string constrained by pack.schema.json's packId pattern, with no closed enum of games. Mirrors
// "expansion fields are open pack ids".
func TestExpansionFieldsArePackIDs(t *testing.T) {
	schemaDir := filepath.Join(repoRootForTests(t), "spec", "schema")
	read := func(name string) map[string]any {
		t.Helper()
		raw, err := os.ReadFile(filepath.Join(schemaDir, name))
		if err != nil {
			t.Fatal(err)
		}
		var value map[string]any
		if err := json.Unmarshal(raw, &value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	field := func(value map[string]any, path ...string) map[string]any {
		t.Helper()
		for _, key := range path {
			next, ok := value[key].(map[string]any)
			if !ok {
				t.Fatalf("schema has no object at %s", strings.Join(path, "."))
			}
			value = next
		}
		return value
	}
	packID, _ := field(read("pack.schema.json"), "$defs", "packId")["pattern"].(string)
	if packID == "" {
		t.Fatal("pack.schema.json $defs.packId has no pattern")
	}
	sites := []struct {
		schema string
		path   []string
	}{
		{"block.schema.json", []string{"properties", "expansion"}},
		{"pawn.schema.json", []string{"properties", "expansion"}},
		{"control-card.schema.json", []string{"properties", "expansion"}},
		{"mode.schema.json", []string{"properties", "expansions", "items"}},
	}
	for _, site := range sites {
		got := field(read(site.schema), site.path...)
		if got["type"] != "string" || got["pattern"] != packID {
			t.Errorf("%s %s = %v, want type string and pattern %q", site.schema, strings.Join(site.path, "."), got, packID)
		}
		if _, closed := got["enum"]; closed {
			t.Errorf("%s %s still has a closed enum", site.schema, strings.Join(site.path, "."))
		}
	}
}

// Pack loader tests (T-DATA-035): the one pack pipeline of Load, LoadThreatsFrom and ResolvePacks, on temporary
// repositories whose manifests datatest derives (v2: one closure entry per pack.json; v1: the legacy layout).

type packLoaderPack struct {
	Fixture string                     `json:"fixture"`
	Pack    json.RawMessage            `json:"pack"`
	Files   map[string]json.RawMessage `json:"files"`
}

type packLoaderCase struct {
	Name     string                    `json:"name"`
	Manifest string                    `json:"manifest"`
	Packs    map[string]packLoaderPack `json:"packs"`
	Mutate   map[string]string         `json:"mutate"`
	Call     struct {
		Fn   string `json:"fn"`
		Pack string `json:"pack"`
		Mode string `json:"mode"`
	} `json:"call"`
	Expect struct {
		IDs           map[string][]string                   `json:"ids"`
		Mode          string                                `json:"mode"`
		Modes         []string                              `json:"modes"`
		Threats       []string                              `json:"threats"`
		Contains      map[string]map[string]json.RawMessage `json:"contains"`
		Error         string                                `json:"error"`
		ErrorContains string                                `json:"errorContains"`
		NewGame       *packLoaderNewGame                    `json:"newGame"`
	} `json:"expect"`
}

// packLoaderNewGame is a case's constructor check: NewGame on the loaded GameData fails with exactly Error.
type packLoaderNewGame struct {
	PlayerNames      []string `json:"playerNames"`
	Seed             uint64   `json:"seed"`
	AllowProvisional bool     `json:"allowProvisional"`
	Error            string   `json:"error"`
}

// NewGameForLoaderCases runs engine.NewGame for the loader cases' constructor checks (addendum d10). The engine
// imports this package, so packs_engine_test.go (package data_test) installs it from init; it is test-only.
var NewGameForLoaderCases func(gd *domain.GameData, playerNames []string, seed uint64, allowProvisional bool) error

// loaderCaseMessage replaces the temporary spec/data directory in a loader error with <specData> and writes the
// paths under it with forward slashes, so vectors pin which pack's file a message names on every platform.
func loaderCaseMessage(err error, specDataDir string) string {
	parts := strings.Split(err.Error(), specDataDir)
	for i := 1; i < len(parts); i++ {
		end := strings.IndexAny(parts[i], ": ")
		if end < 0 {
			end = len(parts[i])
		}
		parts[i] = strings.ReplaceAll(parts[i][:end], `\`, "/") + parts[i][end:]
	}
	return strings.Join(parts, "<specData>")
}

type packLoaderGolden struct {
	Comment  string                    `json:"$comment"`
	Fixtures map[string]packLoaderPack `json:"fixtures"`
	Cases    []packLoaderCase          `json:"cases"`
}

func readPackLoaderGolden(t *testing.T) packLoaderGolden {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(repoRootForTests(t), "golden", "pack-loader-cases.json"))
	if err != nil {
		t.Fatal(err)
	}
	var golden packLoaderGolden
	if err := decodeStrict(raw, &golden); err != nil {
		t.Fatal(err)
	}
	if golden.Comment == "" || len(golden.Cases) == 0 {
		t.Fatal("golden/pack-loader-cases.json needs a $comment and cases")
	}
	return golden
}

// buildPackLoaderRepo writes a case's temporary repository and manifest, applies its mutation and returns its
// spec/data directory.
func buildPackLoaderRepo(t *testing.T, golden packLoaderGolden, c packLoaderCase) string {
	t.Helper()
	root := datatest.TempRepo(t)
	dirs := make([]string, 0, len(c.Packs))
	for dir := range c.Packs {
		dirs = append(dirs, dir)
	}
	slices.Sort(dirs)
	for _, dir := range dirs {
		spec := c.Packs[dir]
		var pack any
		files := map[string]json.RawMessage{}
		if spec.Fixture != "" {
			fixture, ok := golden.Fixtures[spec.Fixture]
			if !ok {
				t.Fatalf("unknown fixture %s", spec.Fixture)
			}
			decodeTree(t, fixture.Pack, &pack)
			for name, raw := range fixture.Files {
				files[name] = raw
			}
		}
		if spec.Pack != nil {
			var patch any
			decodeTree(t, spec.Pack, &patch)
			pack = mergePatch(pack, patch)
			if patch == nil {
				pack = nil
			}
		}
		for name, raw := range spec.Files {
			if string(raw) == "null" {
				delete(files, name)
			} else {
				files[name] = raw
			}
		}
		if pack != nil {
			raw, err := json.MarshalIndent(pack, "", "  ")
			if err != nil {
				t.Fatal(err)
			}
			datatest.WriteFile(t, filepath.Join(root, "spec", "data", dir, "pack.json"), raw)
		}
		for name, raw := range files {
			datatest.WriteFile(t, filepath.Join(root, "spec", "data", dir, name), raw)
		}
	}
	if c.Manifest == "v1" {
		datatest.WriteManifestV1(t, root, dirs...)
	} else {
		datatest.WriteManifestV2(t, root)
	}
	for kind, path := range c.Mutate {
		target := filepath.Join(root, filepath.FromSlash(path))
		switch kind {
		case "stale":
			raw, err := os.ReadFile(target)
			if err != nil {
				t.Fatal(err)
			}
			datatest.WriteFile(t, target, append(raw, '\n'))
		case "unlisted":
			datatest.Unlist(t, root, path)
		case "delete":
			if err := os.Remove(target); err != nil {
				t.Fatal(err)
			}
		default:
			t.Fatalf("unknown mutation %s", kind)
		}
	}
	return datatest.SpecData(root)
}

// jsonSubset reports whether want matches got: objects by every key of want, arrays element-wise with equal
// length, scalars by equality (numbers as float64).
func jsonSubset(want, got any) bool {
	switch w := want.(type) {
	case map[string]any:
		g, ok := got.(map[string]any)
		if !ok {
			return false
		}
		for key, value := range w {
			if !jsonSubset(value, g[key]) {
				return false
			}
		}
		return true
	case []any:
		g, ok := got.([]any)
		if !ok || len(g) != len(w) {
			return false
		}
		for i := range w {
			if !jsonSubset(w[i], g[i]) {
				return false
			}
		}
		return true
	}
	return reflect.DeepEqual(want, got)
}

// gameDataRecords returns a GameData's play collections as JSON trees, by collection.
func gameDataRecords(t *testing.T, gd *domain.GameData) map[string][]any {
	t.Helper()
	out := map[string][]any{}
	for collection, records := range map[string]any{
		"blocks": gd.Blocks, "pawns": gd.Pawns, "cards": gd.Cards, "controlCards": gd.ControlCards, "threats": gd.Threats, "missions": gd.Missions,
	} {
		raw, err := json.Marshal(records)
		if err != nil {
			t.Fatal(err)
		}
		var list []any
		if err := json.Unmarshal(raw, &list); err != nil {
			t.Fatal(err)
		}
		out[collection] = list
	}
	return out
}

func jsonIDs(trees []any) []string {
	ids := []string{}
	for _, tree := range trees {
		id, _ := tree.(map[string]any)["id"].(string)
		ids = append(ids, id)
	}
	return ids
}

func runPackLoaderCase(t *testing.T, golden packLoaderGolden, c packLoaderCase) {
	t.Helper()
	dir := buildPackLoaderRepo(t, golden, c)
	var gd *domain.GameData
	var threats []domain.Threat
	var err error
	switch c.Call.Fn {
	case "load":
		gd, err = Load(dir, c.Call.Pack)
	case "loadMode":
		gd, err = Load(dir, c.Call.Pack, c.Call.Mode)
	case "loadThreats":
		threats, err = LoadThreatsFrom(dir, c.Call.Pack)
	default:
		t.Fatalf("unknown call %s", c.Call.Fn)
	}
	switch {
	case c.Expect.Error != "":
		if err == nil || loaderCaseMessage(err, dir) != c.Expect.Error {
			t.Fatalf("error = %v, want %q", err, c.Expect.Error)
		}
		return
	case c.Expect.ErrorContains != "":
		if err == nil || !strings.Contains(loaderCaseMessage(err, dir), c.Expect.ErrorContains) {
			t.Fatalf("error = %v, want one containing %q", err, c.Expect.ErrorContains)
		}
		return
	case err != nil:
		t.Fatal(err)
	}
	if c.Call.Fn == "loadThreats" {
		got := recordIDs(threats, func(r domain.Threat) string { return r.ID })
		if !reflect.DeepEqual(got, orEmpty(c.Expect.Threats)) {
			t.Fatalf("threats = %v, want %v", got, c.Expect.Threats)
		}
		return
	}
	records := gameDataRecords(t, gd)
	for _, collection := range PackPlayCollections {
		if got := jsonIDs(records[collection]); !reflect.DeepEqual(got, orEmpty(c.Expect.IDs[collection])) {
			t.Errorf("%s ids = %v, want %v", collection, got, orEmpty(c.Expect.IDs[collection]))
		}
	}
	for collection := range c.Expect.IDs {
		if !slices.Contains(PackPlayCollections, collection) {
			t.Errorf("expected ids name unknown collection %s", collection)
		}
	}
	if gd.Mode.ID != c.Expect.Mode {
		t.Errorf("mode = %s, want %s", gd.Mode.ID, c.Expect.Mode)
	}
	if got := recordIDs(gd.Modes, func(r domain.Mode) string { return r.ID }); !reflect.DeepEqual(got, orEmpty(c.Expect.Modes)) {
		t.Errorf("modes = %v, want %v", got, c.Expect.Modes)
	}
	for collection, byID := range c.Expect.Contains {
		for id, raw := range byID {
			var want any
			if err := json.Unmarshal(raw, &want); err != nil {
				t.Fatal(err)
			}
			found := false
			for _, tree := range records[collection] {
				if tree.(map[string]any)["id"] == id {
					found = true
					if !jsonSubset(want, tree) {
						t.Errorf("%s %s = %v, want it to contain %s", collection, id, tree, raw)
					}
				}
			}
			if !found {
				t.Errorf("%s %s not loaded", collection, id)
			}
		}
	}
	if ng := c.Expect.NewGame; ng != nil {
		if NewGameForLoaderCases == nil {
			t.Fatal("NewGameForLoaderCases is not installed")
		}
		if err := NewGameForLoaderCases(gd, ng.PlayerNames, ng.Seed, ng.AllowProvisional); err == nil || err.Error() != ng.Error {
			t.Fatalf("NewGame = %v, want %q", err, ng.Error)
		}
	}
}

func TestPackLoaderCases(t *testing.T) {
	// Mirrors "pack loader cases".
	golden := readPackLoaderGolden(t)
	for _, c := range golden.Cases {
		t.Run(c.Name, func(t *testing.T) { runPackLoaderCase(t, golden, c) })
	}
}

// runNamedPackLoaderCase runs one vector of golden/pack-loader-cases.json by name.
func runNamedPackLoaderCase(t *testing.T, name string) {
	t.Helper()
	golden := readPackLoaderGolden(t)
	for _, c := range golden.Cases {
		if c.Name == name {
			runPackLoaderCase(t, golden, c)
			return
		}
	}
	t.Fatalf("golden/pack-loader-cases.json has no case %q", name)
}

func TestLoadModeKeepsHomebrewOutOfOfficialModes(t *testing.T) {
	// Mirrors "loadMode keeps homebrew out of official modes": a loaded homebrew pack never alters a mode that does
	// not play it (D3), while its own mode plays its records.
	runNamedPackLoaderCase(t, "homebrew stays out of official modes")
	runNamedPackLoaderCase(t, "homebrew card expands homebrew and library behaviours")
}

// canonicalPackRepo returns the spec/data directory of a temporary copy of the canonical data under a v2 manifest.
func canonicalPackRepo(t *testing.T) string {
	t.Helper()
	root := datatest.CopyCanonical(t)
	datatest.WriteManifestV2(t, root)
	return datatest.SpecData(root)
}

func TestPackLoadMatchesLegacyLoad(t *testing.T) {
	// Mirrors "pack load matches the legacy load": the canonical data loads identically through the pack path (v2
	// manifest, dependency closure, play set) and through the legacy descriptor (v1 manifest, no pack.json).
	v2 := canonicalPackRepo(t)
	legacyRoot := datatest.CopyCanonical(t)
	datatest.RemovePackDescriptors(t, legacyRoot)
	datatest.WriteManifestV1(t, legacyRoot, "speedrunners", "shadowraiders")
	v1 := datatest.SpecData(legacyRoot)
	order, err := ResolvePacks(v2, "speedrunners")
	if err != nil || !reflect.DeepEqual(packIDs(order), []string{"shared", "speedrunners"}) || order[1].legacy {
		t.Fatalf("v2 load order = %v, %v", packIDs(order), err)
	}
	if order, err = ResolvePacks(v1, "speedrunners"); err != nil || !reflect.DeepEqual(packIDs(order), []string{"speedrunners"}) || !order[0].legacy {
		t.Fatalf("v1 load order = %v, %v", packIDs(order), err)
	}
	for _, mode := range []string{"", "speedrunners-quick-match"} {
		got, err := Load(v2, "speedrunners", mode)
		if err != nil {
			t.Fatal(err)
		}
		want, err := Load(v1, "speedrunners", mode)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("mode %q: the pack load differs from the legacy load", mode)
		}
	}
	got, err := LoadThreatsFrom(v2, "shadowraiders")
	if err != nil {
		t.Fatal(err)
	}
	want, err := LoadThreatsFrom(v1, "shadowraiders")
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("threats: pack %v, legacy %v (%v)", got, want, err)
	}
}

func TestLoadModeRecomposesPlaySet(t *testing.T) {
	// Mirrors "loadMode recomposes the play set": Outbreak plays Speedrunners with the one block
	// Shadowraiders lends it (Central Core 02), and Modes lists every modes record of the closure.
	dir := canonicalPackRepo(t)
	gd, err := Load(dir, "shadowraiders", "outbreak")
	if err != nil {
		t.Fatal(err)
	}
	speedrunners, err := Load(dir, "speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	shadowraiders, err := Load(dir, "shadowraiders")
	if err != nil {
		t.Fatal(err)
	}
	blocks := slices.DeleteFunc(slices.Clone(speedrunners.Blocks), func(b domain.Block) bool { return b.IsCentralCore })
	if !reflect.DeepEqual(gd.Blocks, append(blocks, slices.DeleteFunc(slices.Clone(shadowraiders.Blocks), func(b domain.Block) bool { return !b.IsCentralCore })...)) || !reflect.DeepEqual(gd.Pawns, speedrunners.Pawns) || !reflect.DeepEqual(gd.Cards, speedrunners.Cards) {
		t.Fatal("outbreak does not play Speedrunners with Central Core 02")
	}
	if len(gd.Threats) != 0 {
		t.Fatalf("threats = %v, want none", gd.Threats)
	}
	war, err := Load(dir, "shadowraiders", "total-war")
	if err != nil {
		t.Fatal(err)
	}
	if len(war.Blocks) != len(speedrunners.Blocks)+len(shadowraiders.Blocks) || len(war.Pawns) != len(speedrunners.Pawns)+len(shadowraiders.Pawns) || len(war.Cards) != len(speedrunners.Cards)+len(shadowraiders.Cards) || !reflect.DeepEqual(war.Threats, shadowraiders.Threats) {
		t.Fatal("total-war does not play the records of both packs")
	}
	if gd.Mode.ID != "outbreak" {
		t.Fatalf("mode = %s", gd.Mode.ID)
	}
	modes := recordIDs(gd.Modes, func(r domain.Mode) string { return r.ID })
	if len(modes) < 2 || modes[0] != "speedrunners-quick-match" || !slices.Contains(modes, "outbreak") {
		t.Fatalf("modes = %v, want the closure's modes records in load order", modes)
	}
}

func TestLoadShadowraidersPlaysOnlyItsOwnRecords(t *testing.T) {
	// Mirrors "Shadowraiders plays only its own records" (D12).
	gd, err := Load(canonicalPackRepo(t), "shadowraiders")
	if err != nil {
		t.Fatal(err)
	}
	if got := []int{len(gd.Blocks), len(gd.Pawns), len(gd.Cards), len(gd.ControlCards), len(gd.Threats)}; !reflect.DeepEqual(got, []int{24, 16, 54, 18, 13}) {
		t.Fatalf("record counts = %v", got)
	}
	cores := slices.DeleteFunc(slices.Clone(gd.Blocks), func(b domain.Block) bool { return !b.IsCentralCore })
	if got := recordIDs(cores, func(b domain.Block) string { return b.ID }); !reflect.DeepEqual(got, []string{"central-core-02"}) {
		t.Fatalf("cores = %v", got)
	}
}

func TestCanonicalDataLoadsThroughThePackPath(t *testing.T) {
	// Mirrors "canonical data loads through the pack path": the canonical manifest is v2 (T-DATA-036), so the
	// loaders resolve the canonical closures from the pack.json files, never the legacy descriptor.
	dir, err := FindSpecDir()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		root string
		want []string
	}{
		{"speedrunners", []string{"shared", "speedrunners"}},
		{"shadowraiders", []string{"shared", "speedrunners", "shadowraiders"}},
	} {
		order, err := ResolvePacks(dir, tc.root)
		if err != nil || !reflect.DeepEqual(packIDs(order), tc.want) || order[len(order)-1].legacy {
			t.Fatalf("ResolvePacks(%s) = %v, %v; want the pack-path closure %v", tc.root, packIDs(order), err, tc.want)
		}
	}
	gd, err := LoadMode("shadowraiders", "outbreak")
	if err != nil || len(gd.Blocks) == 0 || len(gd.Threats) != 0 {
		t.Fatalf("LoadMode(shadowraiders, outbreak) = %v", err)
	}
	if gd, err := LoadDefault("shadowraiders"); err != nil || gd.Mode.ID != "shadowraiders" {
		t.Fatalf("LoadDefault(shadowraiders) = %v", err)
	}
}

func TestV1ManifestBesideCanonicalPackDescriptorsIsRejected(t *testing.T) {
	// Mirrors "a v1 manifest beside the canonical pack.json files is rejected": loader case 7 against a copy of the
	// canonical data. The guard is on in every loader entry point (T-DATA-036), so canonical data never silently
	// falls back to the legacy descriptor.
	root := datatest.CopyCanonical(t)
	datatest.WriteManifestV1(t, root, "speedrunners", "shadowraiders")
	dir := datatest.SpecData(root)
	want := func(pack string) string {
		return "spec validation manifest v1 cannot validate spec/data/" + pack + "/pack.json; " + manifestHint
	}
	if _, err := Load(dir, "speedrunners"); err == nil || err.Error() != want("speedrunners") {
		t.Fatalf("Load(speedrunners) = %v, want %q", err, want("speedrunners"))
	}
	if _, err := LoadThreatsFrom(dir, "shadowraiders"); err == nil || err.Error() != want("shadowraiders") {
		t.Fatalf("LoadThreatsFrom(shadowraiders) = %v, want %q", err, want("shadowraiders"))
	}
	if _, err := ResolvePacks(dir, "speedrunners"); err == nil || err.Error() != want("speedrunners") {
		t.Fatalf("ResolvePacks(speedrunners) = %v, want %q", err, want("speedrunners"))
	}
}

func fixtureSpecDir(t *testing.T) string {
	t.Helper()
	return filepath.Join(repoRootForTests(t), "spec", "fixtures", "provisional-v1", "spec", "data")
}

// legacyCollections lists the collections a resolved descriptor declares.
func legacyCollections(pack Pack) []string {
	var out []string
	for _, collection := range PackCollections {
		if pack.Files.Get(collection) != nil {
			out = append(out, collection)
		}
	}
	return out
}

func TestLoadRegressionUsesLegacyDescriptor(t *testing.T) {
	// Mirrors "loadRegression uses the legacy descriptor": the frozen corpus (v1 manifest, no pack.json, no shared
	// directory) resolves to the synthesized descriptor declaring only the files it has.
	order, err := ResolvePacks(fixtureSpecDir(t), "speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	if len(order) != 1 || order[0].ID != "speedrunners" || !order[0].legacy || order[0].Kind != PackKindBase {
		t.Fatalf("frozen load order = %+v", order)
	}
	if got := legacyCollections(order[0]); !reflect.DeepEqual(got, []string{"blocks", "pawns", "cards", "mode", "modes"}) {
		t.Fatalf("frozen speedrunners collections = %v", got)
	}
	gd, err := LoadRegression("speedrunners")
	if err != nil || len(gd.Blocks) == 0 || gd.RegressionFixture != "provisional-v1" {
		t.Fatalf("LoadRegression = %v", err)
	}
}

func TestLoadThreatsRegressionUsesLegacyDescriptor(t *testing.T) {
	// Mirrors "loadThreats regression uses the legacy descriptor".
	order, err := ResolvePacks(fixtureSpecDir(t), "shadowraiders")
	if err != nil {
		t.Fatal(err)
	}
	if len(order) != 1 || !order[0].legacy {
		t.Fatalf("frozen load order = %+v", order)
	}
	if got := legacyCollections(order[0]); !reflect.DeepEqual(got, []string{"controlCards", "threats", "missions", "modes"}) {
		t.Fatalf("frozen shadowraiders collections = %v", got)
	}
	threats, err := LoadThreats("shadowraiders", true)
	if err != nil {
		t.Fatal(err)
	}
	if got := recordIDs(threats, func(r domain.Threat) string { return r.ID }); !reflect.DeepEqual(got, []string{"guard"}) {
		t.Fatalf("frozen threats = %v", got)
	}
}

func TestResolvedPackFilesLiveInTheirPackDirectory(t *testing.T) {
	// Mirrors "resolved pack files live in their pack directory": every file a resolved descriptor declares,
	// synthesized legacy descriptors included, is spec/data/<pack>/<path>, so a consumer of ResolvePacks can map
	// descriptors to files. A v1 root reads the shared behaviours library without declaring it.
	for _, dir := range []string{filepath.Join(repoRootForTests(t), "spec", "data"), fixtureSpecDir(t)} {
		for _, root := range []string{"speedrunners", "shadowraiders"} {
			order, err := ResolvePacks(dir, root)
			if err != nil {
				t.Fatal(err)
			}
			for _, pack := range order {
				for _, collection := range PackCollections {
					file := pack.Files.Get(collection)
					if file == nil {
						continue
					}
					if _, err := os.Stat(filepath.Join(dir, pack.ID, file.Path)); err != nil {
						t.Errorf("%s: pack %s declares %s %s outside its directory: %v", dir, pack.ID, collection, file.Path, err)
					}
				}
			}
		}
	}
}
