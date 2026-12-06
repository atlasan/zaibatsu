package engine

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect ops `choice` and `optional` (ADR-0027, T-DATA-014). Mirrors impl/ts/test/op-choice.test.ts.
// Reuses the node-data helpers of op_sequence_test.go and op_for_each_test.go.

const (
	// The block's controller must place Cracker or make an area attack; the guarded area attack is not
	// offered while the controller controls fewer than three pawns.
	choiceBlockNode = `{"op":"choice","params":{"options":[{"op":"place-pawn","params":{"target":"cracker"}},{"op":"area-attack","when":{"test":"actor-controls-pawns","params":{"minimum":3}}},{"op":"area-attack"}]}}`
	// The playing player may take 2 counters, or 1 counter and Cracker, or decline.
	optionalCardNode = `{"op":"optional","trigger":"on-play","params":{"options":[{"op":"gain-bonus","params":{"amount":2}},{"op":"sequence","params":{"steps":[{"op":"gain-bonus"},{"op":"place-pawn","params":{"target":"cracker"}}]}}]}}`
)

// choiceNodeData is canonical data with the node block's underControl slot and the node card's effects
// authored as given (both mirrors build the same copy); the canonical data itself is not modified.
func choiceNodeData(t *testing.T, underControl string, cardEffects ...string) *domain.GameData {
	t.Helper()
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	cp := *gd
	cp.Blocks = append([]domain.Block{}, gd.Blocks...)
	cp.Cards = append([]domain.ActionCard{}, gd.Cards...)
	var slot domain.BlockEffect
	if err := json.Unmarshal([]byte(underControl), &slot); err != nil {
		t.Fatalf("decode block node %s: %v", underControl, err)
	}
	for i := range cp.Blocks {
		if cp.Blocks[i].ID == sequenceBlock {
			cp.Blocks[i].Effects = domain.BlockEffects{UnderControl: &slot}
		}
	}
	effects := []domain.CardEffect{}
	for _, raw := range cardEffects {
		var e domain.CardEffect
		if err := json.Unmarshal([]byte(raw), &e); err != nil {
			t.Fatalf("decode card node %s: %v", raw, err)
		}
		effects = append(effects, e)
	}
	for i := range cp.Cards {
		if cp.Cards[i].ID == sequenceCard {
			cp.Cards[i].Effects = effects
		}
	}
	return &cp
}

// choicePlaced constructs gd, places the node block next to the Central Core and gives its control to p1.
func choicePlaced(t *testing.T, gd *domain.GameData) (*domain.GameState, *domain.PlacedBlock) {
	t.Helper()
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	pb := placeNodeBlock(t, s, gd)
	pb.OwnerID = s.Players[0].ID
	s.Players[0].ControlMarkersPlaced++
	return s, pb
}

func resolveChoice(s *domain.GameState, gd *domain.GameData, option string) TransitionResult {
	return ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: option})
}

func responseOptions(actions []Action) string {
	out := []string{}
	for _, a := range actions {
		out = append(out, a.OptionID)
	}
	return strings.Join(out, ",")
}

func TestOpChoiceCatalogVectors(t *testing.T)   { runOpVectors(t, "choice") }
func TestOpOptionalCatalogVectors(t *testing.T) { runOpVectors(t, "optional") }

