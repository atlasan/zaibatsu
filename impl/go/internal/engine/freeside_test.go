package engine

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Freeside (SR-BOARD-027). Mirror: impl/ts/test/freeside.test.ts.
func freesideFixture(t *testing.T) malwareFixture {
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
	for i := range s.Players {
		s.Deck = append(s.Deck, s.Players[i].Hand...)
		s.Players[i].Hand = nil
	}
	f := malwareFixture{gd: gd, s: s, actor: s.Players[0].PawnID, target: s.Players[1].PawnID}
	for _, id := range []string{"dj", "move-1", "move-2", "worm"} {
		f.take(t, 0, id)
	}
	for _, id := range []string{"move-1", "move-2"} {
		f.take(t, 1, id)
	}
	s.BlockPile = slices.DeleteFunc(s.BlockPile, func(id string) bool { return id == "freeside" })
	s.BlockPile = append(s.BlockPile, "freeside")
	return f
}

var freesideCoord = domain.Coord{Q: 1, R: 0}

// freesideOpen reveals Freeside and places it with the moon (E4) facing the Core, then walks the actor onto the moon.
func freesideOpen(t *testing.T, f malwareFixture) [][]EngineEvent {
	t.Helper()
	reveal := antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	placed := antroAccept(t, f, Action{Type: ActResolveChoice, ChoiceID: f.s.PendingChoice.ID, OptionID: "place:0:0"})
	moved := antroAccept(t, f, Action{Type: ActPlayMove, PawnID: f.actor, CardID: "move-1", Path: []SpaceRef{{Coord: freesideCoord, SpaceID: "moon"}}})
	return [][]EngineEvent{reveal.Events, placed.Events, moved.Events}
}
func freesideCapture(t *testing.T, f malwareFixture, pawn, card string) TransitionResult {
	t.Helper()
	f.s.RNG = domain.NewRNG(5)
	return antroAccept(t, f, Action{Type: ActPlayIcebreakBlk, PawnID: pawn, CardID: card, Coord: &freesideCoord})
}

func TestFreesideBilingualRecordAndExtraMarkerCapture(t *testing.T) {
	f := freesideFixture(t)
	b, ok := f.gd.BlockByID("freeside")
	if !ok || b.IceValue != domain.IceBlack || !b.BlackIce || !slices.Equal(b.IceFaces, []int{6}) || b.BonusFragments != 2 || !reflect.DeepEqual(b.BonusCorners, []bool{false, false, true, false, false, true}) || !reflect.DeepEqual(b.Edges, []bool{true, true, false, true, false, true}) || !slices.Equal(b.NonPlayableZoneIDs, []string{"h5", "h7"}) || len(b.SpaceArrows) != 0 || b.Effects.InCybernet != nil || b.Effects.UnderControl == nil || b.Effects.UnderControl.Kind != "place-additional-control-marker" || b.Effects.UnderControl.Amount != 1 || b.Provisional {
		t.Fatal("printed Freeside record", b)
	}
	if !reflect.DeepEqual(b.BoundarySpaces, [][]string{{"tower"}, {"hand"}, {}, {"moon"}, {}, {"tower"}}) || len(b.Spaces) != 3 {
		t.Fatal("entrances", b.BoundarySpaces)
	}
	tower, hand, moon := b.Spaces[0], b.Spaces[1], b.Spaces[2]
	if tower.ID != "tower" || tower.Capacity != 2 || !slices.Equal(tower.ZoneIDs, []string{"h2", "h3"}) || hand.ID != "hand" || hand.Capacity != 1 || hand.Modifier == nil || hand.Modifier.Kind != "hand-size" || hand.Modifier.Amount != -1 || moon.ID != "moon" || moon.Type != "special" || moon.Capacity != domain.UnlimitedCapacity || !slices.Equal(moon.ZoneIDs, []string{"h1", "h6"}) {
		t.Fatal("printed spaces", b.Spaces)
	}
	initial := Snapshot(freesideFixture(t).s)
	opened := freesideOpen(t, f)
	captured := freesideCapture(t, f, f.actor, "worm")
	p1 := f.s.PlayerByID("p1")
	pb := f.s.Cybernet.At(freesideCoord)
	if pb.OwnerID != "p1" || pb.ExtraMarkers != 1 || p1.ControlMarkersPlaced != 2 || f.s.WinnerID != "" {
		t.Fatal("capture places the ordinary and the additional marker", pb, p1.ControlMarkersPlaced)
	}
	if got := ControlMarkerAllocations(f.s); len(got) != 1 || got[0] != (ControlMarkerAllocation{"p1", "block", "1,0", 2}) || CybernetControlMarkerCount(f.s, "p1") != 2 {
		t.Fatal("public allocation counts both markers", got)
	}
	placedAt := slices.IndexFunc(captured.Events, func(e EngineEvent) bool {
		return e.Type == "control-marker-placed" && e.Element == "block" && e.ElementID == "1,0" && e.PlayerID == "p1" && e.Amount == 1
	})
	changedAt := slices.IndexFunc(captured.Events, func(e EngineEvent) bool { return e.Type == EventControlChanged && e.ElementID == "1,0" })
	if placedAt < 0 || changedAt < 0 || placedAt < changedAt {
		t.Fatal("the additional marker follows the control change", captured.Events)
	}
	view, err := PlayerView(f.s, f.gd, "p2")
	if err != nil {
		t.Fatal(err)
	}
	value := map[string]any{"initial": initial, "controlled": Snapshot(f.s), "options": AvailableActions(f.s, f.gd), "view": view, "events": append(opened, captured.Events)}
	raw, _ := json.Marshal(value)
	var got, want any
	_ = json.Unmarshal(raw, &got)
	_ = json.Unmarshal([]byte(readGolden(t, "freeside.json")), &want)
	if !reflect.DeepEqual(got, want) {
		t.Fatal("Freeside shared evidence mismatch")
	}
	clone := CloneState(f.s)
	if clone.Cybernet.At(freesideCoord).ExtraMarkers != 1 || Snapshot(clone) != Snapshot(f.s) {
		t.Fatal("clone keeps the additional marker")
	}
}

