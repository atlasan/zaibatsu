package engine

import (
	"encoding/json"
	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func cardMarkerFixture(t *testing.T) malwareFixture {
	t.Helper()
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	s, err := NewGame(Config{Data: gd, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42})
	if err != nil {
		t.Fatal(err)
	}
	s.Phase = domain.PhaseAction
	for _, p := range s.Players {
		s.Deck = append(s.Deck, p.Hand...)
		p.Hand = []string{}
	}
	f := malwareFixture{gd: gd, s: s, actor: s.Players[0].PawnID, target: s.Players[1].PawnID}
	f.take(t, 0, "worm")
	f.take(t, 1, "lima-flag")
	s.BlockPile = slices.DeleteFunc(s.BlockPile, func(id string) bool { return id == "idoru" })
	s.Cybernet.Blocks = append(s.Cybernet.Blocks, &domain.PlacedBlock{BlockID: "idoru", Coord: domain.Coord{Q: 1}})
	s.Reserve = slices.DeleteFunc(s.Reserve, func(id string) bool { return id == "idoru" })
	s.Cybernet.PlacePawn(&domain.PawnOnBoard{PawnID: "idoru", Coord: domain.Coord{Q: 1}, SpaceID: "idoru"})
	for _, p := range s.Cybernet.Pawns {
		p.Coord = domain.Coord{Q: 1}
		p.SpaceID = "idoru"
	}
	s.RNG = domain.NewRNG(79)
	return f
}
func cardMarkerAction(f malwareFixture, i int) Action {
	card := "worm"
	if i == 1 {
		card = "lima-flag"
	}
	return Action{Type: ActPlayIcebreakPawn, PawnID: f.s.Players[i].PawnID, TargetID: "idoru", CardID: card}
}

func TestIdoruAttributesAndSharedControlMarkerEvidence(t *testing.T) {
	f := cardMarkerFixture(t)
	p, _ := f.gd.PawnByID("idoru")
	if len(p.Class) != 0 || len(p.Abilities) != 0 || !reflect.DeepEqual(p.IceFaces, []int{1, 6}) || p.Provisional || p.Movement.Activation != "card" || p.Movement.Steps != 0 || !reflect.DeepEqual(p.Slots, []string{"add-on", "armor"}) {
		t.Fatal(p)
	}
	for i, d := range p.Defense {
		if d.Value != i+1 || d.Shielded != (i == 0) {
			t.Fatal(p.Defense)
		}
	}
	initial := json.RawMessage(Snapshot(f.s))
	first := ApplyWithEvents(f.s, f.gd, cardMarkerAction(f, 0))
	if !first.Accepted {
		t.Fatal(first)
	}
	gained := json.RawMessage(Snapshot(f.s))
	allocations := ControlMarkerAllocations(f.s)
	observer, err := PlayerView(f.s, f.gd, "p2")
	if err != nil {
		t.Fatal(err)
	}
	f.s.CurrentPlayer = 1
	f.s.RNG = domain.NewRNG(79)
	second := ApplyWithEvents(f.s, f.gd, cardMarkerAction(f, 1))
	if !second.Accepted {
		t.Fatal(second)
	}
	value := map[string]any{"attributes": map[string]any{"class": p.Class, "defense": p.Defense, "movement": p.Movement, "abilities": []domain.Ability{}, "iceFaces": p.IceFaces, "slots": p.Slots, "controlMarkerEffect": p.ControlMarkerEffect}, "initial": initial, "gained": gained, "allocations": allocations, "observer": observer, "transferred": json.RawMessage(Snapshot(f.s)), "events": [][]EngineEvent{first.Events, second.Events}}
	raw, _ := json.Marshal(value)
	var got, want any
	_ = json.Unmarshal(raw, &got)
	_ = json.Unmarshal([]byte(readGolden(t, "idoru-control-markers.json")), &want)
	if !reflect.DeepEqual(got, want) {
		t.Fatal("Idoru shared evidence mismatch", string(raw))
	}
}

func TestIdoruMarkerQueriesTransferAndIsolation(t *testing.T) {
	f := cardMarkerFixture(t)
	before := Snapshot(f.s)
	rng := *f.s.RNG
	found := false
	for _, o := range AvailableActions(f.s, f.gd) {
		if o.Action.TargetID == "idoru" {
			found = true
		}
	}
	if !found || len(ControlMarkerAllocations(f.s)) != 0 || Snapshot(f.s) != before {
		t.Fatal("query mutated or omitted target")
	}
	copyRNG := *f.s.RNG
	if copyRNG.Intn(10000) != rng.Intn(10000) {
		t.Fatal("query consumed RNG")
	}
	if r := ApplyWithEvents(f.s, f.gd, cardMarkerAction(f, 0)); !r.Accepted {
		t.Fatal(r)
	}
	if f.s.Players[0].ControlMarkersPlaced != 1 || len(f.s.ControlCardMarkers) != 1 {
		t.Fatal("missing physical allocation")
	}
	clone := CloneState(f.s)
	clone.ControlCardMarkers[0].PlayerID = "p2"
	view, err := PlayerView(f.s, f.gd, "")
	if err != nil {
		t.Fatal(err)
	}
	view.ControlCardMarkers[0].Amount = 10
	if f.s.ControlCardMarkers[0].PlayerID != "p1" || f.s.ControlCardMarkers[0].Amount != 1 {
		t.Fatal("projection alias")
	}
	if err := GainPawnControl(f.s, f.gd, "idoru", "p1"); err != nil {
		t.Fatal(err)
	}
	if f.s.Players[0].ControlMarkersPlaced != 1 {
		t.Fatal("repeat instruction")
	}
	f.s.CurrentPlayer = 1
	f.s.RNG = domain.NewRNG(79)
	if r := ApplyWithEvents(f.s, f.gd, cardMarkerAction(f, 1)); !r.Accepted {
		t.Fatal(r)
	}
	if f.s.Players[0].ControlMarkersPlaced != 0 || f.s.Players[1].ControlMarkersPlaced != 1 || f.s.ControlCardMarkers[0].PlayerID != "p2" {
		t.Fatal("marker transfer")
	}
}

func TestIdoruMarkerImmediateVictory(t *testing.T) {
	f := cardMarkerFixture(t)
	f.s.Players[0].ControlMarkersTotal = 1
	r := ApplyWithEvents(f.s, f.gd, cardMarkerAction(f, 0))
	if !r.Accepted || f.s.WinnerID != "p1" {
		t.Fatal(r)
	}
	types := []EventType{}
	for _, e := range r.Events {
		if e.Type == "control-marker-placed" || e.Type == EventWinnerDeclared {
			types = append(types, e.Type)
		}
	}
	if !reflect.DeepEqual(types, []EventType{"control-marker-placed", EventWinnerDeclared}) || len(AvailableActions(f.s, f.gd)) != 0 {
		t.Fatal(types)
	}
	cardMarkerReject(t, f, Action{Type: ActPass})
}

func TestIdoruMalformedAllocationsRejectAtomically(t *testing.T) {
	for _, kind := range []string{"missing-card", "exhausted", "duplicate", "amount", "handler"} {
		t.Run(kind, func(t *testing.T) {
			f := cardMarkerFixture(t)
			switch kind {
			case "missing-card":
				f.s.ControlCards = slices.DeleteFunc(f.s.ControlCards, func(c domain.ControlCardState) bool { return c.Subject.ID == "idoru" })
			case "exhausted":
				f.s.Players[0].ControlMarkersPlaced = f.s.Players[0].ControlMarkersTotal
			case "duplicate":
				f.s.ControlCardMarkers = []domain.ControlCardMarker{{PlayerID: "p2", CardID: "idoru-control", Amount: 1}, {PlayerID: "p2", CardID: "idoru-control", Amount: 1}}
			case "amount":
				f.s.ControlCardMarkers = []domain.ControlCardMarker{{PlayerID: "p2", CardID: "idoru-control", Amount: 2}}
			case "handler":
				p, _ := f.gd.PawnByID("idoru")
				p.ControlMarkerEffect.Kind = "unknown"
			}
			cardMarkerReject(t, f, cardMarkerAction(f, 0))
		})
	}
}

func TestIdoruCommonCardRetentionAndSameOwnerReacquisition(t *testing.T) {
	f := cardMarkerFixture(t)
	if r := ApplyWithEvents(f.s, f.gd, cardMarkerAction(f, 0)); !r.Accepted {
		t.Fatal(r)
	}
	if !eliminatePawn(f.s, "idoru", f.gd) {
		t.Fatal("elimination rejected")
	}
	if !slices.Contains(f.s.Reserve, "idoru") || len(f.s.ControlCardMarkers) != 1 || f.s.Players[0].ControlMarkersPlaced != 1 {
		t.Fatal("literal retention lost marker")
	}
	for _, c := range f.s.ControlCards {
		if c.Subject.ID == "idoru" && c.Zone != "common" {
			t.Fatal(c)
		}
	}
	// ADR-0037: regaining the card that still bears your marker keeps that marker and places no second one.
	events := []EngineEvent{}
	if err := GainPawnControl(f.s, f.gd, "idoru", "p1", &events); err != nil {
		t.Fatal(err)
	}
	if len(f.s.ControlCardMarkers) != 1 || f.s.ControlCardMarkers[0].PlayerID != "p1" || f.s.Players[0].ControlMarkersPlaced != 1 {
		t.Fatalf("marker %v placed %d", f.s.ControlCardMarkers, f.s.Players[0].ControlMarkersPlaced)
	}
	for _, c := range f.s.ControlCards {
		if c.Subject.ID == "idoru" && (c.Zone != "control" || c.OwnerID != "p1") {
			t.Fatal(c)
		}
	}
	for _, e := range events {
		if e.Type == "control-marker-returned" || e.Type == "control-marker-placed" {
			t.Fatalf("no marker moves: %v", events)
		}
	}
}

func cardMarkerReject(t *testing.T, f malwareFixture, a Action) {
	t.Helper()
	before := Snapshot(f.s)
	rng := *f.s.RNG
	r := ApplyWithEvents(f.s, f.gd, a)
	now := *f.s.RNG
	if r.Accepted || Snapshot(f.s) != before || now.Intn(10000) != rng.Intn(10000) {
		t.Fatal("rejection changed state/RNG", r)
	}
}

func TestIdoruFailedRollAndAttachmentRefunds(t *testing.T) {
	missed := cardMarkerFixture(t)
	missed.s.RNG = domain.NewRNG(1)
	r := ApplyWithEvents(missed.s, missed.gd, cardMarkerAction(missed, 0))
	if !r.Accepted || len(missed.s.ControlCardMarkers) != 0 || len(missed.s.Players[0].Hand) != 0 || !slices.Contains(missed.s.PlayedCards, "worm") || missed.s.Cybernet.PawnByID("idoru").OwnerID != "" {
		t.Fatal(r)
	}
	for _, e := range r.Events {
		if e.Type == EventRoll && !reflect.DeepEqual(e.Roll, []int{2}) {
			t.Fatal(e)
		}
	}
	f := cardMarkerFixture(t)
	if r := ApplyWithEvents(f.s, f.gd, cardMarkerAction(f, 0)); !r.Accepted {
		t.Fatal(r)
	}
	f.take(t, 0, "dummy")
	f.s.Players[0].BonusCounters = 1
	if r := ApplyWithEvents(f.s, f.gd, Action{Type: ActAttachPawn, CardID: "dummy", TargetID: "idoru"}); !r.Accepted || f.s.Players[0].BonusCounters != 0 {
		t.Fatal(r)
	}
	f.s.CurrentPlayer = 1
	f.s.RNG = domain.NewRNG(79)
	if r := ApplyWithEvents(f.s, f.gd, cardMarkerAction(f, 1)); !r.Accepted {
		t.Fatal(r)
	}
	if f.s.Players[0].BonusCounters != 1 || !slices.Contains(f.s.Discard, "dummy") || len(f.s.Cybernet.PawnByID("idoru").Attachments) != 0 || f.s.Players[0].ControlMarkersPlaced != 0 || f.s.Players[1].ControlMarkersPlaced != 1 {
		t.Fatal("attachment/marker cleanup")
	}
	v := cardMarkerFixture(t)
	if r := ApplyWithEvents(v.s, v.gd, cardMarkerAction(v, 0)); !r.Accepted {
		t.Fatal(r)
	}
	pIdoru, _ := v.gd.PawnByID("idoru")
	pIdoru.Class = []string{"cleaner"} // synthetic eligibility isolates the Virus/card-marker journal
	v.take(t, 1, "virus")
	v.s.CurrentPlayer = 1
	taken := ApplyWithEvents(v.s, v.gd, Action{Type: ActAttachEnemy, CardID: "virus", PawnID: v.s.Players[1].PawnID, TargetID: "idoru"})
	if !taken.Accepted {
		t.Fatal(taken)
	}
	order := []EventType{}
	for _, e := range taken.Events {
		if (e.Type == "control-marker-returned" || e.Type == EventControlChanged || e.Type == "control-marker-placed") && e.ElementID != "markers" {
			order = append(order, e.Type)
		}
	}
	if !reflect.DeepEqual(order, []EventType{"control-marker-returned", EventControlChanged, "control-marker-placed"}) || v.s.Players[0].ControlMarkersPlaced != 0 || v.s.Players[1].ControlMarkersPlaced != 1 {
		t.Fatal(order)
	}
	bad := cardMarkerFixture(t)
	p, _ := bad.gd.PawnByID("idoru")
	p.ControlMarkerEffect.Kind = "unknown"
	if _, err := NewGame(Config{Data: bad.gd, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42}); err == nil || !strings.Contains(err.Error(), "unsupported control-marker effect") {
		t.Fatal(err)
	}
}

// TestControlMarkerEffectDispatchesThroughPlaceOnControlCardOp pins the control-marker surface hook (T-DATA-022):
// construction and GainPawnControl accept a pawn's control-marker effect only when its kind has an op bound on
// control-marker (and its amount is 1 or 2), rejecting otherwise with the unchanged message and no state change; once
// control changes, the bound place-on-control-card op places the new controller's marker after the previous
// allocation's return, with or without an event sink; the op itself places the marker and checks victory; a pawn
// with no control-marker effect gains control without a marker. Mirrors "Idoru: the control-marker effect dispatches
// through the op registry" in impl/ts/test/control-markers.test.ts.
func TestControlMarkerEffectDispatchesThroughPlaceOnControlCardOp(t *testing.T) {
	op := boundOp(OpSurfaceControlMarker, "place-on-control-card")
	if op == nil || op.ID != "place-on-control-card" || op.Suspends != OpSuspendsNever || len(op.Choices) != 0 || op.Query != nil || !slices.Equal(op.Params, []string{"amount"}) {
		t.Fatalf("place-on-control-card is not the control-marker op: %+v", op)
	}
	for _, mutate := range []func(e *domain.ControlMarkerEffect){
		func(e *domain.ControlMarkerEffect) { e.Kind = "unbound" },
		func(e *domain.ControlMarkerEffect) { e.Amount = 3 },
	} {
		bad := cardMarkerFixture(t)
		p, _ := bad.gd.PawnByID("idoru")
		mutate(p.ControlMarkerEffect)
		if _, err := NewGame(Config{Data: bad.gd, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42}); err == nil || err.Error() != "unsupported control-marker effect" {
			t.Fatalf("construction accepted %+v: %v", *p.ControlMarkerEffect, err)
		}
		before := Snapshot(bad.s)
		if err := GainPawnControl(bad.s, bad.gd, "idoru", "p1", &[]EngineEvent{}); err == nil || err.Error() != "unsupported control-marker effect" || Snapshot(bad.s) != before {
			t.Fatalf("GainPawnControl accepted %+v: %v", *p.ControlMarkerEffect, err)
		}
	}

	f := cardMarkerFixture(t)
	events := []EngineEvent{}
	if err := GainPawnControl(f.s, f.gd, "idoru", "p1", &events); err != nil {
		t.Fatal(err)
	}
	placed := EngineEvent{Type: "control-marker-placed", PlayerID: "p1", CardID: "idoru-control", Element: "control-card", ElementID: "idoru-control"}
	if len(events) != 2 || events[0].Type != EventControlChanged || !reflect.DeepEqual(events[1], placed) {
		t.Fatalf("gain events %+v", events)
	}
	if !reflect.DeepEqual(f.s.ControlCardMarkers, []domain.ControlCardMarker{{PlayerID: "p1", CardID: "idoru-control", Amount: 1}}) || f.s.Players[0].ControlMarkersPlaced != 1 {
		t.Fatalf("marker %+v / %d", f.s.ControlCardMarkers, f.s.Players[0].ControlMarkersPlaced)
	}
	// Without a sink the op still places the transfer's new marker after the old one returns.
	if err := GainPawnControl(f.s, f.gd, "idoru", "p2"); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(f.s.ControlCardMarkers, []domain.ControlCardMarker{{PlayerID: "p2", CardID: "idoru-control", Amount: 1}}) || f.s.Players[0].ControlMarkersPlaced != 0 || f.s.Players[1].ControlMarkersPlaced != 1 {
		t.Fatalf("transfer %+v", f.s.ControlCardMarkers)
	}

	// The op alone places the marker and declares victory on the last one.
	direct := cardMarkerFixture(t)
	direct.s.Players[0].ControlMarkersTotal = 1
	effect, _ := direct.gd.PawnByID("idoru")
	sink := []EngineEvent{}
	ctx := &OpContext{State: direct.s, Data: direct.gd, Surface: OpSurfaceControlMarker, Trigger: "on-control", SourceID: "idoru", Actor: "p1", Events: &sink}
	if res, err := op.Resolve(ctx, OpEffect{ControlMarker: &OpControlMarker{Effect: effect.ControlMarkerEffect, CardID: "idoru-control"}}); res != nil || err != nil {
		t.Fatal(res, err)
	}
	if !reflect.DeepEqual(sink, []EngineEvent{placed}) || direct.s.WinnerID != "p1" || direct.s.Players[0].ControlMarkersPlaced != 1 || len(direct.s.ControlCardMarkers) != 1 {
		t.Fatalf("direct resolve %+v winner %q", sink, direct.s.WinnerID)
	}

	// A pawn with no control-marker effect never reaches the op.
	plain := cardMarkerFixture(t)
	if err := GainPawnControl(plain.s, plain.gd, plain.target, "p1", &[]EngineEvent{}); err != nil {
		t.Fatal(err)
	}
	if len(plain.s.ControlCardMarkers) != 0 || plain.s.Players[0].ControlMarkersPlaced != 0 || plain.s.Cybernet.PawnByID(plain.target).OwnerID != "p1" {
		t.Fatal("a pawn without a control-marker effect placed a marker")
	}
}
