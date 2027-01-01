package engine

import (
	"reflect"
	"slices"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// hacktivismFixture extends the Sprawl fixture: p1 holds Idoru's card marker and controls the Core; p2 controls the
// block at 0,1, with one additional marker when extra is set. Hacktivism is the next block drawn.
func hacktivismFixture(t *testing.T, extra bool) malwareFixture {
	t.Helper()
	f := sprawlFixture(t)
	f.s.BlockPile = slices.DeleteFunc(f.s.BlockPile, func(b string) bool { return b == "hacktivism" })
	f.s.BlockPile = append(f.s.BlockPile, "hacktivism")
	f.s.Cybernet.At(domain.Coord{}).OwnerID = "p1"
	f.s.Players[0].ControlMarkersPlaced++
	block := f.s.Cybernet.At(domain.Coord{R: 1})
	block.OwnerID = "p2"
	f.s.Players[1].ControlMarkersPlaced++
	if extra {
		block.ExtraMarkers = 1
		f.s.Players[1].ControlMarkersPlaced++
	}
	return f
}

func hacktivismPlace(t *testing.T, f malwareFixture) {
	t.Helper()
	if r := ApplyWithEvents(f.s, f.gd, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"}); !r.Accepted {
		t.Fatal(r)
	}
	if r := ApplyWithEvents(f.s, f.gd, Action{Type: ActResolveChoice, ChoiceID: f.s.PendingChoice.ID, OptionID: "place:0:0"}); !r.Accepted {
		t.Fatal(r)
	}
}

func hasEvent(events []EngineEvent, want EngineEvent) bool {
	return slices.ContainsFunc(events, func(e EngineEvent) bool {
		return e.Type == want.Type && e.PlayerID == want.PlayerID && e.Element == want.Element && e.ElementID == want.ElementID && e.FromOwnerID == want.FromOwnerID && e.ToOwnerID == want.ToOwnerID
	})
}

func TestHacktivismEveryPlayerSacrificesOnePlacedMarker(t *testing.T) {
	f := hacktivismFixture(t, true)
	if f.s.Players[0].ControlMarkersPlaced != 2 || f.s.Players[1].ControlMarkersPlaced != 2 {
		t.Fatal("fixture markers", f.s.Players[0].ControlMarkersPlaced, f.s.Players[1].ControlMarkersPlaced)
	}
	hacktivismPlace(t, f)
	batch := f.s.PendingBlockSacrifices
	if batch == nil || batch.Kind != MarkerSacrificeBatch || batch.BlockID != "hacktivism" || len(batch.Decisions) != 2 {
		t.Fatal("marker batch", batch)
	}
	if !reflect.DeepEqual(batch.Decisions[0].CandidateMarkerIDs, []string{"block:0,0", "control-card:idoru-control"}) || !reflect.DeepEqual(batch.Decisions[1].CandidateMarkerIDs, []string{"block:0,1"}) {
		t.Fatal("candidates", batch.Decisions)
	}
	p1, p2 := batch.Decisions[0].ID, batch.Decisions[1].ID
	options := AvailableActions(f.s, f.gd, "p2")
	if len(options) != 1 || len(options[0].Responses) != 1 || options[0].Responses[0].TargetID != "block:0,1" {
		t.Fatal("p2 options", options)
	}
	// Another player's marker, an unknown location and the wrong decision all reject without changing anything.
	cardMarkerReject(t, f, Action{Type: ActResolveChoice, PlayerID: "p2", ChoiceID: p2, OptionID: "sacrifice", TargetID: "block:0,0"})
	cardMarkerReject(t, f, Action{Type: ActResolveChoice, PlayerID: "p2", ChoiceID: p2, OptionID: "sacrifice", TargetID: "control-card:missing"})
	cardMarkerReject(t, f, Action{Type: ActResolveChoice, PlayerID: "p2", ChoiceID: p1, OptionID: "sacrifice", TargetID: "block:0,1"})
	first := ApplyWithEvents(f.s, f.gd, Action{Type: ActResolveChoice, PlayerID: "p2", ChoiceID: p2, OptionID: "sacrifice", TargetID: "block:0,1"})
	if !first.Accepted || f.s.PendingBlockSacrifices == nil || f.s.Cybernet.At(domain.Coord{R: 1}).ExtraMarkers != 1 {
		t.Fatal("a selection applies only once the batch is complete", first)
	}
	if !hasEvent(first.Events, EngineEvent{Type: EventMarkerSacrificeSelected, PlayerID: "p2", ElementID: "block:0,1"}) {
		t.Fatal(first.Events)
	}
	last := ApplyWithEvents(f.s, f.gd, Action{Type: ActResolveChoice, PlayerID: "p1", ChoiceID: p1, OptionID: "sacrifice", TargetID: "control-card:idoru-control"})
	if !last.Accepted || f.s.PendingBlockSacrifices != nil || f.s.PendingChoice != nil {
		t.Fatal(last)
	}
	// Freeside-style extra marker goes first; the block stays p2's. Idoru's card marker returns, but p1 keeps Idoru.
	if b := f.s.Cybernet.At(domain.Coord{R: 1}); b.OwnerID != "p2" || b.ExtraMarkers != 0 || f.s.Players[1].ControlMarkersPlaced != 1 {
		t.Fatal("extra marker", b, f.s.Players[1].ControlMarkersPlaced)
	}
	if len(f.s.ControlCardMarkers) != 0 || f.s.Players[0].ControlMarkersPlaced != 1 || f.s.Cybernet.PawnByID("idoru").OwnerID != "p1" || f.s.Cybernet.At(domain.Coord{}).OwnerID != "p1" {
		t.Fatal("card marker", f.s.ControlCardMarkers, f.s.Players[0].ControlMarkersPlaced)
	}
	if !hasEvent(last.Events, EngineEvent{Type: "control-marker-returned", PlayerID: "p2", Element: "block", ElementID: "0,1"}) || !hasEvent(last.Events, EngineEvent{Type: "control-marker-returned", PlayerID: "p1", Element: "control-card", ElementID: "idoru-control"}) {
		t.Fatal(last.Events)
	}
}

func TestHacktivismLastBlockMarkerLeavesItUncontrolledAndSkipsPlayersWithoutMarkers(t *testing.T) {
	f := hacktivismFixture(t, false)
	// p1 holds no markers at all, so only p2 decides.
	f.s.Cybernet.At(domain.Coord{}).OwnerID = ""
	f.s.ControlCardMarkers = nil
	f.s.Players[0].ControlMarkersPlaced = 0
	hacktivismPlace(t, f)
	batch := f.s.PendingBlockSacrifices
	if batch == nil || len(batch.Decisions) != 1 || batch.Decisions[0].PlayerID != "p2" || f.s.PendingChoice.PlayerID != "p2" {
		t.Fatal("only players with markers decide", batch)
	}
	r := ApplyWithEvents(f.s, f.gd, Action{Type: ActResolveChoice, PlayerID: "p2", ChoiceID: batch.Decisions[0].ID, OptionID: "sacrifice", TargetID: "block:0,1"})
	if !r.Accepted || f.s.Cybernet.At(domain.Coord{R: 1}).OwnerID != "" || f.s.Players[1].ControlMarkersPlaced != 0 {
		t.Fatal(r)
	}
	if !hasEvent(r.Events, EngineEvent{Type: EventControlChanged, Element: "block", ElementID: "0,1", FromOwnerID: "p2"}) {
		t.Fatal(r.Events)
	}
}

func TestHacktivismWithNoPlacedMarkersOpensNoBatch(t *testing.T) {
	f := hacktivismFixture(t, false)
	f.s.Cybernet.At(domain.Coord{}).OwnerID = ""
	f.s.Cybernet.At(domain.Coord{R: 1}).OwnerID = ""
	f.s.ControlCardMarkers = nil
	f.s.Players[0].ControlMarkersPlaced = 0
	f.s.Players[1].ControlMarkersPlaced = 0
	hacktivismPlace(t, f)
	if f.s.PendingBlockSacrifices != nil || f.s.PendingChoice != nil {
		t.Fatal("no marker, no decision", f.s.PendingBlockSacrifices)
	}
}

func TestHacktivismLeavesCompletedMissions(t *testing.T) {
	f := hacktivismFixture(t, false)
	f.s.CompletedMissions = []domain.CompletedMission{{CardID: "wetwork", OwnerID: "p1", Markers: 2}, {CardID: "fragged", OwnerID: "p2", Markers: 1}}
	f.s.Players[0].ControlMarkersPlaced += 2
	f.s.Players[1].ControlMarkersPlaced++
	hacktivismPlace(t, f)
	batch := f.s.PendingBlockSacrifices
	if !reflect.DeepEqual(batch.Decisions[0].CandidateMarkerIDs, []string{"block:0,0", "control-card:idoru-control"}) || !reflect.DeepEqual(batch.Decisions[1].CandidateMarkerIDs, []string{"block:0,1"}) {
		t.Fatal("candidates", batch.Decisions)
	}
}