// choiceEvidence opens the node block's underControl choice, rejects a decline and the guarded option,
// resolves option 0; then opens the node card's optional twice, declining it once and resolving its
// sequence option once.
func choiceEvidence(t *testing.T) map[string]any {
	t.Helper()
	gd := choiceNodeData(t, choiceBlockNode, optionalCardNode)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	initial := Snapshot(s)
	pb := placeNodeBlock(t, s, gd)
	pb.OwnerID = s.Players[0].ID
	s.Players[0].ControlMarkersPlaced++
	openEvents := []EngineEvent{}
	opened, err := ApplyBlockEffectForTrigger(s, gd, pb.Coord, BlockEffectUnderControl, &openEvents)
	if err != nil {
		t.Fatal(err)
	}
	blockOpen, blockOptions := Snapshot(s), AvailableActions(s, gd)
	declined := resolveChoice(s, gd, "skip")
	guarded := resolveChoice(s, gd, "option:1")
	chosen := resolveChoice(s, gd, "option:0")
	afterBlock := Snapshot(s)
	card, err := ApplyCardEffectsForTrigger(s, gd, s.Players[0].ID, sequenceCard, "on-play", nil)
	if err != nil {
		t.Fatal(err)
	}
	cardOpen, cardOptions := Snapshot(s), AvailableActions(s, gd)
	skipped := resolveChoice(s, gd, "skip")
	afterSkip := Snapshot(s)
	if _, err := ApplyCardEffectsForTrigger(s, gd, s.Players[0].ID, sequenceCard, "on-play", nil); err != nil {
		t.Fatal(err)
	}
	sequenced := resolveChoice(s, gd, "option:1")
	value := map[string]any{
		"initial": initial, "placed": map[string]any{"coord": pb.Coord, "rotation": pb.Rotation},
		"opened": opened, "openEvents": openEvents, "blockOpen": blockOpen, "blockOptions": blockOptions,
		"declined": declined, "guarded": guarded, "chosen": chosen, "afterBlock": afterBlock,
		"card": card, "cardOpen": cardOpen, "cardOptions": cardOptions, "skipped": skipped, "afterSkip": afterSkip,
		"sequenced": sequenced, "afterCard": Snapshot(s),
	}
	raw, _ := json.Marshal(value)
	var got map[string]any
	_ = json.Unmarshal(raw, &got)
	return got
}

// TestOpChoiceSharedGolden compares the evidence with golden/op-choice.json, written by
// UPDATE_GOLDEN=1 bun test impl/ts/test/op-choice.test.ts.
func TestOpChoiceSharedGolden(t *testing.T) {
	got := choiceEvidence(t)
	var want map[string]any
	if err := json.Unmarshal([]byte(readGolden(t, "op-choice.json")), &want); err != nil || !reflect.DeepEqual(got, want) {
		for key := range want {
			if !reflect.DeepEqual(got[key], want[key]) {
				t.Errorf("op choice evidence %s: got %v, want %v", key, got[key], want[key])
			}
		}
		t.Fatal("op choice shared evidence mismatch")
	}
}

