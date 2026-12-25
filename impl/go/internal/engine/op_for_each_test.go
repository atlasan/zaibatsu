package engine

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Effect op `for-each` and `when` predicates (ADR-0027, T-DATA-013).
// Mirrors impl/ts/test/op-for-each.test.ts. Reuses the node-data helpers of op_sequence_test.go.

const (
	// Each controlled pawn's controller places Cracker on the source block: the first iteration places it,
	// the rest find it on the board (nil), so the block owner no longer gates the effect.
	blockForEach = `{"op":"for-each","target":"each-controlled-pawn","params":{"steps":[{"op":"place-pawn","params":{"target":"cracker"}}]}}`
	// Every player takes 2 counters, then 1 more if they control at least 2 pawns.
	cardForEach = `{"op":"for-each","trigger":"on-play","target":"each-player","params":{"steps":[{"op":"gain-bonus","params":{"amount":2}},{"op":"gain-bonus","when":{"test":"actor-controls-pawns","params":{"minimum":2}}}]}}`
	// A top-level card node guarded by a predicate the playing player fails: it resolves to nothing.
	cardGuarded = `{"op":"gain-bonus","trigger":"on-play","when":{"test":"actor-controls-pawns","params":{"minimum":3}}}`
)

func forEachData(t *testing.T) *domain.GameData {
	t.Helper()
	return sequenceNodeData(t, blockForEach, cardForEach, cardGuarded)
}

// forEachPlaced constructs gd and places the node block next to the Central Core.
func forEachPlaced(t *testing.T, gd *domain.GameData) (*domain.GameState, *domain.PlacedBlock) {
	t.Helper()
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	return s, placeNodeBlock(t, s, gd)
}

// placeNodeBlock places the node block next to the Central Core.
func placeNodeBlock(t *testing.T, s *domain.GameState, gd *domain.GameData) *domain.PlacedBlock {
	t.Helper()
	origin := domain.Coord{}
	placement := ValidPlacements(s.Cybernet, gd, origin, sequenceBlock)[0]
	pb, err := PlaceBlock(s, origin, placement.Dir, gd, sequenceBlock, placement.Rotation)
	if err != nil {
		t.Fatal(err)
	}
	return pb
}

func leafKinds(r *EffectResolution) []string {
	out := []string{}
	for _, leaf := range effectLeaves(r) {
		out = append(out, leaf.Kind)
	}
	return out
}

func TestOpForEachCatalogVectors(t *testing.T) { runOpVectors(t, "for-each") }

// forEachEvidence resolves the node block's each-controlled-pawn for-each, then the node card's on-play
// effects (the each-player for-each and the guarded top-level node), then the same card again with the
// reserve one counter short of the for-each demand, which gives what the reserve holds (ADR-0042).
func forEachEvidence(t *testing.T) map[string]any {
	t.Helper()
	gd := forEachData(t)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	initial := Snapshot(s)
	pb := placeNodeBlock(t, s, gd)
	blockEvents := []EngineEvent{}
	block, err := ApplyBlockEffectForTrigger(s, gd, pb.Coord, BlockEffectInCybernet, &blockEvents)
	if err != nil {
		t.Fatal(err)
	}
	card, err := ApplyCardEffectsForTrigger(s, gd, s.Players[0].ID, sequenceCard, "on-play", nil)
	if err != nil {
		t.Fatal(err)
	}
	afterCard := Snapshot(s)
	pool, err := BonusCounterPool(s)
	if err != nil || pool == nil {
		t.Fatalf("bonus pool %+v %v", pool, err)
	}
	// The card's for-each demands 5 (2 + 1 for p1, who now controls two pawns, and 2 for p2): leave 4.
	s.Players[1].BonusCounters += pool.Reserve - 4
	short, err := ApplyCardEffectsForTrigger(s, gd, s.Players[0].ID, sequenceCard, "on-play", nil)
	if err != nil {
		t.Fatal(err)
	}
	shortAmounts := []int{}
	for _, r := range short {
		for _, leaf := range effectLeaves(r) {
			shortAmounts = append(shortAmounts, leaf.Amount)
		}
	}
	after, err := BonusCounterPool(s)
	if err != nil {
		t.Fatal(err)
	}
	cardLeaves := []string{}
	for _, r := range card {
		cardLeaves = append(cardLeaves, leafKinds(r)...)
	}
	value := map[string]any{
		"initial": initial, "placed": map[string]any{"coord": pb.Coord, "rotation": pb.Rotation},
		"block": block, "blockEvents": blockEvents, "blockLeaves": leafKinds(block),
		"card": card, "cardLeaves": cardLeaves, "afterCard": afterCard,
		"shortfall": map[string]any{"amounts": shortAmounts, "reserve": after.Reserve},
	}
	raw, _ := json.Marshal(value)
	var got map[string]any
	_ = json.Unmarshal(raw, &got)
	return got
}

