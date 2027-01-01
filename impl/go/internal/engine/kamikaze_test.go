package engine

import (
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Kamikaze sacrifice attack (SR-CARD-030, ADR-0030). Mirror: impl/ts/test/kamikaze.test.ts.

// kamikazeGame: both starters share the Central Core in player 1's action phase; player 1's pawn carries Kamikaze.
func kamikazeGame(t *testing.T) (*domain.GameData, *domain.GameState, string, string) {
	t.Helper()
	gd, s := hazardGame(t)
	hazardDeckTake(t, s, "kamikaze")
	s.Phase = domain.PhaseAction
	pawnID := s.Players[0].PawnID
	s.Cybernet.PawnByID(pawnID).Attachments = []domain.Attachment{{CardID: "kamikaze", Slot: "add-on"}}
	return gd, s, pawnID, s.Players[1].PawnID
}

func TestKamikazeRecordAndOfferedActivation(t *testing.T) {
	gd, s, pawnID, _ := kamikazeGame(t)
	card := cardByID(gd, "kamikaze")
	want := domain.ActionCard{ID: "kamikaze", Name: "Kamikaze", Type: "add-on", Class: []string{"explosive"}, Copies: 1, Movement: 3, Activates: []string{"delete"}, Attach: &domain.Attach{As: "pawn", Slot: "add-on", Cost: 1, SacrificeAttack: &domain.SacrificeAttack{Skulls: 2}}, AssetRefs: []string{"sp-en-action-cards-p05-c07"}, Summary: card.Summary}
	if !reflect.DeepEqual(*card, want) {
		t.Fatalf("record = %+v", *card)
	}
	got := []Action{}
	for _, o := range AvailableActions(s, gd) {
		if o.Action.Type == ActActivateAttachment {
			got = append(got, o.Action)
		}
	}
	if !reflect.DeepEqual(got, []Action{{Type: ActActivateAttachment, PawnID: pawnID, CardID: "kamikaze"}}) {
		t.Fatalf("options = %+v", got)
	}
}

func TestKamikazeSacrificesThenAttacksTheBlock(t *testing.T) {
	gd, s, pawnID, target := kamikazeGame(t)
	s.RNG = domain.NewRNG(7) // pinned apart from the deck shuffle, so new cards do not move the roll
	r := ApplyWithEvents(s, gd, Action{Type: ActActivateAttachment, PawnID: pawnID, CardID: "kamikaze"})
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	got := []EngineEvent{}
	for _, e := range r.Events {
		if e.Type == EventRoll || e.Type == EventElimination {
			got = append(got, e)
		}
	}
	want := []EngineEvent{{Type: EventElimination, PawnID: pawnID}, {Type: EventRoll, PlayerID: "p1", CardID: "kamikaze", Roll: []int{6, 1}}, {Type: EventElimination, PawnID: target}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("events = %+v", got)
	}
	if !slices.Contains(s.Discard, "kamikaze") || s.Cybernet.PawnByID(pawnID) != nil || s.Cybernet.PawnByID(target) != nil {
		t.Fatalf("discard %v", s.Discard)
	}
	gd, s, pawnID, target = kamikazeGame(t)
	bare := CloneState(s)
	bare.Cybernet.PawnByID(pawnID).Attachments = nil
	if r := ApplyWithEvents(bare, gd, Action{Type: ActActivateAttachment, PawnID: pawnID, CardID: "kamikaze"}); !strings.Contains(r.Error, "carries no activatable card") {
		t.Fatalf("bare = %+v", r)
	}
	other := CloneState(s)
	other.Cybernet.PawnByID(target).Attachments = []domain.Attachment{{CardID: "kamikaze", Slot: "add-on"}}
	other.Cybernet.PawnByID(pawnID).Attachments = nil
	if r := ApplyWithEvents(other, gd, Action{Type: ActActivateAttachment, PawnID: target, CardID: "kamikaze"}); r.Accepted {
		t.Fatal("another player's Kamikaze was activated")
	}
}
