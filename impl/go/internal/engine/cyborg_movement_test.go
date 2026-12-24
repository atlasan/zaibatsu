package engine

import (
	"fmt"
	"reflect"
	"slices"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Bionic Implant and Cyber Brain rolled movement (SR-CARD-020). Mirror: impl/ts/test/cyborg-movement.test.ts.
type printedCyborg struct {
	id, name, kind   string
	cell, cost, dice int
}

var printedCyborgs = []printedCyborg{
	{"bionic-implant", "Bionic Implant", "d6", 5, 2, 1},
	{"cyber-brain", "Cyber Brain", "2d6", 6, 3, 2},
}

// cyborgEquipped places and enters Freeside, then attaches the add-on to the acting pawn.
func cyborgEquipped(t *testing.T, cardID string) malwareFixture {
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
	for _, id := range []string{"dj", "move-1", cardID} {
		f.take(t, 0, id)
	}
	s.BlockPile = slices.DeleteFunc(s.BlockPile, func(id string) bool { return id == "freeside" })
	s.BlockPile = append(s.BlockPile, "freeside")
	s.Players[0].BonusCounters = 3
	antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	antroAccept(t, f, Action{Type: ActResolveChoice, ChoiceID: s.PendingChoice.ID, OptionID: "place:0:0"})
	antroAccept(t, f, Action{Type: ActPlayMove, PawnID: f.actor, CardID: "move-1", Path: []SpaceRef{{Coord: gadgetAt, SpaceID: "moon"}}})
	antroAccept(t, f, Action{Type: ActAttachPawn, CardID: cardID, TargetID: f.actor})
	return f
}

func TestCyborgAddOnsBilingualRecordsAndGrantedRolledMovement(t *testing.T) {
	for _, c := range printedCyborgs {
		f := cyborgEquipped(t, c.id)
		card := cardByID(f.gd, c.id)
		attach := domain.Attach{As: "pawn", Slot: "add-on", Cost: c.cost, GrantsMovement: []domain.MovementGrant{{Type: c.kind}}, AbilityUses: []domain.AbilityUse{{Ability: "move", Activation: "once-per-turn"}}}
		want := domain.ActionCard{ID: c.id, Name: c.name, Type: "add-on", Class: []string{"cyborg"}, Copies: 1, Movement: 3, Activates: []string{"delete"}, Attach: &attach, AssetRefs: []string{fmt.Sprintf("sp-en-action-cards-p05-c0%d", c.cell)}, Summary: card.Summary}
		if !reflect.DeepEqual(*card, want) {
			t.Fatalf("%s record = %+v, want %+v", c.id, *card, want)
		}
		if got := f.s.Players[0].BonusCounters; got != 3-c.cost {
			t.Fatalf("%s bonus counters = %d", c.id, got)
		}
		pawn, _ := f.gd.PawnByID(f.actor)
		options := EffectiveMovementOptions(f.gd, pawn, f.s.Cybernet.PawnByID(f.actor).Attachments)
		if len(options) != 2 || options[1].Movement.Type != c.kind || options[1].Movement.Activation != "once-per-turn" {
			t.Fatalf("%s options = %+v", c.id, options)
		}
	}
}

func TestCyborgAddOnsOncePerTurnRollWithoutCard(t *testing.T) {
	for _, c := range printedCyborgs {
		f := cyborgEquipped(t, c.id)
		hand := slices.Clone(f.s.Players[0].Hand)
		rng := *f.s.RNG
		expected, sum := make([]int, c.dice), 0
		for i := range expected {
			expected[i] = rng.Intn(6) + 1
			sum += expected[i]
		}
		antroAccept(t, f, Action{Type: ActRollMovement, PawnID: f.actor, MovementIndex: 1})
		m := f.s.PendingChoice.Movement
		if !reflect.DeepEqual(m.Roll, expected) || m.Budget != sum || !reflect.DeepEqual(f.s.Players[0].Hand, hand) {
			t.Fatalf("%s movement = %+v, want roll %v; hand %v", c.id, m, expected, f.s.Players[0].Hand)
		}
		antroAccept(t, f, Action{Type: ActResolveChoice, ChoiceID: f.s.PendingChoice.ID, OptionID: "move", Path: []SpaceRef{}})
		before := Snapshot(f.s)
		if again := ApplyWithEvents(f.s, f.gd, Action{Type: ActRollMovement, PawnID: f.actor, MovementIndex: 1}); again.Accepted || Snapshot(f.s) != before {
			t.Fatalf("%s second roll accepted=%v", c.id, again.Accepted)
		}
	}
}