// TestOpForEachSharedGolden compares the evidence with golden/op-for-each.json, written by
// UPDATE_GOLDEN=1 bun test impl/ts/test/op-for-each.test.ts.
func TestOpForEachSharedGolden(t *testing.T) {
	got := forEachEvidence(t)
	var want map[string]any
	if err := json.Unmarshal([]byte(readGolden(t, "op-for-each.json")), &want); err != nil || !reflect.DeepEqual(got, want) {
		for key := range want {
			if !reflect.DeepEqual(got[key], want[key]) {
				t.Errorf("op for-each evidence %s: got %v, want %v", key, got[key], want[key])
			}
		}
		t.Fatal("op for-each shared evidence mismatch")
	}
}

func TestOpForEachIteratesSelectedActorsInOrder(t *testing.T) {
	gd := forEachData(t)
	s, pb := forEachPlaced(t, gd)
	block, err := ApplyBlockEffectForTrigger(s, gd, pb.Coord, BlockEffectInCybernet)
	if err != nil || block == nil || block.Kind != "for-each" || len(block.Steps) != 1 {
		t.Fatalf("block for-each %+v, %v", block, err)
	}
	if pawn := block.Steps[0].Pawn; pawn == nil || pawn.PawnID != "cracker" || pawn.OwnerID != "p1" {
		t.Fatalf("the first controlled pawn's controller (p1) places Cracker: %+v", block.Steps[0])
	}
	if got := ControlledPawnCount(s, "p1"); got != 2 {
		t.Fatalf("p1 controls %d pawns, want 2", got)
	}
	card, err := ApplyCardEffectsForTrigger(s, gd, s.Players[1].ID, sequenceCard, "on-play", nil)
	if err != nil || len(card) != 1 || card[0].Kind != "for-each" {
		t.Fatalf("card effects %+v, %v: the guarded node must resolve to nothing", card, err)
	}
	var got []EffectResolution
	for _, leaf := range effectLeaves(card[0]) {
		got = append(got, *leaf)
	}
	want := []EffectResolution{{Kind: "gain-bonus", PlayerID: "p1", Amount: 2}, {Kind: "gain-bonus", PlayerID: "p1", Amount: 1}, {Kind: "gain-bonus", PlayerID: "p2", Amount: 2}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("each-player leaves %+v, want %+v (s.Players order whoever plays the card)", got, want)
	}
	if raw, _ := json.Marshal(&EffectResolution{Kind: "for-each"}); string(raw) != `{"kind":"for-each","steps":[]}` {
		t.Fatalf("an empty for-each keeps its steps list: %s", raw)
	}
	actors, err := forEachActors(s, "each-controlled-pawn")
	if err != nil || strings.Join(actors, ",") != "p1,p1,p2" {
		t.Fatalf("each-controlled-pawn actors %v %v", actors, err)
	}
}

