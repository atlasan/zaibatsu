package domain

import (
	"bytes"
	"encoding/json"
	"fmt"
	"sort"
)

// EffectNode is an effect vocabulary node (spec/schema/effect.schema.json, ADR-0027, T-DATA-011):
// a content effect written as {op, params} instead of a legacy {kind, ...} descriptor. A block slot
// or a card effect holds either form; the engine resolves a node through the op it names (a
// primitive through its surface binding, a composer such as `sequence` through its own resolver).
// Params stay raw JSON so a node round-trips exactly; composers decode their node params (for
// example `steps`) as child nodes. Mirror: EffectNode in impl/ts/src/domain/types.ts.
type EffectNode struct {
	Op      string                     `json:"op"`
	Trigger string                     `json:"trigger,omitempty"`
	When    *EffectCondition           `json:"when,omitempty"`
	Target  string                     `json:"target,omitempty"`
	Params  map[string]json.RawMessage `json:"params,omitempty"`
	Text    string                     `json:"text,omitempty"`
}

// EffectCondition is a node's `when` guard: a registered predicate id and its params (T-DATA-013);
// the node resolves only when it holds, and construction rejects an unregistered predicate or bad params.
type EffectCondition struct {
	Test   string                     `json:"test"`
	Params map[string]json.RawMessage `json:"params,omitempty"`
}

// ErrUnexpandedBehaviour is the decode error for a {use, with} behaviour reference that reached
// typed decoding; behaviours are expanded by the loaders before decode (T-DATA-012).
var ErrUnexpandedBehaviour = fmt.Errorf("unexpanded behaviour reference")

// effectObjectForm reports whether raw is a JSON object holding a "use" key (an unexpanded
// behaviour reference) or an "op" key (a vocabulary node); a legacy descriptor has neither.
func effectObjectForm(raw []byte) (use, op bool, err error) {
	if len(raw) == 0 || raw[0] != '{' {
		return false, false, nil
	}
	var probe map[string]json.RawMessage
	if err := json.Unmarshal(raw, &probe); err != nil {
		return false, false, err
	}
	_, use = probe["use"]
	_, op = probe["op"]
	return use, op, nil
}

// effectNodeFields and effectConditionFields map the keys spec/schema/effect.schema.json allows to
// their JSON type ("string" or "object").
var (
	effectNodeFields      = map[string]string{"op": "string", "trigger": "string", "when": "object", "target": "string", "params": "object", "text": "string"}
	effectConditionFields = map[string]string{"test": "string", "params": "object"}
)

