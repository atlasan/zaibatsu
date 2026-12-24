package engine

import (
	"fmt"
	"reflect"
	"slices"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Bot and Cyberdeck Icebreaker gadgets (SR-CARD-019). Mirror: impl/ts/test/icebreaker-gadgets.test.ts.
var gadgetAt = domain.Coord{Q: 1, R: 0}

type printedGadget struct {
	id, name, class string
	cell, cost      int
	mod             domain.IcebreakerModifier
}

var printedGadgets = []printedGadget{
	{"eriela", "Eriela", "bot", 2, 0, domain.IcebreakerModifier{Faces: []int{5}}},
	{"durendin", "Durendin", "bot", 3, 0, domain.IcebreakerModifier{Faces: []int{2}}},
	{"gaspar", "Gaspar", "bot", 5, 0, domain.IcebreakerModifier{Faces: []int{4}}},
	{"ad-zarat", "Ad-Zarat", "bot", 6, 0, domain.IcebreakerModifier{Faces: []int{3}}},
	{"cyberspace-vii", "Cyberspace-VII", "cyberdeck", 7, 3, domain.IcebreakerModifier{RollDice: 2, Black: true}},
	{"hyperdeck-6", "Hyperdeck-6", "cyberdeck", 8, 2, domain.IcebreakerModifier{RollDice: 1}},
	{"7g-ma-mi", "7G Ma-Mi", "cyberdeck", 9, 1, domain.IcebreakerModifier{RollDice: 1, Black: true}},
}

type gadgetFixture struct {
	malwareFixture
	before int
}

// Freeside is placed and entered, then re-authored as plain high ICE 6, and the starter pawn loses its printed
// Icebreaker modifier, so only the gadget changes the odds.
func gadgetEquipped(t *testing.T, cardID string) gadgetFixture {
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
	before := gadgetHandAttachments(t, f)
	antroAccept(t, f, Action{Type: ActAttachPawn, CardID: cardID, TargetID: f.actor})
	block, _ := gd.BlockByID("freeside")
	block.IceValue, block.BlackIce, block.IceFaces = domain.IceHigh, false, []int{6}
	pawn, _ := gd.PawnByID(f.actor)
	pawn.IcebreakerModifier = nil
	return gadgetFixture{f, before}
}

func gadgetHandAttachments(t *testing.T, f malwareFixture) int {
	t.Helper()
	p, err := HandSizeProfileFor(f.s, f.gd, "p1")
	if err != nil {
		t.Fatal(err)
	}
	return p.Attachments
}

// gadgetAttempt returns the first seed whose attempt satisfies want, from a clone so the fixture keeps its state.
func gadgetAttempt(t *testing.T, f gadgetFixture, want func(IcebreakResult) bool) (IcebreakResult, *domain.GameState) {
	t.Helper()
	for seed := uint64(1); seed < 500; seed++ {
		s := CloneState(f.s)
		s.RNG = domain.NewRNG(seed)
		r, err := IcebreakBlock(s, f.gd, f.actor, gadgetAt, 0)
		if err != nil {
			t.Fatal(err)
		}
		if want(r) {
			return r, s
		}
	}
	t.Fatal("no seed")
	return IcebreakResult{}, nil
}

func TestIcebreakerGadgetsBilingualRecordsAndHandPenalty(t *testing.T) {
	for _, g := range printedGadgets {
		f := gadgetEquipped(t, g.id)
		card := cardByID(f.gd, g.id)
		attach := domain.Attach{As: "pawn", Slot: "gadget", Cost: g.cost, HandModifier: -1, IcebreakerModifier: &g.mod}
		want := domain.ActionCard{ID: g.id, Name: g.name, Type: "gadget", Class: []string{g.class}, Copies: 1, Movement: 2, Activates: []string{"icebreaker"}, Attach: &attach, AssetRefs: []string{fmt.Sprintf("sp-en-action-cards-p04-c0%d", g.cell)}, Summary: card.Summary}
		if !reflect.DeepEqual(*card, want) {
			t.Fatalf("%s record = %+v, want %+v", g.id, *card, want)
		}
		pob := f.s.Cybernet.PawnByID(f.actor)
		if len(pob.Attachments) != 1 || pob.Attachments[0].CardID != g.id {
			t.Fatalf("%s attachments = %+v", g.id, pob.Attachments)
		}
		if got := gadgetHandAttachments(t, f.malwareFixture); got != f.before-1 {
			t.Fatalf("%s hand attachments = %d, want %d", g.id, got, f.before-1)
		}
		if got := f.s.Players[0].BonusCounters; got != 3-g.cost {
			t.Fatalf("%s bonus counters = %d, want %d", g.id, got, 3-g.cost)
		}
	}
}

func TestIcebreakerGadgetsBotFacesAddSuccessFace(t *testing.T) {
	for _, g := range printedGadgets {
		if len(g.mod.Faces) == 0 {
			continue
		}
		face, f := g.mod.Faces[0], gadgetEquipped(t, g.id)
		hit, s := gadgetAttempt(t, f, func(r IcebreakResult) bool { return r.Roll[0] == face })
		if !reflect.DeepEqual(hit.Roll, []int{face}) || !hit.Success || s.Cybernet.At(gadgetAt).OwnerID != "p1" {
			t.Fatalf("%s hit = %+v owner %q", g.id, hit, s.Cybernet.At(gadgetAt).OwnerID)
		}
		miss, _ := gadgetAttempt(t, f, func(r IcebreakResult) bool { return r.Roll[0] != face && r.Roll[0] != 6 })
		if miss.Success || miss.AttackerEliminated {
			t.Fatalf("%s miss = %+v", g.id, miss)
		}
	}
}

func TestIcebreakerGadgetsCyberdeckPlusAndBlackDice(t *testing.T) {
	for _, g := range printedGadgets {
		if g.mod.RollDice == 0 {
			continue
		}
		f := gadgetEquipped(t, g.id)
		hit, _ := gadgetAttempt(t, f, func(r IcebreakResult) bool { return r.Success })
		if len(hit.Roll) != 1+g.mod.RollDice || !slices.Contains(hit.Roll, 6) {
			t.Fatalf("%s hit = %+v", g.id, hit)
		}
		miss, s := gadgetAttempt(t, f, func(r IcebreakResult) bool { return !r.Success })
		if len(miss.Roll) != 1+g.mod.RollDice || slices.Contains(miss.Roll, 6) {
			t.Fatalf("%s miss = %+v", g.id, miss)
		}
		if miss.AttackerEliminated != g.mod.Black || (s.Cybernet.PawnByID(f.actor) != nil) == g.mod.Black {
			t.Fatalf("%s black miss = %+v, pawn present %v", g.id, miss, s.Cybernet.PawnByID(f.actor) != nil)
		}
	}
}