// TestOpForEachShortReserveGivesWhatItHolds: the iterations pay in order while counters last; the one the
// reserve cannot cover gives what is left and later ones give nothing (ADR-0042).
func TestOpForEachShortReserveGivesWhatItHolds(t *testing.T) {
	gd := forEachData(t)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	pool, err := BonusCounterPool(s)
	if err != nil || pool == nil {
		t.Fatalf("bonus pool %+v %v", pool, err)
	}
	// Demand 4 (2 per player; no player controls two pawns): a reserve of 3 pays p1 2 and p2 1.
	s.Players[1].BonusCounters += pool.Reserve - 3
	p1, p2 := s.Players[0].BonusCounters, s.Players[1].BonusCounters
	card, err := ApplyCardEffectsForTrigger(s, gd, s.Players[0].ID, sequenceCard, "on-play", nil)
	if err != nil || len(card) != 1 || len(card[0].Steps) != 2 {
		t.Fatalf("a short reserve still runs every iteration: %+v %v", card, err)
	}
	if s.Players[0].BonusCounters != p1+2 || s.Players[1].BonusCounters != p2+1 {
		t.Fatalf("paid in order: p1 +%d, p2 +%d", s.Players[0].BonusCounters-p1, s.Players[1].BonusCounters-p2)
	}
	if after, _ := BonusCounterPool(s); after.Reserve != 0 {
		t.Fatal("the reserve is spent", after.Reserve)
	}
}

// TestPredicateActorControlsPawns: the predicate counts the context actor's controlled pawns, an empty
// actor controls none, and a `when` guards a top-level node and a sequence step at resolution time.
func TestPredicateActorControlsPawns(t *testing.T) {
	gd := forEachData(t)
	s, err := sequenceConstruct(gd)
	if err != nil {
		t.Fatal(err)
	}
	p := registeredPredicate("actor-controls-pawns")
	if p == nil {
		t.Fatal("actor-controls-pawns is not registered")
	}
	params := func(minimum string) map[string]json.RawMessage {
		return map[string]json.RawMessage{"minimum": json.RawMessage(minimum)}
	}
	for _, c := range []struct {
		actor, minimum string
		want           bool
	}{{"p1", "1", true}, {"p1", "2", false}, {"", "1", false}, {"nobody", "1", false}} {
		if got := p.Test(&OpContext{State: s, Data: gd, Actor: c.actor}, params(c.minimum)); got != c.want {
			t.Errorf("actor %q minimum %s: %v, want %v", c.actor, c.minimum, got, c.want)
		}
	}
	s, pb := forEachPlaced(t, gd)
	var guarded domain.BlockEffect
	if err := json.Unmarshal([]byte(`{"op":"place-pawn","when":{"test":"actor-controls-pawns","params":{"minimum":1}},"params":{"target":"cracker"}}`), &guarded); err != nil {
		t.Fatal(err)
	}
	// The placed block is uncontrolled (actor ""), so its guard fails and place-pawn never runs.
	if r, err := ApplyBlockEffect(s, gd, pb.Coord, &guarded); err != nil || r != nil || s.Cybernet.PawnByID("cracker") != nil {
		t.Fatalf("failing guard: %+v %v", r, err)
	}
	// A sequence step's guard reads the state the earlier steps left: p1 controls two pawns once
	// place-pawn resolves, so minimum 2 passes and minimum 3 drops the guarded step.
	for _, c := range []struct{ minimum, want string }{{"2", "place-pawn,gain-bonus"}, {"3", "place-pawn"}} {
		card := `{"op":"sequence","params":{"steps":[{"op":"place-pawn","params":{"target":"cracker"}},{"op":"gain-bonus","when":{"test":"actor-controls-pawns","params":{"minimum":` + c.minimum + `}}}]}}`
		gd := sequenceNodeData(t, blockForEach, card)
		s, pb := forEachPlaced(t, gd)
		resolved, err := ApplyCardEffectsForTrigger(s, gd, s.Players[0].ID, sequenceCard, "on-play", &pb.Coord)
		if err != nil || len(resolved) != 1 || strings.Join(leafKinds(resolved[0]), ",") != c.want {
			t.Errorf("guarded sequence step minimum %s: %+v %v, want leaves %s", c.minimum, resolved, err, c.want)
		}
	}
}

