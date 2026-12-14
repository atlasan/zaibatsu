package engine

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op `sequence` and the effect vocabulary node (ADR-0027, T-DATA-011).
// Mirrors impl/ts/test/op-sequence.test.ts.

const (
	sequenceBlock = "server-farm"
	sequenceCard  = "move-1"
	blockSequence = `{"op":"sequence","params":{"steps":[{"op":"area-attack"},{"op":"place-pawn","params":{"target":"cracker"}},{"op":"area-attack","params":{"amount":2}}]}}`
	cardSequence  = `{"op":"sequence","trigger":"on-play","params":{"steps":[{"op":"gain-bonus","params":{"amount":2}},{"op":"place-pawn","params":{"target":"cracker"}}]}}`
)

// sequenceNodeData is canonical data with one block slot and the card effects of one card authored
// as nodes (both mirrors build the same copy); the canonical data itself is not modified.
func sequenceNodeData(t *testing.T, inCybernet string, cardEffects ...string) *domain.GameData {
	t.Helper()
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	if len(cardEffects) == 0 {
		cardEffects = []string{cardSequence}
	}
	cp := *gd
	cp.Blocks = append([]domain.Block{}, gd.Blocks...)
	cp.Cards = append([]domain.ActionCard{}, gd.Cards...)
	var slot domain.BlockEffect
	if err := json.Unmarshal([]byte(inCybernet), &slot); err != nil {
		t.Fatalf("decode block node %s: %v", inCybernet, err)
	}
	for i := range cp.Blocks {
		if cp.Blocks[i].ID == sequenceBlock {
			cp.Blocks[i].Effects = domain.BlockEffects{InCybernet: &slot}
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

func sequenceConstruct(gd *domain.GameData) (*domain.GameState, error) {
	return NewGame(Config{Data: gd, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42})
}

func sequenceConstructionError(gd *domain.GameData) string {
	if _, err := sequenceConstruct(gd); err != nil {
		return err.Error()
	}
	return "ok"
}

func TestOpSequenceCatalogVectors(t *testing.T) { runOpVectors(t, "sequence") }

// sequenceEvidence places the node block next to the Central Core with both players' pawns on its
// space, resolves its inCybernet sequence, then the node card's on-play sequence.
func sequenceEvidence(t *testing.T) map[string]any {
	t.Helper()
	gd := sequenceNodeData(t, blockSequence)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	initial := Snapshot(s)
	origin := domain.Coord{}
	placement := ValidPlacements(s.Cybernet, gd, origin, sequenceBlock)[0]
	pb, err := PlaceBlock(s, origin, placement.Dir, gd, sequenceBlock, placement.Rotation)
	if err != nil {
		t.Fatal(err)
	}
	// Seed 8: the one-skull roll spares both pawns and the two-skull roll eliminates both, so each step reports targets.
	for _, player := range s.Players {
		pawn := s.Cybernet.PawnByID(player.PawnID)
		pawn.Coord, pawn.SpaceID = pb.Coord, "a"
	}
	s.RNG = domain.NewRNG(8)
	blockEvents := []EngineEvent{}
	block, err := ApplyBlockEffectForTrigger(s, gd, pb.Coord, BlockEffectInCybernet, &blockEvents)
	if err != nil {
		t.Fatal(err)
	}
	card, err := ApplyCardEffectsForTrigger(s, gd, s.Players[0].ID, sequenceCard, "on-play", nil)
	if err != nil {
		t.Fatal(err)
	}
	leaves := []string{}
	for _, leaf := range effectLeaves(block) {
		leaves = append(leaves, leaf.Kind)
	}
	value := map[string]any{"initial": initial, "placed": map[string]any{"coord": pb.Coord, "rotation": pb.Rotation}, "block": block, "blockEvents": blockEvents, "blockLeaves": leaves, "card": card, "finished": Snapshot(s)}
	raw, _ := json.Marshal(value)
	var got map[string]any
	_ = json.Unmarshal(raw, &got)
	return got
}

// TestOpSequenceSharedGolden compares the evidence with golden/op-sequence.json, written by
// UPDATE_GOLDEN=1 bun test impl/ts/test/op-sequence.test.ts.
func TestOpSequenceSharedGolden(t *testing.T) {
	got := sequenceEvidence(t)
	var want map[string]any
	if err := json.Unmarshal([]byte(readGolden(t, "op-sequence.json")), &want); err != nil || !reflect.DeepEqual(got, want) {
		for key := range want {
			if !reflect.DeepEqual(got[key], want[key]) {
				t.Errorf("op sequence evidence %s: got %v, want %v", key, got[key], want[key])
			}
		}
		t.Fatal("op sequence shared evidence mismatch")
	}
}

func TestOpSequenceResolvesStepsInOrder(t *testing.T) {
	gd := sequenceNodeData(t, blockSequence)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	origin := domain.Coord{}
	placement := ValidPlacements(s.Cybernet, gd, origin, sequenceBlock)[0]
	pb, err := PlaceBlock(s, origin, placement.Dir, gd, sequenceBlock, placement.Rotation)
	if err != nil {
		t.Fatal(err)
	}
	block, err := ApplyBlockEffectForTrigger(s, gd, pb.Coord, BlockEffectInCybernet)
	if err != nil || block == nil || block.Kind != "sequence" {
		t.Fatalf("block sequence resolution %+v, %v", block, err)
	}
	var kinds []string
	for _, leaf := range effectLeaves(block) {
		kinds = append(kinds, leaf.Kind)
	}
	if strings.Join(kinds, ",") != "area-attack,area-attack" {
		t.Fatalf("block leaves %v: the nil place-pawn step must be left out", kinds)
	}
	card, err := ApplyCardEffectsForTrigger(s, gd, s.Players[0].ID, sequenceCard, "on-play", nil)
	if err != nil || len(card) != 1 || card[0].Kind != "sequence" {
		t.Fatalf("card sequence %+v, %v", card, err)
	}
	if leaves := effectLeaves(card[0]); len(leaves) != 1 || !reflect.DeepEqual(*leaves[0], EffectResolution{Kind: "gain-bonus", PlayerID: "p1", Amount: 2}) {
		t.Fatalf("card leaves %+v", leaves)
	}
}

// TestAreaAttackWithNoTargetsListsEmptyTargets: an area attack on a block no pawn stands on reports
// "targets":[] (Go once marshalled null here while TS gave []), inside a sequence as on its own. A card
// node with an empty trigger built in code fires on on-play, as an absent trigger does.
func TestAreaAttackWithNoTargetsListsEmptyTargets(t *testing.T) {
	gd := sequenceNodeData(t, blockSequence)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	origin := domain.Coord{}
	placement := ValidPlacements(s.Cybernet, gd, origin, sequenceBlock)[0]
	pb, err := PlaceBlock(s, origin, placement.Dir, gd, sequenceBlock, placement.Rotation)
	if err != nil {
		t.Fatal(err)
	}
	r, err := ApplyBlockEffect(s, gd, pb.Coord, &domain.BlockEffect{Kind: "area-attack"})
	if err != nil || r == nil || r.Result == nil {
		t.Fatalf("area attack: %+v %v", r, err)
	}
	if raw, _ := json.Marshal(r.Result.Targets); string(raw) != "[]" {
		t.Fatalf("empty area attack targets JSON %s", raw)
	}
	for i := range gd.Cards {
		if gd.Cards[i].ID == sequenceCard {
			gd.Cards[i].Effects = []domain.CardEffect{{Node: &domain.EffectNode{Op: "gain-bonus", Trigger: "", Params: map[string]json.RawMessage{"amount": json.RawMessage("1")}}}}
		}
	}
	card, err := ApplyCardEffectsForTrigger(s, gd, s.Players[0].ID, sequenceCard, "on-play", nil)
	if err != nil || len(card) != 1 || card[0].Kind != "gain-bonus" {
		t.Fatalf("empty-trigger card node on on-play: %+v %v", card, err)
	}
}

func TestEffectLeavesFlattensSequences(t *testing.T) {
	award := &EffectResolution{Kind: "gain-bonus", PlayerID: "p1", Amount: 1}
	core := &EffectResolution{Kind: "controller-core"}
	if effectLeaves(nil) != nil {
		t.Fatal("nil has no leaves")
	}
	if got := effectLeaves(award); len(got) != 1 || got[0] != award {
		t.Fatalf("a single resolution is its own leaf: %v", got)
	}
	nested := &EffectResolution{Kind: "sequence", Steps: []*EffectResolution{award, {Kind: "sequence", Steps: []*EffectResolution{core, award}}}}
	if got := effectLeaves(nested); len(got) != 3 || got[0] != award || got[1] != core || got[2] != award {
		t.Fatalf("nested leaves %v", got)
	}
}

// TestOpSequenceWithNoResolvedStepListsNoSteps: an all-nil sequence still resolves, and its JSON keeps
// an empty steps list as the TS resolution does.
func TestOpSequenceWithNoResolvedStepListsNoSteps(t *testing.T) {
	gd := sequenceNodeData(t, blockSequence)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	var e domain.BlockEffect
	if err := json.Unmarshal([]byte(`{"op":"sequence","params":{"steps":[{"op":"place-pawn","params":{"target":"cracker"}}]}}`), &e); err != nil {
		t.Fatal(err)
	}
	r, err := ApplyBlockEffect(s, gd, domain.Coord{Q: 9, R: 9}, &e)
	if err != nil || r == nil || len(r.Steps) != 0 {
		t.Fatalf("all-nil sequence: %+v %v", r, err)
	}
	if raw, _ := json.Marshal(r); string(raw) != `{"kind":"sequence","steps":[]}` {
		t.Fatalf("all-nil sequence JSON %s", raw)
	}
	if raw, _ := json.Marshal(&EffectResolution{Kind: "gain-bonus", PlayerID: "p1", Amount: 1}); string(raw) != `{"kind":"gain-bonus","playerId":"p1","amount":1}` {
		t.Fatalf("other resolutions keep their JSON: %s", raw)
	}
}

func TestOpSequenceConstructionRejectsUnexecutableNodes(t *testing.T) {
	if got := sequenceConstructionError(sequenceNodeData(t, blockSequence)); got != "ok" {
		t.Fatalf("valid node content rejected: %s", got)
	}
	step := func(node string) string { return `{"op":"sequence","params":{"steps":[` + node + `]}}` }
	cases := []struct{ effect, want string }{
		{`{"op":"no-such-op"}`, `block ` + sequenceBlock + ` inCybernet: unsupported effect op "no-such-op"`},
		{`{"op":"area-attack","trigger":"on-play"}`, `block slot effect node op "area-attack" must not carry a trigger`},
		{`{"op":"area-attack","target":"cybernet"}`, `effect node op "area-attack" takes no target selector`},
		{`{"op":"area-attack","when":{"test":"always"}}`, `effect node op "area-attack" has a when condition "always", but no such predicate is registered`},
		{`{"op":"area-attack","params":{"amount":0}}`, `effect node op "area-attack" param "amount" is 0, false or ""`},
		{`{"op":"area-attack","params":{"amount":"2"}}`, `effect node op "area-attack" param "amount" must be an integer`},
		{`{"op":"area-attack","params":{"skulls":2}}`, `effect node op "area-attack" takes no param "skulls"`},
		// Descriptor fields the op does not take: a legacy slot's whole-block validators reject them, so a node must too.
		{`{"op":"area-attack","params":{"scope":"adjacent-blocks","optional":true}}`, `effect node op "area-attack" takes no param "optional"`},
		{`{"op":"area-attack","params":{"markerThreshold":2}}`, `effect node op "area-attack" takes no param "markerThreshold"`},
		{`{"op":"area-attack","params":{"minimumControlledPawns":1}}`, `effect node op "area-attack" takes no param "minimumControlledPawns"`},
		{step(`{"op":"area-attack","params":{"scope":"adjacent-blocks"}}`), `effect node op "area-attack" takes no param "scope"`},
		{step(`{"op":"place-pawn","params":{"target":"cracker","markerThreshold":2}}`), `effect node op "place-pawn" takes no param "markerThreshold"`},
		{`{"op":"gain-bonus"}`, `op "gain-bonus" is not bound on the block surface`},
		{`{"op":"controller-core"}`, `unsupported block effect op "controller-core" on inCybernet`},
		{`{"op":"gain-bonus-all-players","params":{"amount":1}}`, `op "gain-bonus-all-players" is policed by the whole-block validator`},
		{`{"op":"sequence"}`, `composer "sequence" needs a non-empty steps list of effect nodes`},
		{`{"op":"sequence","params":{"steps":[]}}`, `composer "sequence" needs a non-empty steps list of effect nodes`},
		{`{"op":"sequence","params":{"steps":[{"op":"area-attack"}],"extra":1}}`, `composer "sequence" has no param "extra"`},
		{step(`{"op":"discard-per-controlled-pawn"}`), `composer "sequence" step op "discard-per-controlled-pawn" suspends (batch); a composer step may suspend only through an effect choice`},
		{step(`{"op":"area-attack","trigger":"inCybernet"}`), `composer "sequence" step op "area-attack" must not carry a trigger`},
		{step(`{"kind":"area-attack"}`), `composer "sequence" steps: effect node: unknown field "kind"`},
		{step(step(`{"op":"gain-bonus-all-players","params":{"amount":1}}`)), `op "gain-bonus-all-players" is policed by the whole-block validator`},
	}
	for _, c := range cases {
		if got := sequenceConstructionError(sequenceNodeData(t, c.effect)); !strings.Contains(got, c.want) {
			t.Errorf("%s: construction error %q, want it to contain %q", c.effect, got, c.want)
		}
	}
	// An integral JSON number is an integer however it is written (TS and the schema read 1.0 as 1).
	for _, amount := range []string{"1.0", "1e0", "2"} {
		if got := sequenceConstructionError(sequenceNodeData(t, `{"op":"area-attack","params":{"amount":`+amount+`}}`)); got != "ok" {
			t.Errorf("integral amount %s: %q", amount, got)
		}
	}
	if got := sequenceConstructionError(sequenceNodeData(t, `{"op":"area-attack","params":{"amount":1.5}}`)); !strings.Contains(got, `param "amount" must be an integer`) {
		t.Errorf("fractional amount: %q", got)
	}
	// An empty trigger or target built in code is absent (Go's zero value), as TS treats it; the decoders reject it in data.
	empty := *sequenceNodeData(t, blockSequence)
	empty.Blocks = append([]domain.Block{}, empty.Blocks...)
	for i := range empty.Blocks {
		if empty.Blocks[i].ID == sequenceBlock {
			empty.Blocks[i].Effects = domain.BlockEffects{InCybernet: &domain.BlockEffect{Node: &domain.EffectNode{Op: "area-attack", Trigger: "", Target: ""}}}
		}
	}
	if got := sequenceConstructionError(&empty); got != "ok" {
		t.Errorf("code-built node with empty trigger and target: %q", got)
	}
	if got := sequenceConstructionError(sequenceNodeData(t, blockSequence, `{"op":"area-attack"}`)); got != `card `+sequenceCard+`: op "area-attack" is not bound on the card surface` {
		t.Errorf("card node on an unbound op: %q", got)
	}
	if got := sequenceConstructionError(sequenceNodeData(t, blockSequence, `{"op":"gain-bonus","params":{"trigger":"on-play"}}`)); !strings.Contains(got, `effect node op "gain-bonus" takes no param "trigger"`) {
		t.Errorf("card node trigger param: %q", got)
	}
}

// TestOpSequenceDirectDispatchFailsClosed: the runtime adapter rejects what construction would.
func TestOpSequenceDirectDispatchFailsClosed(t *testing.T) {
	gd := sequenceNodeData(t, blockSequence)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	node := func(raw string) *domain.BlockEffect {
		var e domain.BlockEffect
		if err := json.Unmarshal([]byte(raw), &e); err != nil {
			t.Fatal(err)
		}
		return &e
	}
	if _, err := ApplyBlockEffect(s, gd, domain.Coord{}, node(`{"op":"no-such-op"}`)); err == nil || err.Error() != `unsupported effect op "no-such-op"` {
		t.Errorf("unknown op: %v", err)
	}
	attack := `{"op":"sequence","params":{"steps":[{"op":"attack-pawn","params":{"amount":1,"scope":"adjacent-blocks","optional":true}}]}}`
	if _, err := ApplyBlockEffect(s, gd, domain.Coord{}, node(attack)); err == nil || err.Error() != `composer "sequence" step op "attack-pawn" suspends (pending-choice); a composer step may suspend only through an effect choice` {
		t.Errorf("suspending step: %v", err)
	}
	op, effect, err := nodeEffect(OpSurfaceBlock, node(`{"op":"area-attack","params":{"amount":2,"text":"two skulls"}}`).Node)
	if err != nil || op.ID != "area-attack" || effect.Block == nil || !reflect.DeepEqual(*effect.Block, domain.BlockEffect{Kind: "area-attack", Amount: 2, Text: "two skulls"}) || effect.Node == nil {
		t.Errorf("block adapter: %+v %v", effect, err)
	}
	var card domain.CardEffect
	if err := json.Unmarshal([]byte(`{"op":"gain-bonus","trigger":"end-turn","params":{"amount":3}}`), &card); err != nil {
		t.Fatal(err)
	}
	if _, effect, err := nodeEffect(OpSurfaceCard, card.Node); err != nil || effect.Card == nil || !reflect.DeepEqual(*effect.Card, domain.CardEffect{Kind: "gain-bonus", Amount: 3, Trigger: "end-turn"}) {
		t.Errorf("card adapter: %+v %v", effect, err)
	}
}
