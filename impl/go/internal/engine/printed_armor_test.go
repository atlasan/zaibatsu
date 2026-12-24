package engine

import (
	"fmt"
	"reflect"
	"slices"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Printed Armor cards (SR-CARD-021). Mirror: impl/ts/test/printed-armor.test.ts.
type printedArmorCard struct {
	id, name        string
	cell, shielded  int
	class, movement string
}

var printedArmor = []printedArmorCard{
	{"military-exo-skeleton", "Military Exo-Skeleton", 1, 5, "", ""},
	{"battle-suit", "Battle Suit", 2, 5, "", ""},
	{"combat-armour", "Combat Armour", 3, 5, "", ""},
	{"full-body-prosthesis", "Full-Body Prosthesis", 6, 4, "cyborg", "d6"},
	{"walker-m-75", "Walker M-75", 7, 4, "", "hex"},
	{"coffin", "Coffin", 9, 6, "", ""},
}

func armorRow(shielded int) []domain.DefenseDie {
	row := make([]domain.DefenseDie, 6)
	for i := range row {
		row[i] = domain.DefenseDie{Value: i + 1, Shielded: i+1 <= shielded}
	}
	return row
}

func TestPrintedArmorBilingualRecordsCountersAndDefenseRows(t *testing.T) {
	for _, a := range printedArmor {
		f := cyborgEquipped(t, a.id)
		card := cardByID(f.gd, a.id)
		if card.Type != "armor" || card.Name != a.name || card.Copies != 1 || card.Movement != 3 || !reflect.DeepEqual(card.Activates, []string{"reboot"}) {
			t.Fatalf("%s record = %+v", a.id, *card)
		}
		if card.Attach.As != "pawn" || card.Attach.Slot != "armor" || card.Attach.Cost != 3 || !reflect.DeepEqual(card.Attach.DefenseOverride, armorRow(a.shielded)) {
			t.Fatalf("%s attach = %+v", a.id, *card.Attach)
		}
		if want := []string{fmt.Sprintf("sp-en-action-cards-p06-c0%d", a.cell)}; !reflect.DeepEqual(card.AssetRefs, want) {
			t.Fatalf("%s assetRefs = %v", a.id, card.AssetRefs)
		}
		var class []string
		if a.class != "" {
			class = []string{a.class}
		}
		if !reflect.DeepEqual(card.Class, class) {
			t.Fatalf("%s class = %v", a.id, card.Class)
		}
		if f.s.Players[0].BonusCounters != 0 {
			t.Fatalf("%s bonus counters = %d", a.id, f.s.Players[0].BonusCounters)
		}
		pob := f.s.Cybernet.PawnByID(f.actor)
		if len(pob.Attachments) != 1 || pob.Attachments[0].CardID != a.id || pob.Attachments[0].Slot != "armor" {
			t.Fatalf("%s attachments = %+v", a.id, pob.Attachments)
		}
		if got := EffectiveDefenseDice(f.gd, pob); !reflect.DeepEqual(got, armorRow(a.shielded)) {
			t.Fatalf("%s defense = %+v", a.id, got)
		}
	}
}

func TestPrintedArmorProsthesisAndWalkerGrantOncePerTurnMovement(t *testing.T) {
	for _, a := range printedArmor {
		if a.movement == "" {
			continue
		}
		f := cyborgEquipped(t, a.id)
		pawn, _ := f.gd.PawnByID(f.actor)
		options := EffectiveMovementOptions(f.gd, pawn, f.s.Cybernet.PawnByID(f.actor).Attachments)
		if len(options) != 2 || options[1].Movement.Type != a.movement || options[1].Movement.Activation != "once-per-turn" {
			t.Fatalf("%s options = %+v", a.id, options)
		}
	}
	f := cyborgEquipped(t, "full-body-prosthesis")
	hand := slices.Clone(f.s.Players[0].Hand)
	rng := *f.s.RNG
	roll := rng.Intn(6) + 1
	antroAccept(t, f, Action{Type: ActRollMovement, PawnID: f.actor, MovementIndex: 1})
	if got := f.s.PendingChoice.Movement.Roll; !reflect.DeepEqual(got, []int{roll}) || !reflect.DeepEqual(f.s.Players[0].Hand, hand) {
		t.Fatalf("roll = %v, want %d; hand %v", got, roll, f.s.Players[0].Hand)
	}
	antroAccept(t, f, Action{Type: ActResolveChoice, ChoiceID: f.s.PendingChoice.ID, OptionID: "move", Path: []SpaceRef{}})
	before := Snapshot(f.s)
	if again := ApplyWithEvents(f.s, f.gd, Action{Type: ActRollMovement, PawnID: f.actor, MovementIndex: 1}); again.Accepted || Snapshot(f.s) != before {
		t.Fatalf("second roll accepted=%v", again.Accepted)
	}
}

func TestPrintedArmorCoffinCancelsIcebreakerAndDelete(t *testing.T) {
	// Speedrunners print no Delete, so the actor is given a card-activated Delete to show the cancellation.
	f := cyborgEquipped(t, "coffin")
	pawn, _ := f.gd.PawnByID(f.actor)
	pawn.Abilities = append(pawn.Abilities, domain.Ability{Ability: "delete", Activation: "card"})
	pob := f.s.Cybernet.PawnByID(f.actor)
	if len(DeleteActivationOptions(f.gd, pawn, nil)) == 0 || len(DeleteActivationOptions(f.gd, pawn, pob.Attachments)) != 0 {
		t.Fatal("Coffin must cancel an otherwise available Delete")
	}
	before := Snapshot(f.s)
	if _, err := IcebreakBlock(f.s, f.gd, f.actor, gadgetAt, 0); err == nil || Snapshot(f.s) != before {
		t.Fatalf("Coffin Icebreak err = %v", err)
	}
	plain := cyborgEquipped(t, "battle-suit")
	if _, err := IcebreakBlock(plain.s, plain.gd, plain.actor, gadgetAt, 0); err != nil {
		t.Fatalf("Battle Suit Icebreak err = %v", err)
	}
}
