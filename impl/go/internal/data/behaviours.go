package data

// Shared behaviours library (spec/data/shared/behaviours.json, ADR-0027, T-DATA-012). Content may write a
// block slot or a card effect as a {use, with} reference to a named behaviour; Load expands every reference
// on the raw JSON tree before typed decode, so Go's decoder never sees (or silently drops) one and GameData
// keeps no library. Mirrors impl/ts/src/data/behaviours.ts, with the same error messages.

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"sort"
)

// behavioursFile is the library's path relative to a spec/data directory. A frozen corpus without it has
// an empty library.
var behavioursFile = filepath.Join("shared", "behaviours.json")

const (
	behaviourSurfaceBlock = "block"
	behaviourSurfaceCard  = "card"
)

// behaviourExample is one documented expansion of a behaviour.
type behaviourExample struct {
	With    map[string]any `json:"with"`
	Expands map[string]any `json:"expands"`
}

// behaviour is one named reusable effect. With is a schema-lib schema; the loader reads only its required
// keys and property names. Effect keeps json.Number values so an expansion re-marshals them verbatim.
type behaviour struct {
	ID          string             `json:"id"`
	Summary     string             `json:"summary"`
	Surfaces    []string           `json:"surfaces"`
	With        map[string]any     `json:"with"`
	Effect      map[string]any     `json:"effect"`
	Examples    []behaviourExample `json:"examples"`
	Rules       []string           `json:"rules"`
	Provisional bool               `json:"provisional"`
}

type behaviourLibraryFile struct {
	Comment    string      `json:"$comment"`
	Behaviours []behaviour `json:"behaviours"`
}

// referenceKeys are the keys a {use} reference may carry.
var referenceKeys = map[string]bool{"text": true, "trigger": true, "use": true, "with": true}

// decodeStrict decodes raw into v with unknown fields rejected and numbers kept as json.Number.
func decodeStrict(raw []byte, v any) error {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	decoder.DisallowUnknownFields()
	return decodeWhole(decoder, v)
}

// decodeWhole decodes one JSON value and, like json.Unmarshal and JSON.parse, rejects trailing data.
func decodeWhole(decoder *json.Decoder, v any) error {
	if err := decoder.Decode(v); err != nil {
		return err
	}
	if _, err := decoder.Token(); err != io.EOF {
		return errors.New("invalid character after top-level value")
	}
	return nil
}

// parseBehaviours decodes a behaviours library file strictly. Duplicate or missing ids are rejected.
func parseBehaviours(raw []byte) (map[string]behaviour, error) {
	var file behaviourLibraryFile
	if err := decodeStrict(raw, &file); err != nil {
		return nil, err
	}
	library := map[string]behaviour{}
	for index, entry := range file.Behaviours {
		if entry.ID == "" {
			return nil, fmt.Errorf("behaviour %d has no id", index)
		}
		if _, ok := library[entry.ID]; ok {
			return nil, fmt.Errorf("duplicate behaviour \"%s\"", entry.ID)
		}
		library[entry.ID] = entry
	}
	return library, nil
}

