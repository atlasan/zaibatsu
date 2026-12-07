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
)

// Content-pack descriptor, load-order and composition tests (ADR-0028, T-DATA-031, T-DATA-033). Mirrors
// impl/ts/src/data/packs.test.ts.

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
	// Mirrors "canonical pack closures". Reads spec/data/*/pack.json directly: the loaders do not read packs yet.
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
	kinds := map[string]PackKind{"shared": PackKindLibrary, "speedrunners": PackKindBase, "shadowraiders": PackKindExpansion}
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