func TestOpChoiceRespondsAndResolvesByNodeAddress(t *testing.T) {
	gd := choiceNodeData(t, choiceBlockNode, optionalCardNode)
	s, pb := choicePlaced(t, gd)
	resolution, err := ApplyBlockEffectForTrigger(s, gd, pb.Coord, BlockEffectUnderControl)
	if err != nil || resolution == nil || resolution.Kind != "pending-effect-choice" {
		t.Fatalf("open: %+v %v", resolution, err)
	}
	c := s.PendingChoice
	want := domain.PendingChoice{ID: c.ID, PlayerID: "p1", Kind: "effect-choice", EffectID: "block:server-farm:underControl#/effects/underControl", BlockID: sequenceBlock, Reference: &pb.Coord}
	if !strings.HasPrefix(c.ID, "effect-choice-") || !reflect.DeepEqual(*c, want) {
		t.Fatalf("pending choice %+v, want %+v", *c, want)
	}
	if got := responseOptions(EffectChoiceResponses(s, gd)); got != "option:0,option:2" {
		t.Fatalf("responses %s: a choice cannot be declined and the guarded option is not offered", got)
	}
	options := AvailableActions(s, gd)
	if len(options) != 1 || options[0].Action.ChoiceID != c.ID || responseOptions(options[0].Responses) != "option:0,option:2" {
		t.Fatalf("available actions %+v", options)
	}
	for _, r := range []struct {
		action Action
		want   string
	}{
		{Action{Type: ActResolveChoice, ChoiceID: c.ID, OptionID: "skip"}, "choose one of the current effect options"},
		{Action{Type: ActResolveChoice, ChoiceID: c.ID, OptionID: "option:1"}, "choose one of the current effect options"},
		{Action{Type: ActResolveChoice, ChoiceID: c.ID, OptionID: "option:00"}, "choose one of the current effect options"},
		{Action{Type: ActResolveChoice, ChoiceID: c.ID, OptionID: "option:0", TargetID: "cracker"}, "choose a current effect option without another action, target or cost"},
		{Action{Type: ActResolveChoice, ChoiceID: "other", OptionID: "option:0"}, "choose a current effect option without another action, target or cost"},
	} {
		before := Snapshot(s)
		if result := ApplyWithEvents(s, gd, r.action); result.Accepted || result.Error != r.want || Snapshot(s) != before {
			t.Errorf("%+v: %+v, want rejection %q with the state unchanged", r.action, result, r.want)
		}
	}
	// The response re-resolves the node from GameData: content without the node offers nothing.
	changed := choiceNodeData(t, `{"op":"place-pawn","params":{"target":"cracker"}}`, optionalCardNode)
	if got := EffectChoiceResponses(s, changed); len(got) != 0 {
		t.Fatalf("responses against content without the choice node: %+v", got)
	}
	if result := resolveChoice(s, changed, "option:0"); result.Accepted || result.Error != "choose one of the current effect options" {
		t.Fatalf("resolution against content without the choice node: %+v", result)
	}
	result := resolveChoice(s, gd, "option:0")
	if !result.Accepted || s.PendingChoice != nil {
		t.Fatalf("option 0: %+v", result)
	}
	if pawn := s.Cybernet.PawnByID("cracker"); pawn == nil || pawn.OwnerID != "p1" || pawn.Coord != pb.Coord {
		t.Fatalf("option 0 places Cracker under the chooser on the source block: %+v", pawn)
	}
	// An open choice blocks another; a choice with no offered option resolves to nil without opening.
	guardedOnly := `{"op":"choice","params":{"options":[{"op":"area-attack","when":{"test":"actor-controls-pawns","params":{"minimum":3}}}]}}`
	gd = choiceNodeData(t, guardedOnly, optionalCardNode)
	s, pb = choicePlaced(t, gd)
	if r, err := ApplyBlockEffectForTrigger(s, gd, pb.Coord, BlockEffectUnderControl); err != nil || r != nil || s.PendingChoice != nil {
		t.Fatalf("no offered option: %+v %v %+v", r, err, s.PendingChoice)
	}
	if _, err := ApplyCardEffectsForTrigger(s, gd, "p1", sequenceCard, "on-play", nil); err != nil || s.PendingChoice == nil {
		t.Fatalf("card optional: %v", err)
	}
	if _, err := ApplyCardEffectsForTrigger(s, gd, "p1", sequenceCard, "on-play", nil); err == nil || err.Error() != "finish pending resolution before opening an effect choice" {
		t.Fatalf("second choice while one is open: %v", err)
	}
}

