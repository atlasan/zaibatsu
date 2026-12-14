package engine

import (
	"bytes"
	"encoding/json"
	"sort"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Canonical JSON is the differential-parity encoding: the Snapshot projection
// re-emitted with every object's keys sorted by code unit, compact separators,
// no HTML escaping and numbers kept as their decimal text. Arrays keep their
// engine order (that order is game state). It mirrors
// impl/ts/src/engine/canonical.ts byte for byte. See DOCS/parity.md
// ("Differential parity harness") and DOCS/domain-model.md.

// CanonicalJSON re-encodes a JSON document with sorted keys. dropEmpty removes
// object members whose value is "", 0, false, null, [] or {} (after the member's
// own children are normalized): the encoding used for actions, whose Go form
// omits zero fields while the TS form omits undefined ones.
func CanonicalJSON(raw []byte, dropEmpty bool) (string, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return "", err
	}
	var buf bytes.Buffer
	writeCanonical(&buf, normalizeCanonical(v, dropEmpty))
	return buf.String(), nil
}

// CanonicalValue marshals v and returns its canonical JSON.
func CanonicalValue(v any, dropEmpty bool) string {
	raw, err := json.Marshal(v)
	if err != nil {
		return ""
	}
	out, err := CanonicalJSON(raw, dropEmpty)
	if err != nil {
		return ""
	}
	return out
}

// CanonicalState returns the canonical JSON of the game state's Snapshot.
func CanonicalState(s *domain.GameState) string {
	out, err := CanonicalJSON([]byte(Snapshot(s)), false)
	if err != nil {
		return ""
	}
	return out
}

func normalizeCanonical(v any, dropEmpty bool) any {
	switch t := v.(type) {
	case map[string]any:
		out := map[string]any{}
		for k, child := range t {
			n := normalizeCanonical(child, dropEmpty)
			if dropEmpty && isCanonicalEmpty(n) {
				continue
			}
			out[k] = n
		}
		return out
	case []any:
		out := make([]any, len(t))
		for i, child := range t {
			out[i] = normalizeCanonical(child, dropEmpty)
		}
		return out
	}
	return v
}

func isCanonicalEmpty(v any) bool {
	switch t := v.(type) {
	case nil:
		return true
	case string:
		return t == ""
	case bool:
		return !t
	case json.Number:
		f, err := t.Float64()
		return err == nil && f == 0
	case []any:
		return len(t) == 0
	case map[string]any:
		return len(t) == 0
	}
	return false
}

func writeCanonical(buf *bytes.Buffer, v any) {
	switch t := v.(type) {
	case map[string]any:
		keys := make([]string, 0, len(t))
		for k := range t {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		buf.WriteByte('{')
		for i, k := range keys {
			if i > 0 {
				buf.WriteByte(',')
			}
			writeCanonicalString(buf, k)
			buf.WriteByte(':')
			writeCanonical(buf, t[k])
		}
		buf.WriteByte('}')
	case []any:
		buf.WriteByte('[')
		for i, child := range t {
			if i > 0 {
				buf.WriteByte(',')
			}
			writeCanonical(buf, child)
		}
		buf.WriteByte(']')
	case string:
		writeCanonicalString(buf, t)
	case json.Number:
		buf.WriteString(t.String())
	case bool:
		if t {
			buf.WriteString("true")
		} else {
			buf.WriteString("false")
		}
	default:
		buf.WriteString("null")
	}
}

// writeCanonicalString escapes exactly what JSON.stringify escapes: '"', '\\'
// and control characters below U+0020 (\b \f \n \r \t short forms, else \u00XX).
func writeCanonicalString(buf *bytes.Buffer, s string) {
	const hex = "0123456789abcdef"
	buf.WriteByte('"')
	for _, r := range s {
		switch r {
		case '"':
			buf.WriteString(`\"`)
		case '\\':
			buf.WriteString(`\\`)
		case '\b':
			buf.WriteString(`\b`)
		case '\f':
			buf.WriteString(`\f`)
		case '\n':
			buf.WriteString(`\n`)
		case '\r':
			buf.WriteString(`\r`)
		case '\t':
			buf.WriteString(`\t`)
		default:
			if r < 0x20 {
				buf.WriteString(`\u00`)
				buf.WriteByte(hex[r>>4])
				buf.WriteByte(hex[r&0xf])
			} else {
				buf.WriteRune(r)
			}
		}
	}
	buf.WriteByte('"')
}