// loadBehaviours reads <specDataDir>/shared/behaviours.json; a missing file is an empty library (the
// provisional-v1 fixture).
func loadBehaviours(specDataDir string) (map[string]behaviour, error) {
	path := filepath.Join(specDataDir, behavioursFile)
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return map[string]behaviour{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	library, err := parseBehaviours(raw)
	if err != nil {
		return nil, fmt.Errorf("parse %s: %w", path, err)
	}
	return library, nil
}

// withShape returns the required with keys and declared with property names of a behaviour's with schema.
func withShape(b behaviour) ([]string, map[string]bool) {
	var required []string
	if list, ok := b.With["required"].([]any); ok {
		for _, key := range list {
			if name, ok := key.(string); ok {
				required = append(required, name)
			}
		}
	}
	properties := map[string]bool{}
	if props, ok := b.With["properties"].(map[string]any); ok {
		for name := range props {
			properties[name] = true
		}
	}
	return required, properties
}

// errAbsentWith marks a {"$with"} object whose optional with value is absent, so its containing object
// drops the property.
var errAbsentWith = errors.New("absent with value")

// substitute returns a deep copy of template with every {"$with": name} object replaced by that with value.
// Object keys are visited in sorted order, as in the TS mirror, so both report the same first error.
func substitute(template any, values map[string]any, id, path string) (any, error) {
	switch t := template.(type) {
	case []any:
		out := make([]any, 0, len(t))
		for _, item := range t {
			value, err := substitute(item, values, id, path)
			if errors.Is(err, errAbsentWith) {
				return nil, fmt.Errorf("behaviour \"%s\" at %s has no with value for \"%s\"", id, path, item.(map[string]any)["$with"])
			}
			if err != nil {
				return nil, err
			}
			out = append(out, value)
		}
		return out, nil
	case map[string]any:
		if name, ok := t["$with"]; ok {
			key, isString := name.(string)
			if len(t) != 1 || !isString {
				return nil, fmt.Errorf("behaviour \"%s\" at %s has a malformed $with substitution", id, path)
			}
			value, present := values[key]
			if !present {
				return nil, errAbsentWith
			}
			return value, nil
		}
		out := make(map[string]any, len(t))
		for _, key := range sortedKeys(t) { // sorted, so the first error is deterministic
			value, err := substitute(t[key], values, id, path)
			if errors.Is(err, errAbsentWith) {
				continue
			}
			if err != nil {
				return nil, err
			}
			out[key] = value
		}
		return out, nil
	default:
		return template, nil
	}
}

// holdsReference reports whether any object under value holds a "use" key.
func holdsReference(value any) bool {
	switch v := value.(type) {
	case []any:
		return slices.ContainsFunc(v, holdsReference)
	case map[string]any:
		if _, ok := v["use"]; ok {
			return true
		}
		for _, item := range v {
			if holdsReference(item) {
				return true
			}
		}
	}
	return false
}

// sortedKeys returns m's keys in UTF-8 byte order, which is Unicode code-point order; the TS mirror sorts
// by code point too (not by UTF-16 unit), so both report the same first error. Messages quote keys and ids
// verbatim ("%s", not %q), as the TS mirror interpolates them.
func sortedKeys(m map[string]any) []string {
	keys := make([]string, 0, len(m))
	for key := range m {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// expandBehaviourEntry expands one effect site: a {use, with, trigger?, text?} reference becomes a copy of
// the behaviour's effect with its {"$with"} values substituted, trigger (card sites only) and text
// overriding the effect's own. Any other value is returned unchanged. Checks run in a fixed order so both
// mirrors report the same first error.
func expandBehaviourEntry(entry any, library map[string]behaviour, surface, path string) (any, error) {
	ref, ok := entry.(map[string]any)
	if !ok {
		return entry, nil
	}
	if _, ok := ref["use"]; !ok {
		return entry, nil
	}
	for _, key := range sortedKeys(ref) {
		if !referenceKeys[key] {
			return nil, fmt.Errorf("behaviour reference at %s has unknown key \"%s\"", path, key)
		}
	}
	id, _ := ref["use"].(string)
	if id == "" {
		return nil, fmt.Errorf("behaviour reference at %s must name a behaviour id", path)
	}
	b, ok := library[id]
	if !ok {
		return nil, fmt.Errorf("unknown behaviour \"%s\" at %s", id, path)
	}
	if !slices.Contains(b.Surfaces, surface) {
		return nil, fmt.Errorf("behaviour \"%s\" at %s does not apply to %s effects", id, path, surface)
	}
	values := map[string]any{}
	if raw, present := ref["with"]; present {
		object, isObject := raw.(map[string]any)
		if !isObject {
			return nil, fmt.Errorf("behaviour \"%s\" at %s has a with that is not an object", id, path)
		}
		values = object
	}
	required, properties := withShape(b)
	for _, key := range required {
		if _, present := values[key]; !present {
			return nil, fmt.Errorf("behaviour \"%s\" at %s is missing with key \"%s\"", id, path, key)
		}
	}
	for _, key := range sortedKeys(values) {
		if !properties[key] {
			return nil, fmt.Errorf("behaviour \"%s\" at %s has unknown with key \"%s\"", id, path, key)
		}
	}
	trigger, hasTrigger := ref["trigger"]
	if hasTrigger {
		if surface == behaviourSurfaceBlock {
			return nil, fmt.Errorf("behaviour \"%s\" at %s cannot set a trigger on a block slot", id, path)
		}
		if name, isString := trigger.(string); !isString || name == "" {
			return nil, fmt.Errorf("behaviour \"%s\" at %s has an invalid trigger", id, path)
		}
	}
	text, hasText := ref["text"]
	if _, isString := text.(string); hasText && !isString {
		return nil, fmt.Errorf("behaviour \"%s\" at %s has an invalid text", id, path)
	}
	expanded, err := substitute(map[string]any(b.Effect), values, id, path)
	if errors.Is(err, errAbsentWith) {
		expanded, err = nil, nil
	}
	if err != nil {
		return nil, err
	}
	body, isObject := expanded.(map[string]any)
	if !isObject || b.Effect == nil {
		return nil, fmt.Errorf("behaviour \"%s\" at %s does not expand to an effect object", id, path)
	}
	if holdsReference(body) {
		return nil, fmt.Errorf("nested behaviour reference in behaviour \"%s\" at %s", id, path)
	}
	if hasTrigger {
		body["trigger"] = trigger
	}
	if hasText {
		body["text"] = text
	}
	return body, nil
}

// expandBehaviourRefs expands every {use} reference in a raw blocks.json or action-cards.json tree, in place,
// and returns the tree. Walked sites, in order: blocks[i].effects.inCybernet, blocks[i].effects.underControl
// and cards[i].effects[j].
func expandBehaviourRefs(tree any, library map[string]behaviour) (any, error) {
	root, ok := tree.(map[string]any)
	if !ok {
		return tree, nil
	}
	blocks, _ := root["blocks"].([]any)
	for index, item := range blocks {
		block, _ := item.(map[string]any)
		effects, _ := block["effects"].(map[string]any)
		for _, slot := range []string{"inCybernet", "underControl"} {
			entry, present := effects[slot]
			if !present {
				continue
			}
			expanded, err := expandBehaviourEntry(entry, library, behaviourSurfaceBlock, fmt.Sprintf("blocks[%d].effects.%s", index, slot))
			if err != nil {
				return nil, err
			}
			effects[slot] = expanded
		}
	}
	cards, _ := root["cards"].([]any)
	for index, item := range cards {
		card, _ := item.(map[string]any)
		effects, _ := card["effects"].([]any)
		for position, entry := range effects {
			expanded, err := expandBehaviourEntry(entry, library, behaviourSurfaceCard, fmt.Sprintf("cards[%d].effects[%d]", index, position))
			if err != nil {
				return nil, err
			}
			effects[position] = expanded
		}
	}
	return tree, nil
}

// readExpandedJSON reads a blocks.json or action-cards.json file into v, expanding its {use} behaviour
// references first. A file holding neither the text "use" nor a \u escape (which could spell the key)
// decodes directly, as before T-DATA-012; otherwise it is decoded into a raw tree (json.Number kept),
// expanded, re-marshalled and decoded into v.
func readExpandedJSON(path string, library map[string]behaviour, v any) error {
	raw, err := os.ReadFile(path)
	if err != nil {
		return fmt.Errorf("read %s: %w", path, err)
	}
	if !bytes.Contains(raw, []byte(`"use"`)) && !bytes.Contains(raw, []byte(`\u`)) {
		if err := json.Unmarshal(raw, v); err != nil {
			return fmt.Errorf("parse %s: %w", path, err)
		}
		return nil
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	var tree any
	if err := decodeWhole(decoder, &tree); err != nil {
		return fmt.Errorf("parse %s: %w", path, err)
	}
	expanded, err := expandBehaviourRefs(tree, library)
	if err != nil {
		return fmt.Errorf("expand %s: %w", path, err)
	}
	again, err := json.Marshal(expanded)
	if err != nil {
		return fmt.Errorf("expand %s: %w", path, err)
	}
	if err := json.Unmarshal(again, v); err != nil {
		return fmt.Errorf("parse %s: %w", path, err)
	}
	return nil
}
