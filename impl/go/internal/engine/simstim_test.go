package engine

import (
	"strings"
	"testing"
)

// SR-CARD-006 / ADR-0036. Mirrors impl/ts/test/simstim.test.ts.

func countEvents(events []EngineEvent, kind EventType, playerID string) int {
	n := 0
	for _, e := range events {
		if e.Type == kind && e.PlayerID == playerID && e.CardID == "simstim-record" {
			n++
		}
	}
	return n
}

func TestSimstimHoldsOneCounterWhileControlled(t *testing.T) {
	gd, s := sourceGame(t)
	s.Players[0].Hand = []string{"simstim-record"}
	result := ApplyWithEvents(s, gd, Action{Type: ActAttachPawn, CardID: "simstim-record", TargetID: "speedrunner-blue"})
	if !result.Accepted || s.Players[0].BonusCounters != 1 || countEvents(result.Events, EventBonusAwarded, "p1") != 1 {
		t.Fatalf("attach grants one counter: %+v bonus %d", result, s.Players[0].BonusCounters)
	}
	if !strings.Contains(Snapshot(s), `"controlledBonusGrants":[{"instanceId":"attachment-1","cardId":"simstim-record","playerId":"p1"}]`) {
		t.Fatalf("snapshot lacks the grant: %s", Snapshot(s))
	}
	// A later transition with the same controller grants nothing more.
	if events := []EngineEvent{}; func() bool { ReconcileControlledBonus(s, gd, &events); return len(events) != 0 }() || s.Players[0].BonusCounters != 1 {
		t.Fatal("a held grant is not repeated")
	}
	// Control of the pawn, and with it the card, passes to p2: p1 returns the counter and p2 takes one.
	SetPawnControl(s, "speedrunner-blue", "p2")
	events := []EngineEvent{}
	ReconcileControlledBonus(s, gd, &events)
	if s.Players[0].BonusCounters != 0 || s.Players[1].BonusCounters != 1 || countEvents(events, EventBonusWithdrawn, "p1") != 1 || countEvents(events, EventBonusAwarded, "p2") != 1 {
		t.Fatalf("control change: %v / %d %d", events, s.Players[0].BonusCounters, s.Players[1].BonusCounters)
	}
	// p2 spends the counter; losing the card then returns nothing and undoes no paid cost.
	s.Players[1].BonusCounters = 0
	DiscardPawnAttachment(s, gd, s.Cybernet.PawnByID("speedrunner-blue"), 0, nil)
	events = []EngineEvent{}
	ReconcileControlledBonus(s, gd, &events)
	if len(events) != 0 || s.Players[1].BonusCounters != 0 || s.ControlledBonusGrants != nil || strings.Contains(Snapshot(s), "controlledBonusGrants") {
		t.Fatalf("a spent counter is not recovered: %v", events)
	}
	if _, err := BonusCounterPool(s); err != nil {
		t.Fatal(err)
	}
}

func TestSimstimWaitsForAnEmptyReserve(t *testing.T) {
	gd, s := sourceGame(t)
	s.Players[0].Hand = []string{"simstim-record"}
	pool, _ := BonusCounterPool(s)
	s.Players[1].BonusCounters += pool.Reserve // the reserve is empty
	if !ApplyWithEvents(s, gd, Action{Type: ActAttachPawn, CardID: "simstim-record", TargetID: "speedrunner-blue"}).Accepted || s.Players[0].BonusCounters != 0 || s.ControlledBonusGrants != nil {
		t.Fatal("an empty reserve grants nothing yet")
	}
	s.Players[1].BonusCounters-- // one counter returns to the reserve
	events := []EngineEvent{}
	ReconcileControlledBonus(s, gd, &events)
	if s.Players[0].BonusCounters != 1 || countEvents(events, EventBonusAwarded, "p1") != 1 {
		t.Fatal("the waiting grant is taken once the reserve has a counter")
	}
}

func TestSimstimIsPrintedAndSourceBacked(t *testing.T) {
	gd, _ := sourceGame(t)
	card := cardByID(gd, "simstim-record")
	if card.Provisional || card.Attach.ControlledBonus != 1 || card.Attach.Slot != "add-on" || len(card.Attach.Removes) != 1 || card.Attach.Removes[0] != "move" {
		t.Fatalf("record %+v", card.Attach)
	}
}
