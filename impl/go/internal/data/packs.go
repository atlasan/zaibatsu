package data

// Content packs (ADR-0028, T-DATA-031). A pack is a directory spec/data/<id>/ with a pack.json descriptor:
// identity, kind, dependencies, data files by collection, extend patches and rule docs. This file is the
// pure core: strict descriptor decode, the dependency load order and the composition of a closure's raw
// records into one play set (T-DATA-033). It reads no files: the loaders (manifest.go, data.go) read the declared
// files through the validation manifest and compose them here (T-DATA-035). Mirrors impl/ts/src/data/packs.ts, with
// the same error messages.

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
)

// PackKind is a pack's role. Kinds affect validation only; the loader treats every kind alike, except that a
// library cannot be a load root.
type PackKind string

const (
	PackKindBase      PackKind = "base"
	PackKindExpansion PackKind = "expansion"
	PackKindPromo     PackKind = "promo"
	PackKindHomebrew  PackKind = "homebrew"
	PackKindLibrary   PackKind = "library"
)

var packKinds = []PackKind{PackKindBase, PackKindExpansion, PackKindPromo, PackKindHomebrew, PackKindLibrary}

// PackFile is one declared data file: a file name inside the pack directory and the schema it validates against.
type PackFile struct {
	Path   string `json:"path"`
	Schema string `json:"schema"`
}

// PackFiles holds a pack's data files by collection, one field per entry of PackCollections.
type PackFiles struct {
	Behaviours   *PackFile `json:"behaviours,omitempty"`
	Blocks       *PackFile `json:"blocks,omitempty"`
	Pawns        *PackFile `json:"pawns,omitempty"`
	Cards        *PackFile `json:"cards,omitempty"`
	Mode         *PackFile `json:"mode,omitempty"`
	ControlCards *PackFile `json:"controlCards,omitempty"`
	Threats      *PackFile `json:"threats,omitempty"`
	Missions     *PackFile `json:"missions,omitempty"`
	Modes        *PackFile `json:"modes,omitempty"`
}

// PackPatch is one extend patch: a new record built from a target record by an RFC 7396 merge (T-DATA-033).
type PackPatch struct {
	Op         string          `json:"op"`
	Collection string          `json:"collection"`
	Target     string          `json:"target"`
	ID         string          `json:"id"`
	Set        json.RawMessage `json:"set"`
	Note       string          `json:"note,omitempty"`
}

// PackRules names a pack's rule prefix and its tracked transcripts; the landing doc is DOCS/rules/<id>.md.
type PackRules struct {
	Prefix      string   `json:"prefix"`
	Transcripts []string `json:"transcripts"`
}

// Pack is a decoded spec/data/<id>/pack.json.
type Pack struct {
	SchemaRef   string      `json:"$schema,omitempty"`
	Comment     string      `json:"$comment,omitempty"`
	PackVersion int         `json:"packVersion"`
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Description string      `json:"description,omitempty"`
	Kind        PackKind    `json:"kind"`
	DependsOn   []string    `json:"dependsOn"`
	Products    []string    `json:"products,omitempty"`
	DefaultMode string      `json:"defaultMode,omitempty"`
	Files       PackFiles   `json:"files"`
	Patches     []PackPatch `json:"patches,omitempty"`
	Rules       *PackRules  `json:"rules,omitempty"`
	// legacy marks the descriptor synthesized for a v1 manifest (T-DATA-035).
	legacy bool
}

// PackCollections is the canonical collection order: the legacy loader read order with behaviours first. It
// equals the property order of pack.schema.json "files" (TestPackCollectionsMatchPackSchema).
var PackCollections = []string{"behaviours", "blocks", "pawns", "cards", "mode", "controlCards", "threats", "missions", "modes"}

// Get returns the declared file of a collection, or nil.
func (f PackFiles) Get(collection string) *PackFile {
	switch collection {
	case "behaviours":
		return f.Behaviours
	case "blocks":
		return f.Blocks
	case "pawns":
		return f.Pawns
	case "cards":
		return f.Cards
	case "mode":
		return f.Mode
	case "controlCards":
		return f.ControlCards
	case "threats":
		return f.Threats
	case "missions":
		return f.Missions
	case "modes":
		return f.Modes
	}
	return nil
}

