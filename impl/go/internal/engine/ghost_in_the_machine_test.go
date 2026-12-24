package engine

import (
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Ghost in the Machine free Icebreaker and Module slot (SR-CARD-027). Mirror: impl/ts/test/ghost-in-the-machine.test.ts.

// ghostEquipped: player 1's starter enters Freeside (re-authored as plain high ICE 6) and attaches Ghost in the
// Machine, keeping Eriela, an Icebreaker card, in hand.
func ghostEquipped(t *testing.T) malwareFixture {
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
	for _, id := range []string{"dj", "move-1", "ghost-in-the-machine", "eriela"} {
		f.take(t, 0, id)
	}
	s.BlockPile = slices.DeleteFunc(s.BlockPile, func(id string) bool { return id == "freeside" })
	s.BlockPile = append(s.BlockPile, "freeside")
	s.Players[0].BonusCounters = 3
	antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	antroAccept(t, f, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: "place:0:0"})
	antroAccept(t, f, Action{Type: ActPlayMove, PawnID: f.actor, CardID: "move-1", Path: []SpaceRef{{Coord: gadgetAt, SpaceID: "moon"}}})
	antroAccept(t, f, Action{Type: ActAttachPawn, CardID: "ghost-in-the-machine", TargetID: f.actor})
	block, _ := gd.BlockByID("freeside")
	block.IceValue, block.BlackIce, block.IceFaces = domain.IceHigh, false, []int{6}
	pawn, _ := gd.PawnByID(f.actor)
	pawn.IcebreakerModifier = nil
	return f
}

func ghostIcebreaks(f malwareFixture, s *domain.GameState) []string {
	out := []string{}
	for _, o := range AvailableActions(s, f.gd) {
		if strings.Contains(string(o.Action.Type), "icebreak") {
			out = append(out, string(o.Action.Type)+":"+o.Action.CardID)
		}
	}
	return out
}

func TestGhostInTheMachineRecordClassSlotAndDefense(t *testing.T) {
	f := ghostEquipped(t)
	card := cardByID(f.gd, "ghost-in-the-machine")
	row := make([]domain.DefenseDie, 6)
	for i := range row {
		row[i] = domain.DefenseDie{Value: i + 1, Shielded: i < 3}
	}
	attach := domain.Attach{As: "pawn", Slot: "armor", Cost: 3, GrantsSlot: []string{"module"}, AbilityUses: []domain.AbilityUse{{Ability: "icebreaker", Activation: "once-per-turn"}}, DefenseOverride: row}
	want := domain.ActionCard{ID: "ghost-in-the-machine", Name: "Ghost in the Machine", Type: "armor", Class: []string{"drone"}, Copies: 1, Movement: 3, Activates: []string{"reboot"}, Attach: &attach, AssetRefs: []string{"sp-en-action-cards-p06-c05"}, Summary: card.Summary}
	if !reflect.DeepEqual(*card, want) {
		t.Fatalf("record = %+v", *card)
	}
	pob := f.s.Cybernet.PawnByID(f.actor)
	if !slices.Contains(EffectivePawnClasses(f.gd, pob), "drone") {
		t.Fatalf("classes = %v", EffectivePawnClasses(f.gd, pob))
	}
	if got := EffectiveDefenseDice(f.gd, pob); !reflect.DeepEqual(got, row) {
		t.Fatalf("defense = %+v", got)
	}
	f.take(t, 0, "servocanon")
	f.s.Players[0].BonusCounters = 1
	antroAccept(t, f, Action{Type: ActAttachPawn, CardID: "servocanon", TargetID: f.actor})
	ids := []string{}
	for _, a := range f.s.Cybernet.PawnByID(f.actor).Attachments {
		ids = append(ids, a.CardID)
	}
	if !reflect.DeepEqual(ids, []string{"ghost-in-the-machine", "servocanon"}) {
		t.Fatalf("attachments = %v", ids)
	}
}

func TestGhostInTheMachineFreeIcebreakerBesideCardPlay(t *testing.T) {
	f := ghostEquipped(t)
	if got := ghostIcebreaks(f, f.s); !reflect.DeepEqual(got, []string{"play-icebreak-block:eriela", "icebreak-block:"}) {
		t.Fatalf("options = %v", got)
	}
	at := gadgetAt
	var s *domain.GameState
	for seed := uint64(1); ; seed++ {
		s = CloneState(f.s)
		s.RNG = domain.NewRNG(seed)
		if r := ApplyWithEvents(s, f.gd, Action{Type: ActIcebreakBlk, PawnID: f.actor, Coord: &at}); !r.Accepted {
			t.Fatal(r.Error)
		}
		if s.Cybernet.At(at).OwnerID != "p1" {
			break
		}
	}
	if !reflect.DeepEqual(s.Players[0].Hand, []string{"eriela"}) || !reflect.DeepEqual(s.Cybernet.PawnByID(f.actor).Attachments[0].UseMarkers, []domain.UseMarker{{Ability: "icebreaker", Uses: 1}}) {
		t.Fatalf("hand %v markers %+v", s.Players[0].Hand, s.Cybernet.PawnByID(f.actor).Attachments[0].UseMarkers)
	}
	if got := ghostIcebreaks(f, s); !reflect.DeepEqual(got, []string{"play-icebreak-block:eriela"}) {
		t.Fatalf("options after the free use = %v", got)
	}
	if r := ApplyWithEvents(s, f.gd, Action{Type: ActIcebreakBlk, PawnID: f.actor, Coord: &at}); r.Accepted || !strings.Contains(r.Error, "once-per-turn Icebreaker") {
		t.Fatalf("second free Icebreaker = %+v", r)
	}
}