func TestOpChoiceConstructionRejectsUnexecutableNodes(t *testing.T) {
	if got := sequenceConstructionError(choiceNodeData(t, choiceBlockNode, optionalCardNode)); got != "ok" {
		t.Fatalf("valid choice content rejected: %s", got)
	}
	pawn := `{"op":"place-pawn","params":{"target":"cracker"}}`
	choice := func(options string) string { return `{"op":"choice","params":{"options":[` + options + `]}}` }
	blockCases := []struct{ effect, want string }{
		{choice(`{"op":"optional","params":{"options":[` + pawn + `]}}`), `block server-farm underControl: composer "choice" step op "optional" suspends (pending-choice); composer steps must never suspend`},
		{choice(`{"op":"attack-pawn","params":{"amount":1,"scope":"adjacent-blocks","optional":true}}`), `composer "choice" step op "attack-pawn" suspends (pending-choice); composer steps must never suspend`},
		{`{"op":"sequence","params":{"steps":[` + choice(pawn) + `]}}`, `composer "sequence" step op "choice" suspends (pending-choice); composer steps must never suspend`},
		{`{"op":"for-each","target":"each-player","params":{"steps":[` + choice(pawn) + `]}}`, `composer "for-each" step op "choice" suspends (pending-choice); composer steps must never suspend`},
		{`{"op":"choice"}`, `composer "choice" needs a non-empty options list of effect nodes`},
		{`{"op":"optional","params":{"options":[]}}`, `composer "optional" needs a non-empty options list of effect nodes`},
		{`{"op":"choice","params":{"options":[` + pawn + `],"steps":[` + pawn + `]}}`, `composer "choice" has no param "steps"`},
		{`{"op":"choice","target":"source-controller","params":{"options":[` + pawn + `]}}`, `effect node op "choice" takes no target selector`},
		{choice(`{"op":"gain-bonus"}`), `op "gain-bonus" is not bound on the block surface`},
		{choice(`{"op":"place-pawn","trigger":"underControl","params":{"target":"cracker"}}`), `composer "choice" step op "place-pawn" must not carry a trigger`},
	}
	for _, c := range blockCases {
		if got := sequenceConstructionError(choiceNodeData(t, c.effect, optionalCardNode)); !strings.Contains(got, c.want) {
			t.Errorf("%s: construction error %q, want it to contain %q", c.effect, got, c.want)
		}
	}
	// An effect choice asks the block's controller, so it belongs in the underControl slot.
	if got := sequenceConstructionError(sequenceNodeData(t, choice(pawn))); got != `block server-farm inCybernet: composer "choice" asks the source block's controller, so it belongs in the underControl slot` {
		t.Errorf("inCybernet choice: %q", got)
	}
	// A suspending card effect must be its trigger's last effect.
	gain := `{"kind":"gain-bonus","amount":1}`
	if got := sequenceConstructionError(choiceNodeData(t, choiceBlockNode, optionalCardNode, gain)); got != `card move-1: effect op "optional" suspends (pending-choice), so it must be the last effect for trigger "on-play" (no continuation stack yet, T-DATA-024)` {
		t.Errorf("optional before another on-play effect: %q", got)
	}
	for _, effects := range [][]string{{gain, optionalCardNode}, {optionalCardNode, `{"kind":"gain-bonus","amount":1,"trigger":"end-turn"}`}} {
		if got := sequenceConstructionError(choiceNodeData(t, choiceBlockNode, effects...)); got != "ok" {
			t.Errorf("%v: %q", effects, got)
		}
	}
	// A successful Icebreak resolves the block's underControl effect before the card's on-icebreak effects.
	icebreak := `{"op":"gain-bonus","trigger":"on-icebreak"}`
	if got := sequenceConstructionError(choiceNodeData(t, choiceBlockNode, icebreak)); got != `block server-farm underControl: effect op "choice" suspends (pending-choice), so no card may have an on-icebreak effect (card move-1 resolves one after it; no continuation stack yet, T-DATA-024)` {
		t.Errorf("underControl choice with an on-icebreak card effect: %q", got)
	}
	if got := sequenceConstructionError(choiceNodeData(t, `{"op":"place-pawn","params":{"target":"cracker"}}`, icebreak)); got != "ok" {
		t.Errorf("non-suspending underControl node with an on-icebreak card effect: %q", got)
	}
	untriggered := `{"op":"choice","params":{"options":[{"op":"gain-bonus"}]}}`
	if got := sequenceConstructionError(choiceNodeData(t, choiceBlockNode, untriggered, gain)); got != `card move-1: effect op "choice" suspends (pending-choice), so it must be the last effect for trigger "on-play" (no continuation stack yet, T-DATA-024)` {
		t.Errorf("an absent card trigger is on-play: %q", got)
	}
}

