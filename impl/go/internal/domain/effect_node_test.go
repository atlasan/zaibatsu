package domain

import (
	"encoding/json"
	"errors"
	"reflect"
	"testing"
)

// Effect vocabulary node decoding (T-DATA-011). Mirrors impl/ts/test/effect-node.test.ts.

func TestDecodeEffectNodeRejectsMalformedNodes(t *testing.T) {
	node, err := DecodeEffectNode([]byte(`{"op":"sequence","text":"Both.","params":{"steps":[{"op":"area-attack"}]},"when":{"test":"has-pawn"}}`))
	if err != nil || node.Op != "sequence" || node.Text != "Both." || string(node.Params["steps"]) != `[{"op":"area-attack"}]` || node.When == nil || node.When.Test != "has-pawn" {
		t.Fatalf("valid node: %+v %v", node, err)
	}
	for raw, want := range map[string]string{
		`[1]`:                                  "effect node: must be an object",
		`{"op":"x","kind":"area-attack"}`:      `effect node: unknown field "kind"`,
		`{"op":"x","when":{"test":"t","x":1}}`: `effect node: unknown field "when.x"`,
		`{"op":3}`:                             `effect node: field "op" has the wrong type`,
		`{"op":"x","params":[1]}`:              `effect node: field "params" has the wrong type`,
		`{"op":"x","when":{"test":2}}`:         `effect node: field "when.test" has the wrong type`,
		`{"op":"x","trigger":null}`:            `effect node: field "trigger" has the wrong type`,
		`{"op":""}`:                            "effect node: op is required",
		`{"op":"x","when":{}}`:                 "effect node: when.test is required",
		`{"use":"controlled-pawn-arrives"}`:    "unexpanded behaviour reference",
		`{"op":"x","use":"y"}`:                 "unexpanded behaviour reference",
		`{"op":"x","trigger":""}`:              `effect node: field "trigger" must not be empty`,
		`{"op":"x","target":""}`:               `effect node: field "target" must not be empty`,
		// Several defects: the first in the shared fixed order wins (mirrored in effect-node.test.ts).
		`{"op":3,"text":null}`:                                `effect node: field "op" has the wrong type`,
		`{"op":"x","params":null,"when":{"bad":1}}`:           `effect node: unknown field "when.bad"`,
		`{"op":"x","trigger":null,"when":{"test":"t","x":1}}`: `effect node: unknown field "when.x"`,
		`{"text":5,"op":""}`:                                  `effect node: field "text" has the wrong type`,
		`{"op":"x","when":{"test":5,"params":null}}`:          `effect node: field "when.params" has the wrong type`,
		`{"op":"","trigger":""}`:                              "effect node: op is required",
		`{"op":"x","target":"","trigger":""}`:                 `effect node: field "trigger" must not be empty`,
		`{"op":"x","target":"","when":{}}`:                    `effect node: field "target" must not be empty`,
	} {
		if _, err := DecodeEffectNode([]byte(raw)); err == nil || err.Error() != want {
			t.Errorf("%s: error %v, want %q", raw, err, want)
		}
	}
}

func TestEffectNodeSlotsRoundTripAndRejectBehaviourReferences(t *testing.T) {
	const blockNode = `{"op":"sequence","params":{"steps":[{"op":"area-attack","params":{"amount":2}}]}}`
	var block BlockEffect
	if err := json.Unmarshal([]byte(blockNode), &block); err != nil || block.Node == nil || block.Kind != "" || block.ID != "" {
		t.Fatalf("block node decode: %+v %v", block, err)
	}
	if out, _ := json.Marshal(block); string(out) != blockNode {
		t.Fatalf("block node round trip: %s", out)
	}
	var legacy, id BlockEffect
	if err := json.Unmarshal([]byte(`{"kind":"area-attack","amount":2}`), &legacy); err != nil || legacy.Node != nil || legacy.Kind != "area-attack" {
		t.Fatalf("legacy block descriptor: %+v %v", legacy, err)
	}
	if err := json.Unmarshal([]byte(`"sp-hacktivism"`), &id); err != nil || id.ID != "sp-hacktivism" || id.Node != nil {
		t.Fatalf("legacy string id: %+v %v", id, err)
	}
	const cardNode = `{"op":"gain-bonus","trigger":"end-turn","params":{"amount":2}}`
	var card CardEffect
	if err := json.Unmarshal([]byte(cardNode), &card); err != nil || card.Node == nil || card.Kind != "" || card.Trigger != "end-turn" {
		t.Fatalf("card node decode: %+v %v", card, err)
	}
	if out, _ := json.Marshal(card); string(out) != cardNode {
		t.Fatalf("card node round trip: %s", out)
	}
	var plain CardEffect
	if err := json.Unmarshal([]byte(`{"kind":"gain-bonus","amount":1}`), &plain); err != nil || !reflect.DeepEqual(plain, CardEffect{Kind: "gain-bonus", Amount: 1}) {
		t.Fatalf("legacy card descriptor: %+v %v", plain, err)
	}
	if out, _ := json.Marshal(plain); string(out) != `{"kind":"gain-bonus","amount":1}` {
		t.Fatalf("legacy card round trip: %s", out)
	}
	for _, raw := range []string{`{"use":"controlled-pawn-arrives","with":{"pawn":"cleaner-b"}}`} {
		if err := json.Unmarshal([]byte(raw), &block); !errors.Is(err, ErrUnexpandedBehaviour) {
			t.Errorf("block %s: %v", raw, err)
		}
		if err := json.Unmarshal([]byte(raw), &card); !errors.Is(err, ErrUnexpandedBehaviour) {
			t.Errorf("card %s: %v", raw, err)
		}
	}
	if err := json.Unmarshal([]byte(`{"op":"sequence","params":{},"extra":true}`), &block); err == nil || err.Error() != `effect node: unknown field "extra"` {
		t.Errorf("strict block node decode: %v", err)
	}
}
