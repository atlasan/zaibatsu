package engine

import (
	"reflect"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// SR-PAWN-015. Mirrors impl/ts/test/cracker.test.ts.

func TestCrackerPrintedRecord(t *testing.T) {
	gd, _, _ := classGame(t)
	pawn, ok := gd.PawnByID("cracker")
	if !ok || pawn.Provisional || len(pawn.Class) != 0 || pawn.Movement.Activation != "card" || len(pawn.Abilities) != 1 || pawn.Abilities[0].Ability != "icebreaker" || pawn.Abilities[0].Activation != "card" || !reflect.DeepEqual(pawn.Slots, []string{"add-on", "gadget", "armor"}) || len(pawn.IceFaces) != 0 || pawn.IcebreakerModifier == nil || !reflect.DeepEqual(pawn.IcebreakerModifier.Faces, []int{6}) || pawn.IcebreakerModifier.OpponentBlockRollDice != 1 {
		t.Fatalf("cracker %+v", pawn)
	}
	for _, die := range pawn.Defense {
		if die.Shielded != (die.Value <= 2) {
			t.Fatalf("defense %+v", pawn.Defense)
		}
	}
	found := false
	for _, card := range gd.ControlCards {
		found = found || card.ID == "cracker-control" && card.Subject.ID == "cracker"
	}
	if !found {
		t.Fatal("cracker-control missing")
	}
}

func crackerOnBlock(t *testing.T, blockOwner string) []int {
	gd, s, _ := classGame(t)
	coord := domain.Coord{}.Neighbor(0)
	if _, err := PlaceBlock(s, domain.Coord{}, 0, gd, "data-haven", rotFacing(t, gd, "data-haven", 0)); err != nil {
		t.Fatalf("place block: %v", err)
	}
	s.Cybernet.At(coord).OwnerID = blockOwner
	s.Cybernet.PlacePawn(&domain.PawnOnBoard{PawnID: "cracker", OwnerID: s.Players[0].ID, Coord: coord, SpaceID: "a"})
	res, err := IcebreakBlock(s, gd, "cracker", coord, 0)
	if err != nil {
		t.Fatal(err)
	}
	return res.Roll
}

func TestCrackerAddsADieOnlyAgainstAnotherPlayersBlock(t *testing.T) {
	if roll := crackerOnBlock(t, ""); len(roll) != 1 {
		t.Fatalf("uncontrolled block roll %v", roll)
	}
	if roll := crackerOnBlock(t, "p2"); len(roll) != 2 {
		t.Fatalf("opponent block roll %v", roll)
	}
}