// TestOpChoiceOffersOnlyResolvableOptions: an option is offered only if answering with it resolves (a dry run on
// a cloned state), so a `choice`, which has no `skip`, never strands its chooser on a response the reducer
// rejects; a composer option whose steps outrun the reserve is not offered, and with no option left the node
// resolves to nothing. The dry run leaves the real state, its RNG and its events untouched.
func TestOpChoiceOffersOnlyResolvableOptions(t *testing.T) {
	twice := `{"op":"choice","trigger":"on-play","params":{"options":[{"op":"sequence","params":{"steps":[{"op":"gain-bonus"},{"op":"gain-bonus"}]}},{"op":"gain-bonus"}]}}`
	gd := choiceNodeData(t, choiceBlockNode, twice)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	pool, err := BonusCounterPool(s)
	if err != nil || pool == nil {
		t.Fatalf("bonus pool %+v %v", pool, err)
	}
	s.Players[0].BonusCounters += pool.Reserve - 1
	resolved, err := ApplyCardEffectsForTrigger(s, gd, "p2", sequenceCard, "on-play", nil)
	if err != nil || len(resolved) != 1 || resolved[0].Kind != "pending-effect-choice" {
		t.Fatalf("open with one reserve counter: %+v %v", resolved, err)
	}
	before, rng := CloneState(s), *s.RNG
	snapshot, _ := json.Marshal(s)
	if got := responseOptions(EffectChoiceResponses(s, gd)); got != "option:1" {
		t.Fatalf("responses with one reserve counter: %s", got)
	}
	if after, _ := json.Marshal(s); string(after) != string(snapshot) || *s.RNG != rng {
		t.Fatal("listing the responses changed the state")
	}
	if result := ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, PlayerID: "p2", ChoiceID: s.PendingChoice.ID, OptionID: "option:0"}); result.Accepted || result.Error != "choose one of the current effect options" {
		t.Fatalf("unresolvable option 0: %+v", result)
	}
	if result := ApplyWithEvents(s, gd, Action{Type: ActResolveChoice, PlayerID: "p2", ChoiceID: s.PendingChoice.ID, OptionID: "option:1"}); !result.Accepted || s.PendingChoice != nil || s.Players[1].BonusCounters != before.Players[1].BonusCounters+1 {
		t.Fatalf("option 1: %+v", result)
	}
	// The reviewed deadlock: the only option outruns the reserve, so the choice does not open.
	only := choiceNodeData(t, choiceBlockNode, `{"op":"choice","params":{"options":[{"op":"sequence","params":{"steps":[{"op":"gain-bonus"},{"op":"gain-bonus"}]}}]}}`)
	s, err = sequenceConstruct(only)
	if err != nil {
		t.Fatal(err)
	}
	s.Players[0].BonusCounters += pool.Reserve - 1
	if resolved, err := ApplyCardEffectsForTrigger(s, only, "p2", sequenceCard, "on-play", nil); err != nil || len(resolved) != 0 || s.PendingChoice != nil {
		t.Fatalf("unresolvable only option: %+v %v %+v", resolved, err, s.PendingChoice)
	}
}