// TestOpForEachReadsGuardsBeforeResolving: one for-each reads every step's guard before any step
// resolves, while a sequence resolves each step (here, each for-each) on the state the earlier left.
func TestOpForEachReadsGuardsBeforeResolving(t *testing.T) {
	steps := `[{"op":"place-pawn","params":{"target":"cracker"}},{"op":"gain-bonus","when":{"test":"actor-controls-pawns","params":{"minimum":2}}}]`
	oneForEach := `{"op":"for-each","target":"each-player","params":{"steps":` + steps + `}}`
	split := `{"op":"sequence","params":{"steps":[{"op":"for-each","target":"each-player","params":{"steps":[{"op":"place-pawn","params":{"target":"cracker"}}]}},{"op":"for-each","target":"each-player","params":{"steps":[{"op":"gain-bonus","when":{"test":"actor-controls-pawns","params":{"minimum":2}}}]}}]}}`
	for _, c := range []struct{ card, want string }{{oneForEach, "place-pawn"}, {split, "place-pawn,gain-bonus"}} {
		gd := sequenceNodeData(t, blockForEach, c.card)
		if got := sequenceConstructionError(gd); got != "ok" {
			t.Fatalf("%s: %s", c.card, got)
		}
		s, pb := forEachPlaced(t, gd)
		card, err := ApplyCardEffectsForTrigger(s, gd, s.Players[0].ID, sequenceCard, "on-play", &pb.Coord)
		if err != nil || len(card) != 1 || strings.Join(leafKinds(card[0]), ",") != c.want {
			t.Errorf("%s: %+v %v, want leaves %s", c.card, card, err, c.want)
		}
	}
}

func TestOpForEachConstructionRejectsUnexecutableNodes(t *testing.T) {
	if got := sequenceConstructionError(forEachData(t)); got != "ok" {
		t.Fatalf("valid for-each content rejected: %s", got)
	}
	each := func(target, node string) string {
		return `{"op":"for-each","target":"` + target + `","params":{"steps":[` + node + `]}}`
	}
	pawn := `{"op":"place-pawn","params":{"target":"cracker"}}`
	cases := []struct{ effect, want string }{
		{`{"op":"for-each","params":{"steps":[` + pawn + `]}}`, `effect node op "for-each" needs a target selector (each-controlled-pawn, each-player)`},
		{each("cybernet", pawn), `effect node op "for-each" target "cybernet" is not one of its selectors (each-controlled-pawn, each-player)`},
		{each("each-player", `{"op":"area-attack"}`), `composer "for-each" step op "area-attack" is not actor-scoped; its steps run once per selected actor`},
		{each("each-player", `{"op":"sacrifice-per-player","params":{"amount":1,"minimumControlledPawns":1}}`), `composer "for-each" step op "sacrifice-per-player" suspends (batch); a composer step may suspend only through an effect choice`},
		{each("each-player", `{"op":"sequence","params":{"steps":[`+pawn+`]}}`), `composer "for-each" step op "sequence" is not actor-scoped`},
		{each("each-player", `{"op":"place-pawn","trigger":"inCybernet","params":{"target":"cracker"}}`), `composer "for-each" step op "place-pawn" must not carry a trigger`},
		{`{"op":"for-each","target":"each-player"}`, `composer "for-each" needs a non-empty steps list of effect nodes`},
		{`{"op":"sequence","target":"each-player","params":{"steps":[` + pawn + `]}}`, `effect node op "sequence" takes no target selector`},
		{`{"op":"area-attack","target":"cybernet"}`, `effect node op "area-attack" takes no target selector`},
		{`{"op":"area-attack","when":{"test":"always"}}`, `effect node op "area-attack" has a when condition "always", but no such predicate is registered`},
		{each("each-player", `{"op":"place-pawn","when":{"test":"actor-controls-pawns"},"params":{"target":"cracker"}}`), `effect node op "place-pawn" when "actor-controls-pawns" needs param "minimum"`},
		{each("each-player", `{"op":"place-pawn","when":{"test":"actor-controls-pawns","params":{"minimum":0}},"params":{"target":"cracker"}}`), `effect node op "place-pawn" when "actor-controls-pawns" param "minimum" must be a positive integer`},
		{each("each-player", `{"op":"place-pawn","when":{"test":"actor-controls-pawns","params":{"minimum":1.5}},"params":{"target":"cracker"}}`), `param "minimum" must be a positive integer`},
		{each("each-player", `{"op":"place-pawn","when":{"test":"actor-controls-pawns","params":{"minimum":"2"}},"params":{"target":"cracker"}}`), `param "minimum" must be a positive integer`},
		{`{"op":"for-each","target":"each-player","when":{"test":"actor-controls-pawns","params":{"minimum":1,"zone":"board"}},"params":{"steps":[` + pawn + `]}}`, `effect node op "for-each" when "actor-controls-pawns" takes no param "zone"`},
	}
	for _, c := range cases {
		if got := sequenceConstructionError(sequenceNodeData(t, c.effect)); !strings.Contains(got, c.want) {
			t.Errorf("%s: construction error %q, want it to contain %q", c.effect, got, c.want)
		}
	}
	for _, minimum := range []string{"1.0", "1e0", "3"} {
		effect := each("each-controlled-pawn", `{"op":"place-pawn","when":{"test":"actor-controls-pawns","params":{"minimum":`+minimum+`}},"params":{"target":"cracker"}}`)
		if got := sequenceConstructionError(sequenceNodeData(t, effect)); got != "ok" {
			t.Errorf("integral minimum %s: %q", minimum, got)
		}
	}
	if got := sequenceConstructionError(sequenceNodeData(t, blockForEach, `{"op":"for-each","target":"each-player","params":{"steps":[{"op":"area-attack"}]}}`)); !strings.Contains(got, `card `+sequenceCard+`: composer "for-each" step op "area-attack" is not actor-scoped`) {
		t.Errorf("card for-each with a non-actor-scoped step: %q", got)
	}
}