func (f *PackFiles) set(collection string, file *PackFile) {
	switch collection {
	case "behaviours":
		f.Behaviours = file
	case "blocks":
		f.Blocks = file
	case "pawns":
		f.Pawns = file
	case "cards":
		f.Cards = file
	case "mode":
		f.Mode = file
	case "controlCards":
		f.ControlCards = file
	case "threats":
		f.Threats = file
	case "missions":
		f.Missions = file
	case "modes":
		f.Modes = file
	}
}

// packFileName is pack.schema.json $defs.fileName: a file directly in the pack directory.
var packFileName = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*\.json$`)

// packFieldType is the JSON shape a descriptor field must have.
type packFieldType int

const (
	packTypeString packFieldType = iota
	packTypeNumber
	packTypeStrings
	packTypeAny
	packTypeObject  // fields checked by the nested shape
	packTypeObjects // array of objects, each checked by the nested shape
)

type packField struct {
	typ    packFieldType
	nested map[string]packField
}

var (
	packFileShape  = map[string]packField{"path": {typ: packTypeString}, "schema": {typ: packTypeString}}
	packFilesShape = func() map[string]packField {
		shape := map[string]packField{}
		for _, collection := range PackCollections {
			shape[collection] = packField{typ: packTypeObject, nested: packFileShape}
		}
		return shape
	}()
	packPatchShape = map[string]packField{
		"op": {typ: packTypeString}, "collection": {typ: packTypeString}, "target": {typ: packTypeString}, "id": {typ: packTypeString},
		"set": {typ: packTypeAny}, "note": {typ: packTypeString},
	}
	packRulesShape = map[string]packField{"prefix": {typ: packTypeString}, "transcripts": {typ: packTypeStrings}}
	packShape      = map[string]packField{
		"$schema": {typ: packTypeString}, "$comment": {typ: packTypeString}, "packVersion": {typ: packTypeNumber},
		"id": {typ: packTypeString}, "name": {typ: packTypeString}, "description": {typ: packTypeString}, "kind": {typ: packTypeString},
		"dependsOn": {typ: packTypeStrings}, "products": {typ: packTypeStrings}, "defaultMode": {typ: packTypeString},
		"files":   {typ: packTypeObject, nested: packFilesShape},
		"patches": {typ: packTypeObjects, nested: packPatchShape},
		"rules":   {typ: packTypeObject, nested: packRulesShape},
	}
)

// checkPackShape rejects unknown keys and wrongly typed values. Keys are visited in sorted (byte) order and
// children are checked before the next key, so both mirrors report the same first error. Null is absent.
func checkPackShape(dir string, value map[string]any, shape map[string]packField, path string) error {
	keys := make([]string, 0, len(value))
	for key := range value {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		field, ok := shape[key]
		if !ok {
			return fmt.Errorf("pack %s: unknown field \"%s\"", dir, key)
		}
		item := value[key]
		if item == nil {
			continue
		}
		where := key
		if path != "" {
			where = path + "." + key
		}
		switch field.typ {
		case packTypeString:
			if _, ok := item.(string); !ok {
				return packWrongType(dir, where)
			}
		case packTypeNumber:
			if _, ok := item.(json.Number); !ok {
				return packWrongType(dir, where)
			}
		case packTypeStrings:
			list, ok := item.([]any)
			if !ok {
				return packWrongType(dir, where)
			}
			for index, entry := range list {
				if _, ok := entry.(string); !ok {
					return packWrongType(dir, where+"["+strconv.Itoa(index)+"]")
				}
			}
		case packTypeObject:
			object, ok := item.(map[string]any)
			if !ok {
				return packWrongType(dir, where)
			}
			if err := checkPackShape(dir, object, field.nested, where); err != nil {
				return err
			}
		case packTypeObjects:
			list, ok := item.([]any)
			if !ok {
				return packWrongType(dir, where)
			}
			for index, entry := range list {
				at := where + "[" + strconv.Itoa(index) + "]"
				object, ok := entry.(map[string]any)
				if !ok {
					return packWrongType(dir, at)
				}
				if err := checkPackShape(dir, object, field.nested, at); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func packWrongType(dir, at string) error {
	return fmt.Errorf("pack %s: field \"%s\" has the wrong type", dir, at)
}

func packStringField(value map[string]any, key string) string {
	text, _ := value[key].(string)
	return text
}

func packStringList(value map[string]any, key string) []string {
	list, _ := value[key].([]any)
	if list == nil {
		return nil
	}
	out := make([]string, 0, len(list))
	for _, entry := range list {
		out = append(out, entry.(string))
	}
	return out
}

// formatPackNumber prints a JSON number exactly as the TS mirror's String(Number(text)) does
// (Number.prototype.toString): overflow is Infinity or -Infinity, -0 is 0, magnitudes from 1e-6 up to but
// excluding 1e21 use plain notation, and every other value uses the shortest exponent form such as 1e+21 or 1e-7.
func formatPackNumber(number json.Number) string {
	value, _ := strconv.ParseFloat(number.String(), 64)
	switch {
	case math.IsInf(value, 1):
		return "Infinity"
	case math.IsInf(value, -1):
		return "-Infinity"
	case value == 0:
		return "0"
	}
	if magnitude := math.Abs(value); magnitude >= 1e-6 && magnitude < 1e21 {
		return strconv.FormatFloat(value, 'f', -1, 64)
	}
	mantissa, exponent, _ := strings.Cut(strconv.FormatFloat(value, 'e', -1, 64), "e")
	sign, digits := exponent[:1], strings.TrimLeft(exponent[1:], "0")
	return mantissa + "e" + sign + digits
}

// DecodePack decodes the pack.json found in directory dir strictly: unknown keys (top level, files, file
// entries, rules, patches) and wrongly typed values are rejected, the id must equal dir, packVersion must be 1,
// the kind must be known, every file path must be a file name inside the pack directory and every patch op
// must be extend. Schema and per-kind rules are tools/pack-lib.ts's job.
func DecodePack(dir string, raw []byte) (Pack, error) {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	var tree any
	if err := decodeWhole(decoder, &tree); err != nil {
		return Pack{}, fmt.Errorf("pack %s: invalid JSON: %w", dir, err)
	}
	value, ok := tree.(map[string]any)
	if !ok {
		return Pack{}, fmt.Errorf("pack %s: pack.json must be a JSON object", dir)
	}
	if err := checkPackShape(dir, value, packShape, ""); err != nil {
		return Pack{}, err
	}
	pack := Pack{
		SchemaRef:   packStringField(value, "$schema"),
		Comment:     packStringField(value, "$comment"),
		ID:          packStringField(value, "id"),
		Name:        packStringField(value, "name"),
		Description: packStringField(value, "description"),
		Kind:        PackKind(packStringField(value, "kind")),
		DependsOn:   packStringList(value, "dependsOn"),
		Products:    packStringList(value, "products"),
		DefaultMode: packStringField(value, "defaultMode"),
	}
	if pack.DependsOn == nil {
		pack.DependsOn = []string{}
	}
	if pack.ID != dir {
		return Pack{}, fmt.Errorf("pack.json in directory %s declares id \"%s\"", dir, pack.ID)
	}
	version, _ := value["packVersion"].(json.Number)
	if version.String() == "" {
		version = "0"
	}
	if number, err := version.Float64(); err != nil || number != 1 {
		return Pack{}, fmt.Errorf("pack %s: unsupported packVersion %s", pack.ID, formatPackNumber(version))
	}
	pack.PackVersion = 1
	if !slices.Contains(packKinds, pack.Kind) {
		return Pack{}, fmt.Errorf("pack %s: unknown kind \"%s\"", pack.ID, pack.Kind)
	}
	files, _ := value["files"].(map[string]any)
	for _, collection := range PackCollections {
		entry, ok := files[collection].(map[string]any)
		if !ok {
			continue
		}
		file := &PackFile{Path: packStringField(entry, "path"), Schema: packStringField(entry, "schema")}
		if file.Path == "pack.json" || !packFileName.MatchString(file.Path) {
			return Pack{}, fmt.Errorf("pack %s: file path \"%s\" must be a file name inside the pack directory", pack.ID, file.Path)
		}
		pack.Files.set(collection, file)
	}
	patches, _ := value["patches"].([]any)
	for _, item := range patches {
		entry := item.(map[string]any)
		patch := PackPatch{
			Op: packStringField(entry, "op"), Collection: packStringField(entry, "collection"), Target: packStringField(entry, "target"),
			ID: packStringField(entry, "id"), Note: packStringField(entry, "note"),
		}
		if patch.Op != "extend" {
			return Pack{}, fmt.Errorf("pack %s patch %s: unsupported op \"%s\"", pack.ID, patch.ID, patch.Op)
		}
		if set, ok := entry["set"]; ok && set != nil {
			raw, err := json.Marshal(set)
			if err != nil {
				return Pack{}, fmt.Errorf("pack %s patch %s: %w", pack.ID, patch.ID, err)
			}
			patch.Set = raw
		}
		pack.Patches = append(pack.Patches, patch)
	}
	if rules, ok := value["rules"].(map[string]any); ok {
		pack.Rules = &PackRules{Prefix: packStringField(rules, "prefix"), Transcripts: packStringList(rules, "transcripts")}
	}
	return pack, nil
}

// PackLoadOrder returns the dependency closure of root in load order: depth-first post-order over dependsOn in
// declared order, each pack once, root last. lookup reports whether a pack id exists.
func PackLoadOrder(root string, lookup func(id string) (Pack, bool)) ([]Pack, error) {
	order := []Pack{}
	done := map[string]bool{}
	var stack []string
	var visit func(id, parent string) error
	visit = func(id, parent string) error {
		if done[id] {
			return nil
		}
		if at := slices.Index(stack, id); at >= 0 {
			cycle := append(slices.Clone(stack[at:]), id)
			return fmt.Errorf("pack dependency cycle: %s", strings.Join(cycle, " -> "))
		}
		pack, ok := lookup(id)
		if !ok {
			if parent == "" {
				return fmt.Errorf("unknown pack %s", id)
			}
			return fmt.Errorf("pack %s depends on unknown pack %s", parent, id)
		}
		stack = append(stack, id)
		for _, dependency := range pack.DependsOn {
			if err := visit(dependency, id); err != nil {
				return err
			}
		}
		stack = stack[:len(stack)-1]
		done[id] = true
		order = append(order, pack)
		return nil
	}
	if err := visit(root, ""); err != nil {
		return nil, err
	}
	return order, nil
}

// PackRecords holds one pack's raw record trees by collection, in file order: JSON decoded with UseNumber, as
// the loaders read them. The "mode" collection holds the single tree of the pack's mode file (a one-element
// list). Collections outside PackCollections are ignored.
type PackRecords map[string][]any

// Composition is the result of ComposePacks: what one mode of one load root puts in play.
type Composition struct {
	// Order is the load order (the root's dependency closure, root last).
	Order []string
	// PlayPacks are the packs whose records are in play, in load order.
	PlayPacks []string
	// Mode is the selected mode's raw tree.
	Mode any
	// Modes are the "modes"-collection records of every closure pack in load order; mode files are excluded.
	Modes []any
	// Collections holds the in-play records of blocks, pawns, cards, controlCards, threats and missions: for each
	// play pack in load order, its file records in file order, then its extend results in patch order.
	Collections map[string][]any
	// Behaviours are the behaviour records of every closure pack in load order (the library is availability).
	Behaviours []any
}

// PackPlayCollections are the collections whose records reach GameData through the play set; they are also the
// collections an extend patch may target.
var PackPlayCollections = []string{"blocks", "pawns", "cards", "controlCards", "threats", "missions"}

type packIndexEntry struct {
	owner  int // position in the load order
	tree   any
	extend bool
}

// packRecordID returns a record's id: a non-empty string under "id".
func packRecordID(tree any) (string, bool) {
	object, ok := tree.(map[string]any)
	if !ok {
		return "", false
	}
	id, ok := object["id"].(string)
	return id, ok && id != ""
}

// packIndexCollection is the id space a collection's records share: mode files and modes records are one space.
func packIndexCollection(collection string) string {
	if collection == "mode" {
		return "modes"
	}
	return collection
}

// ComposePacks composes the raw records of a closure into the play set of one mode. order is the load order
// (PackLoadOrder of the root, root last) and records the raw trees per pack id. modeID selects the mode; when it
// is empty, a legacy root uses its mode file and any other root its defaultMode. Steps, each failing with the
// first error in a deterministic order:
//  1. index every file record of every closure pack (load order, canonical collection order, file order); ids
//     are unique per collection across the closure, and mode files share the "modes" id space;
//  2. build each pack's extend results (load order, patch order) by an RFC 7396 merge over a deep copy of a
//     file record of a pack in the patcher's own closure; the result gets the patch id, and the patching pack
//     as expansion when the target has that key; it joins the index under the same duplicate rule;
//  3. select the mode;
//  4. compute the play set: [root] for a legacy root, otherwise the mode's expansions (default: its owning
//     pack), which must be non-library packs of the closure, ordered by load order;
//  5. emit, per play collection, each play pack's file records and then its extend results.
//
// Records are returned by reference; extend results are fresh trees. Inputs are not modified.
func ComposePacks(order []Pack, records map[string]PackRecords, modeID string) (Composition, error) {
	if len(order) == 0 {
		return Composition{}, errors.New("compose packs: empty load order")
	}
	root := order[len(order)-1]
	position := map[string]int{}
	for at, pack := range order {
		position[pack.ID] = at
	}
	index := map[string]map[string]packIndexEntry{}
	add := func(collection, id string, owner int, tree any, extend bool) error {
		entries := index[collection]
		if entries == nil {
			entries = map[string]packIndexEntry{}
			index[collection] = entries
		}
		if prior, ok := entries[id]; ok {
			if prior.owner == owner {
				return fmt.Errorf("duplicate %s id \"%s\" in pack %s", collection, id, order[owner].ID)
			}
			first, second := min(prior.owner, owner), max(prior.owner, owner)
			return fmt.Errorf("duplicate %s id \"%s\" in packs %s and %s", collection, id, order[first].ID, order[second].ID)
		}
		entries[id] = packIndexEntry{owner: owner, tree: tree, extend: extend}
		return nil
	}

	// 1. Availability index over the file records of the closure.
	for at, pack := range order {
		for _, collection := range PackCollections {
			for item, tree := range records[pack.ID][collection] {
				id, ok := packRecordID(tree)
				if !ok {
					return Composition{}, fmt.Errorf("pack %s %s record %d has no id", pack.ID, collection, item)
				}
				if err := add(packIndexCollection(collection), id, at, tree, false); err != nil {
					return Composition{}, err
				}
			}
		}
	}

	// 2. Extend results, owned by the patching pack.
	extended := make([]map[string][]any, len(order))
	lookup := func(id string) (Pack, bool) {
		at, ok := position[id]
		if !ok {
			return Pack{}, false
		}
		return order[at], true
	}
	for at, pack := range order {
		if len(pack.Patches) == 0 {
			continue
		}
		closure, err := PackLoadOrder(pack.ID, lookup)
		if err != nil {
			return Composition{}, err
		}
		inClosure := map[int]bool{}
		for _, member := range closure {
			inClosure[position[member.ID]] = true
		}
		extended[at] = map[string][]any{}
		for _, patch := range pack.Patches {
			where := fmt.Sprintf("pack %s patch %s", pack.ID, patch.ID)
			if !slices.Contains(PackPlayCollections, patch.Collection) {
				return Composition{}, fmt.Errorf("%s: unsupported collection \"%s\"", where, patch.Collection)
			}
			target, ok := index[patch.Collection][patch.Target]
			if !ok || target.extend || !inClosure[target.owner] {
				return Composition{}, fmt.Errorf("%s: %s target \"%s\" is not available", where, patch.Collection, patch.Target)
			}
			set, ok := decodePatchSet(patch.Set)
			if !ok {
				return Composition{}, fmt.Errorf("%s: set must be an object", where)
			}
			_, setsID := set["id"]
			_, setsExpansion := set["expansion"]
			if setsID || setsExpansion {
				return Composition{}, fmt.Errorf("%s: set may not change id or expansion", where)
			}
			built := mergePatch(cloneTree(target.tree), set).(map[string]any)
			built["id"] = patch.ID
			if _, ok := target.tree.(map[string]any)["expansion"]; ok {
				built["expansion"] = pack.ID
			}
			if err := add(patch.Collection, patch.ID, at, built, true); err != nil {
				return Composition{}, err
			}
			extended[at][patch.Collection] = append(extended[at][patch.Collection], built)
		}
	}

	// 3. Mode.
	if modeID == "" {
		if root.legacy {
			if files := records[root.ID]["mode"]; len(files) > 0 {
				modeID, _ = packRecordID(files[0])
			}
		} else {
			modeID = root.DefaultMode
		}
		if modeID == "" {
			return Composition{}, fmt.Errorf("pack %s declares no default mode", root.ID)
		}
	}
	mode, ok := index["modes"][modeID]
	if !ok {
		return Composition{}, fmt.Errorf("unknown mode \"%s\"", modeID)
	}

	// 4. Play set.
	var play []int
	if root.legacy {
		play = []int{len(order) - 1}
	} else {
		expansions, declared := mode.tree.(map[string]any)["expansions"]
		if !declared || expansions == nil {
			play = []int{mode.owner}
		} else {
			list, ok := expansions.([]any)
			if !ok {
				return Composition{}, fmt.Errorf("mode \"%s\" expansions must be a list of pack ids", modeID)
			}
			for _, entry := range list {
				id, ok := entry.(string)
				if !ok {
					return Composition{}, fmt.Errorf("mode \"%s\" expansions must be a list of pack ids", modeID)
				}
				at, ok := position[id]
				if !ok {
					return Composition{}, fmt.Errorf("mode \"%s\" plays pack %s outside the loaded packs", modeID, id)
				}
				if order[at].Kind == PackKindLibrary {
					return Composition{}, fmt.Errorf("mode \"%s\" plays library pack %s", modeID, id)
				}
				if !slices.Contains(play, at) {
					play = append(play, at)
				}
			}
			slices.Sort(play)
		}
	}

	// 5. Emit.
	composition := Composition{
		Order:       make([]string, 0, len(order)),
		PlayPacks:   make([]string, 0, len(play)),
		Mode:        mode.tree,
		Modes:       []any{},
		Collections: map[string][]any{},
		Behaviours:  []any{},
	}
	for _, pack := range order {
		composition.Order = append(composition.Order, pack.ID)
		composition.Modes = append(composition.Modes, records[pack.ID]["modes"]...)
		composition.Behaviours = append(composition.Behaviours, records[pack.ID]["behaviours"]...)
	}
	for _, at := range play {
		composition.PlayPacks = append(composition.PlayPacks, order[at].ID)
	}
	for _, collection := range PackPlayCollections {
		emitted := []any{}
		for _, at := range play {
			emitted = append(emitted, records[order[at].ID][collection]...)
			emitted = append(emitted, extended[at][collection]...)
		}
		composition.Collections[collection] = emitted
	}
	return composition, nil
}

// decodePatchSet decodes an extend patch's set (UseNumber); ok is false unless it is a JSON object.
func decodePatchSet(raw json.RawMessage) (map[string]any, bool) {
	if len(raw) == 0 {
		return nil, false
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	var tree any
	if err := decodeWhole(decoder, &tree); err != nil {
		return nil, false
	}
	set, ok := tree.(map[string]any)
	return set, ok
}

// cloneTree deep-copies a raw JSON tree (objects and arrays; scalars are immutable).
func cloneTree(tree any) any {
	switch value := tree.(type) {
	case map[string]any:
		out := make(map[string]any, len(value))
		for key, item := range value {
			out[key] = cloneTree(item)
		}
		return out
	case []any:
		out := make([]any, len(value))
		for at, item := range value {
			out[at] = cloneTree(item)
		}
		return out
	}
	return tree
}

// mergePatch applies an RFC 7396 JSON merge patch to target and returns the result: a patch that is not an
// object replaces the target; otherwise the result starts from a copy of the target (or {} when the target is not
// an object) and, per patch key, null deletes and any other value is merged recursively, so objects merge and
// arrays replace. Neither input is modified.
func mergePatch(target, patch any) any {
	object, ok := patch.(map[string]any)
	if !ok {
		return cloneTree(patch)
	}
	result := map[string]any{}
	if base, ok := target.(map[string]any); ok {
		for key, value := range base {
			result[key] = value
		}
	}
	for key, value := range object {
		if value == nil {
			delete(result, key)
			continue
		}
		result[key] = mergePatch(result[key], value)
	}
	return result
}