func TestFreesideEntrancesFaceCore(t *testing.T) {
	f := freesideFixture(t)
	antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	ids := []string{}
	for _, a := range AvailableActions(f.s, f.gd)[0].Responses {
		if strings.HasPrefix(a.OptionID, "place:0:") {
			ids = append(ids, a.OptionID)
		}
	}
	// Rotation r turns local edge e toward direction (e+r) mod 6; the Core lies in direction 3 from (1,0).
	// Entrances E1, E2, E4 and E6 (indices 0, 1, 3, 5) face it at rotations 3, 2, 0 and 4.
	if !slices.Equal(ids, []string{"place:0:0", "place:0:2", "place:0:3", "place:0:4"}) {
		t.Fatal("four entrances", ids)
	}
}

func TestFreesideTakeoverReturnsBothMarkers(t *testing.T) {
	f := freesideFixture(t)
	freesideOpen(t, f)
	freesideCapture(t, f, f.actor, "worm")
	f.s.CurrentPlayer = 1
	antroAccept(t, f, Action{Type: ActPlayMove, PawnID: f.target, CardID: "move-1", Path: []SpaceRef{{Coord: freesideCoord, SpaceID: "moon"}}})
	r := freesideCapture(t, f, f.target, "move-2")
	pb := f.s.Cybernet.At(freesideCoord)
	if pb.OwnerID != "p2" || pb.ExtraMarkers != 1 || f.s.PlayerByID("p1").ControlMarkersPlaced != 0 || f.s.PlayerByID("p2").ControlMarkersPlaced != 2 {
		t.Fatal("takeover returns both markers and the new controller places two", pb, f.s.PlayerByID("p1").ControlMarkersPlaced, f.s.PlayerByID("p2").ControlMarkersPlaced)
	}
	if !slices.ContainsFunc(r.Events, func(e EngineEvent) bool { return e.Type == "control-marker-placed" && e.PlayerID == "p2" }) {
		t.Fatal("the instruction resolves again for the new controller", r.Events)
	}
}

func TestFreesideVictoryTiming(t *testing.T) {
	extra := freesideFixture(t)
	extra.s.PlayerByID("p1").ControlMarkersTotal = 2
	freesideOpen(t, extra)
	freesideCapture(t, extra, extra.actor, "worm")
	if extra.s.WinnerID != "p1" || extra.s.Cybernet.At(freesideCoord).ExtraMarkers != 1 {
		t.Fatal("the additional marker can be the winning marker")
	}
	last := freesideFixture(t)
	last.s.PlayerByID("p1").ControlMarkersTotal = 1
	freesideOpen(t, last)
	freesideCapture(t, last, last.actor, "worm")
	if last.s.WinnerID != "p1" || last.s.Cybernet.At(freesideCoord).ExtraMarkers != 0 || last.s.PlayerByID("p1").ControlMarkersPlaced != 1 {
		t.Fatal("victory on the ordinary marker stops before the instruction")
	}
}

func TestFreesideValidatorAcceptsOnlyThePrintedInstruction(t *testing.T) {
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	block, _ := gd.BlockByID("freeside")
	if err := ValidateExtraControlMarker(block); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []domain.BlockEffect{{Kind: "place-additional-control-marker", Amount: 2}, {Kind: "place-additional-control-marker", Amount: 1, Target: "tower"}, {Kind: "place-additional-control-marker"}} {
		copy := *block
		e := bad
		copy.Effects = domain.BlockEffects{UnderControl: &e}
		if err := ValidateExtraControlMarker(&copy); err == nil || !strings.Contains(err.Error(), "amount 1") {
			t.Fatal("accepted", bad, err)
		}
	}
	copy := *block
	copy.Effects = domain.BlockEffects{InCybernet: &domain.BlockEffect{Kind: "place-additional-control-marker", Amount: 1}}
	if err := ValidateExtraControlMarker(&copy); err == nil {
		t.Fatal("placement timing accepted")
	}
}
