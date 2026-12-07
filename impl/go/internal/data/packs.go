package data

// Content packs (ADR-0028, T-DATA-031). A pack is a directory spec/data/<id>/ with a pack.json descriptor:
// identity, kind, dependencies, data files by collection, extend patches and rule docs. This file is the
// pure core: strict descriptor decode and the dependency load order. It reads no files; the loaders do not
// read pack.json yet (T-DATA-035). Mirrors impl/ts/src/data/packs.ts, with the same error messages.

import (
	"bytes"
	"encoding/json"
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