// TestOpChoiceDirectDispatchFailsClosed: the runtime rejects what construction would, and what only the
// runtime can see (no choosing player, no node address).
func TestOpChoiceDirectDispatchFailsClosed(t *testing.T) {
	gd := choiceNodeData(t, choiceBlockNode, optionalCardNode)
	s, pb := choicePlaced(t, gd)
	var slot domain.BlockEffect
	if err := json.Unmarshal([]byte(choiceBlockNode), &slot); err != nil {
		t.Fatal(err)
	}
	if _, err := ApplyBlockEffect(s, gd, pb.Coord, &slot); err == nil || err.Error() != `composer "choice" asks the source block's controller, so it belongs in the underControl slot` {
		t.Errorf("direct block dispatch: %v", err)
	}
	if _, err := ApplyCardEffectsForTrigger(s, gd, "nobody", sequenceCard, "on-play", nil); err == nil || err.Error() != `composer "optional" needs a choosing player` {
		t.Errorf("no choosing player: %v", err)
	}
	node, err := domain.DecodeEffectNode([]byte(optionalCardNode))
	if err != nil {
		t.Fatal(err)
	}
	op := registeredOp("optional")
	if _, err := op.Resolve(&OpContext{State: s, Data: gd, Surface: OpSurfaceCard, Actor: "p1"}, OpEffect{Node: node}); err == nil || err.Error() != `composer "optional" needs an addressable effect node (a block slot or card effect)` {
		t.Errorf("unaddressed node: %v", err)
	}
	if _, err := op.Resolve(&OpContext{State: s, Data: gd, Surface: OpSurfaceCard}, OpEffect{Card: &domain.CardEffect{Kind: "gain-bonus"}}); err == nil || err.Error() != `composer "optional" resolves only an effect node` {
		t.Errorf("descriptor effect: %v", err)
	}
	if got := EffectChoiceResponses(s, gd); len(got) != 0 {
		t.Errorf("responses with no effect choice pending: %+v", got)
	}
	// Unvalidated content (no construction) whose optional precedes another on-play effect: the callers'
	// rollback undoes the opened choice.
	unordered := choiceNodeData(t, choiceBlockNode, optionalCardNode, `{"kind":"gain-bonus","amount":1}`)
	if _, err := ApplyCardEffectsForTrigger(s, unordered, "p1", sequenceCard, "on-play", nil); err == nil || err.Error() != `card move-1: effect op "optional" suspends (pending-choice), so it must be the last effect for trigger "on-play" (no continuation stack yet, T-DATA-024)` {
		t.Errorf("unordered card effects: %v", err)
	}
}

func TestEffectNodeAddressResolvesFromGameData(t *testing.T) {
	gd := choiceNodeData(t, choiceBlockNode, `{"kind":"gain-bonus","amount":1}`, optionalCardNode)
	for address, want := range map[string]string{
		"block:server-farm:underControl#/effects/underControl":                  "choice",
		"block:server-farm:underControl#/effects/underControl/params/options/2": "area-attack",
		"card:move-1:on-play#/effects/1":                                        "optional",
		"card:move-1:on-play#/effects/1/params/options/1/params/steps/1":        "place-pawn",
	} {
		ref, err := effectNodeAt(gd, address)
		if err != nil || ref.Node.Op != want {
			t.Errorf("%s: %+v %v, want op %s", address, ref.Node, err, want)
		}
	}
	ref, err := effectNodeAt(gd, "card:move-1:on-play#/effects/1")
	if err != nil || ref.Surface != OpSurfaceCard || ref.RecordID != "move-1" || ref.Trigger != "on-play" {
		t.Errorf("card ref %+v %v", ref, err)
	}
	for _, address := range []string{
		"", "block:server-farm:underControl", "block:server-farm#/effects/underControl",
		"block:server-farm:inCybernet#/effects/inCybernet", "block:server-farm:underControl#/effects/inCybernet",
		"block:no-block:underControl#/effects/underControl", "card:move-1:on-play#/effects/0", "card:move-1:on-play#/effects/01",
		"card:move-1:end-turn#/effects/1", "card:move-1:on-play#/effects/9", "card:move-1:on-play#/effects/1/params/options/9",
		"card:move-1:on-play#/effects/1/params/steps/0", "card:move-1:on-play#/effects/1/options/0/x", "card:move-1:on-play#/effects/1/params/options",
		"zone:move-1:on-play#/effects/1", "card:move-1:on-play#effects/1",
	} {
		if _, err := effectNodeAt(gd, address); err == nil || err.Error() != `effect node address "`+address+`" does not name an effect node` {
			t.Errorf("%q: %v", address, err)
		}
	}
	if blockSlotAddress("yakuza", "underControl") != "block:yakuza:underControl#/effects/underControl" || cardEffectAddress("move-1", "on-play", 2) != "card:move-1:on-play#/effects/2" {
		t.Error("root addresses")
	}
	if childNodeAddress("", "steps", 0) != "" || childNodeAddress("card:a:on-play#/effects/0", "steps", 3) != "card:a:on-play#/effects/0/params/steps/3" {
		t.Error("child addresses")
	}
}