// TestOpForEachDirectDispatchFailsClosed: the runtime rejects what construction would.
func TestOpForEachDirectDispatchFailsClosed(t *testing.T) {
	gd := forEachData(t)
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
	for raw, want := range map[string]string{
		`{"op":"for-each","target":"each-player","params":{"steps":[{"op":"area-attack"}]}}`:                                               `composer "for-each" step op "area-attack" is not actor-scoped; its steps run once per selected actor`,
		`{"op":"for-each","target":"source-block","params":{"steps":[{"op":"place-pawn","params":{"target":"cracker"}}]}}`:                 `effect node op "for-each" target "source-block" is not one of its selectors (each-controlled-pawn, each-player)`,
		`{"op":"sequence","params":{"steps":[{"op":"area-attack","when":{"test":"actor-controls-pawns","params":{"minimum":-1}}}]}}`:       `effect node op "area-attack" when "actor-controls-pawns" param "minimum" must be a positive integer`,
		`{"op":"for-each","target":"each-player","params":{"steps":[{"op":"place-pawn","when":{"test":"nope"},"params":{"target":"x"}}]}}`: `effect node op "place-pawn" has a when condition "nope", but no such predicate is registered`,
	} {
		if _, err := ApplyBlockEffect(s, gd, domain.Coord{}, node(raw)); err == nil || err.Error() != want {
			t.Errorf("%s: %v, want %q", raw, err, want)
		}
	}
	if _, err := forEachActors(s, "cybernet"); err == nil || err.Error() != `composer "for-each" cannot iterate selector "cybernet"` {
		t.Errorf("unknown selector: %v", err)
	}
	op := registeredOp("for-each")
	if _, err := op.Resolve(&OpContext{State: s, Data: gd, Surface: OpSurfaceCard}, OpEffect{Card: &domain.CardEffect{Kind: "gain-bonus"}}); err == nil || err.Error() != `composer "for-each" resolves only an effect node` {
		t.Errorf("descriptor effect: %v", err)
	}
}
