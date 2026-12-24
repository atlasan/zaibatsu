package engine

import (
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Navi Icebreaks adjacent blocks (SR-CARD-029). Mirror: impl/ts/test/navi.test.ts.

// naviEquipped: player 1 places Freeside (re-authored as plain high ICE 6) beside the Central Core, stays on the
// Core and attaches Navi, keeping Eriela, an Icebreaker card, in hand.
func naviEquipped(t *testing.T) malwareFixture {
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
	for _, id := range []string{"dj", "navi", "eriela"} {
		f.take(t, 0, id)
	}
	s.BlockPile = slices.DeleteFunc(s.BlockPile, func(id string) bool { return id == "freeside" })
	s.BlockPile = append(s.BlockPile, "freeside")
	s.Players[0].BonusCounters = 2
	antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	antroAccept(t, f, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: "place:0:0"})
	antroAccept(t, f, Action{Type: ActAttachPawn, CardID: "navi", TargetID: f.actor})
	block, _ := gd.BlockByID("freeside")
	block.IceValue, block.BlackIce, block.IceFaces = domain.IceHigh, false, []int{6}
	pawn, _ := gd.PawnByID(f.actor)
	pawn.IcebreakerModifier = nil
	return f
}

func TestNaviBilingualRecord(t *testing.T) {
	f := naviEquipped(t)
	card := cardByID(f.gd, "navi")
	attach := domain.Attach{As: "pawn", Slot: "gadget", Cost: 2, HandModifier: -2, IcebreakerModifier: &domain.IcebreakerModifier{RollDice: 1}, IcebreakAdjacent: true}
	want := domain.ActionCard{ID: "navi", Name: "Navi", Type: "gadget", Class: []string{"cyberdeck"}, Copies: 1, Movement: 2, Activates: []string{"icebreaker"}, Attach: &attach, AssetRefs: []string{"sp-en-action-cards-p04-c04"}, Summary: card.Summary}
	if !reflect.DeepEqual(*card, want) {
		t.Fatalf("record = %+v", *card)
	}
	if f.s.Cybernet.At(gadgetAt).BlockID != "freeside" || f.s.Cybernet.PawnByID(f.actor).Coord != (domain.Coord{}) {
		t.Fatal("fixture layout changed")
	}
}

func TestNaviIcebreakerReachesAnAdjacentBlock(t *testing.T) {
	f := naviEquipped(t)
	at := gadgetAt
	got := []Action{}
	for _, o := range AvailableActions(f.s, f.gd) {
		if strings.Contains(string(o.Action.Type), "icebreak") {
			got = append(got, o.Action)
		}
	}
	if !reflect.DeepEqual(got, []Action{{Type: ActPlayIcebreakBlk, PawnID: f.actor, CardID: "eriela", Coord: &at}}) {
		t.Fatalf("options = %+v", got)
	}
	var s *domain.GameState
	var events []EngineEvent
	for seed := uint64(1); ; seed++ {
		s = CloneState(f.s)
		s.RNG = domain.NewRNG(seed)
		r := ApplyWithEvents(s, f.gd, Action{Type: ActPlayIcebreakBlk, PawnID: f.actor, CardID: "eriela", Coord: &at})
		if !r.Accepted {
			t.Fatal(r.Error)
		}
		events = r.Events
		if s.Cybernet.At(at).OwnerID == "p1" {
			break
		}
	}
	changed := []string{}
	for _, e := range events {
		if e.Type == EventControlChanged && e.Element == "block" {
			changed = append(changed, e.ElementID)
		}
	}
	if !slices.Contains(changed, "1,0") || slices.Contains(s.Players[0].Hand, "eriela") {
		t.Fatalf("control %v hand %v", changed, s.Players[0].Hand)
	}
	far := domain.Coord{Q: 2, R: 0}
	if r := ApplyWithEvents(CloneState(f.s), f.gd, Action{Type: ActPlayIcebreakBlk, PawnID: f.actor, CardID: "eriela", Coord: &far}); r.Accepted || !strings.Contains(r.Error, "is not on the target block") {
		t.Fatalf("far = %+v", r)
	}
	bare := CloneState(f.s)
	bare.Cybernet.PawnByID(f.actor).Attachments = nil
	if r := ApplyWithEvents(bare, f.gd, Action{Type: ActPlayIcebreakBlk, PawnID: f.actor, CardID: "eriela", Coord: &at}); r.Accepted || !strings.Contains(r.Error, "is not on the target block") {
		t.Fatalf("without Navi = %+v", r)
	}
}
