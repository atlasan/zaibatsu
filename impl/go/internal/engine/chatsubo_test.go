package engine

import (
	"reflect"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// SR-CARD-032 / SR-PAWN-014 (ADR-0035). Mirrors impl/ts/test/chatsubo.test.ts.

func TestChatsuBoAndAutomataPrintedRecords(t *testing.T) {
	gd, _, _ := classGame(t)
	card := cardByID(gd, "chatsubo")
	if card == nil || card.Name != "ChatsuBo" || card.Type != "block" || card.Attach == nil || card.Attach.As != "block" || card.Attach.Cost != 0 || card.Movement != 2 || !reflect.DeepEqual(card.Activates, []string{"delete"}) || len(card.Effects) != 1 || card.Effects[0].Kind != "place-pawn" || card.Effects[0].Target != "automata" || card.Effects[0].Trigger != "on-attach" || card.Provisional {
		t.Fatalf("chatsubo %+v", card)
	}
	pawn, ok := gd.PawnByID("automata")
	if !ok || pawn.Name != "Automata" || !reflect.DeepEqual(pawn.Class, []string{"cyborg"}) || !reflect.DeepEqual(pawn.IceFaces, []int{1, 6}) || !reflect.DeepEqual(pawn.Slots, []string{"add-on", "weapon", "armor"}) || pawn.Movement.Type != "d6" || pawn.Movement.Activation != "once-per-turn" || len(pawn.Abilities) != 1 || pawn.Abilities[0].Ability != "delete" || pawn.Abilities[0].Activation != "card" || pawn.Abilities[0].Skulls != 1 || pawn.Provisional {
		t.Fatalf("automata %+v", pawn)
	}
	for _, die := range pawn.Defense {
		if die.Shielded != (die.Value <= 4) {
			t.Fatalf("defense %+v", pawn.Defense)
		}
	}
}

func TestChatsuBoPlacesAutomataOnTheAddedSpace(t *testing.T) {
	gd, s, actor := classGame(t)
	coord := domain.Coord{}.Neighbor(0)
	if _, err := PlaceBlock(s, domain.Coord{}, 0, gd, "data-haven", rotFacing(t, gd, "data-haven", 0)); err != nil {
		t.Fatalf("place block: %v", err)
	}
	pawn := s.Cybernet.PawnByID(actor)
	pawn.Coord, pawn.SpaceID = coord, "a"
	player := s.Players[0].ID
	s.Players[0].Hand = []string{"chatsubo"}
	side := BlockAttachmentSides(gd, s.Cybernet, coord)[0]
	if r := ApplyWithEvents(s, gd, Action{Type: ActAttachBlock, PlayerID: player, CardID: "chatsubo", PawnID: actor, Coord: &coord, Dir: side}); !r.Accepted {
		t.Fatal(r.Error)
	}
	automata := s.Cybernet.PawnByID("automata")
	if automata == nil || automata.OwnerID != player || automata.Coord != coord || automata.SpaceID != BlockAttachmentSpaceID("chatsubo") {
		t.Fatalf("automata %+v", automata)
	}
	owned := false
	for _, card := range s.ControlCards {
		owned = owned || card.Subject.ID == "automata" && card.Zone == "control" && card.OwnerID == player
	}
	if !owned || len(s.Players[0].Hand) != 0 {
		t.Fatal("the player takes Automata's control card and spends ChatsuBo")
	}
}