// sortedKeys returns probe's keys in sorted order.
func sortedKeys(probe map[string]json.RawMessage) []string {
	keys := make([]string, 0, len(probe))
	for key := range probe {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// unknownNodeField reports the first (sorted) key of probe outside allowed, prefixed for nested objects.
func unknownNodeField(probe map[string]json.RawMessage, allowed map[string]string, prefix string) error {
	for _, key := range sortedKeys(probe) {
		if allowed[key] == "" {
			return fmt.Errorf("effect node: unknown field %q", prefix+key)
		}
	}
	return nil
}

// jsonTypeOf is the JSON type of a raw value by its first byte: "string", "object" or "other"
// (null included: Go would decode it into a zero value silently while TS sees a wrongly typed field).
func jsonTypeOf(raw json.RawMessage) string {
	raw = bytes.TrimSpace(raw)
	switch {
	case bytes.HasPrefix(raw, []byte(`"`)):
		return "string"
	case bytes.HasPrefix(raw, []byte("{")):
		return "object"
	}
	return "other"
}

// wrongNodeFieldType reports the first (sorted) key of probe whose JSON type differs from allowed.
func wrongNodeFieldType(probe map[string]json.RawMessage, allowed map[string]string, prefix string) error {
	for _, key := range sortedKeys(probe) {
		if jsonTypeOf(probe[key]) != allowed[key] {
			return fmt.Errorf("effect node: field %q has the wrong type", prefix+key)
		}
	}
	return nil
}

// DecodeEffectNode strictly decodes one vocabulary node: unknown keys are errors (Go's default
// decoder would silently drop them), and a "use" key is ErrUnexpandedBehaviour. The first defect
// found wins, in one fixed order shared with decodeEffectNode in impl/ts/src/domain/effect-node.ts
// (so a node with several defects reports the same error in both mirrors): a "use" key; unknown
// top-level keys (sorted); unknown `when` keys (sorted); wrongly typed or null top-level fields
// (sorted); wrongly typed or null `when` fields (sorted); an empty op; an empty trigger; an empty
// target; an empty when.test. An empty trigger or target is rejected (schema minLength / selector
// enum) because Go cannot tell "" from absent while TS can (T-DATA-016).
func DecodeEffectNode(raw []byte) (*EffectNode, error) {
	raw = bytes.TrimSpace(raw)
	if !bytes.HasPrefix(raw, []byte("{")) {
		return nil, fmt.Errorf("effect node: must be an object")
	}
	use, _, err := effectObjectForm(raw)
	if err != nil {
		return nil, err
	}
	if use {
		return nil, ErrUnexpandedBehaviour
	}
	var probe map[string]json.RawMessage
	if err := json.Unmarshal(raw, &probe); err != nil {
		return nil, fmt.Errorf("effect node: %w", err)
	}
	if err := unknownNodeField(probe, effectNodeFields, ""); err != nil {
		return nil, err
	}
	var whenProbe map[string]json.RawMessage
	if when, ok := probe["when"]; ok && jsonTypeOf(when) == "object" {
		if err := json.Unmarshal(when, &whenProbe); err != nil {
			return nil, fmt.Errorf("effect node: %w", err)
		}
		if err := unknownNodeField(whenProbe, effectConditionFields, "when."); err != nil {
			return nil, err
		}
	}
	if err := wrongNodeFieldType(probe, effectNodeFields, ""); err != nil {
		return nil, err
	}
	if err := wrongNodeFieldType(whenProbe, effectConditionFields, "when."); err != nil {
		return nil, err
	}
	var node EffectNode
	if err := json.Unmarshal(raw, &node); err != nil {
		return nil, fmt.Errorf("effect node: %w", err)
	}
	switch {
	case node.Op == "":
		return nil, fmt.Errorf("effect node: op is required")
	case hasKey(probe, "trigger") && node.Trigger == "":
		return nil, fmt.Errorf("effect node: field %q must not be empty", "trigger")
	case hasKey(probe, "target") && node.Target == "":
		return nil, fmt.Errorf("effect node: field %q must not be empty", "target")
	}
	if node.When != nil && node.When.Test == "" {
		return nil, fmt.Errorf("effect node: when.test is required")
	}
	return &node, nil
}

// hasKey reports whether probe holds key.
func hasKey(probe map[string]json.RawMessage, key string) bool {
	_, ok := probe[key]
	return ok
}

// UnmarshalJSON decodes a card effect: a legacy {kind, ...} descriptor, or a vocabulary node when
// the object has an "op" key (strict decode; Trigger mirrors the node trigger so trigger filtering
// stays surface-uniform). A "use" key is ErrUnexpandedBehaviour.
func (e *CardEffect) UnmarshalJSON(b []byte) error {
	b = bytes.TrimSpace(b)
	use, op, err := effectObjectForm(b)
	if err != nil {
		return err
	}
	if use {
		return ErrUnexpandedBehaviour
	}
	if op {
		node, err := DecodeEffectNode(b)
		if err != nil {
			return err
		}
		*e = CardEffect{Node: node, Trigger: node.Trigger}
		return nil
	}
	type raw CardEffect
	return json.Unmarshal(b, (*raw)(e))
}

// MarshalJSON writes a node-form card effect back as its node and a legacy one unchanged.
func (e CardEffect) MarshalJSON() ([]byte, error) {
	if e.Node != nil {
		return json.Marshal(e.Node)
	}
	type raw CardEffect
	return json.Marshal(raw(e))
}
