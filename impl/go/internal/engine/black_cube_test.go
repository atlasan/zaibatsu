package engine

import (
	"reflect"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Black Cube skips the beginning phase (SR-CARD-028, provisional). Mirror: impl/ts/test/black-cube.test.ts.

// blackCubeGame: player 1's pawn carries Black Cube and Cardboard Box (a begin-turn discard), plus a spent native use marker.
func blackCubeGame(t *testing.T) (*domain.GameData, *domain.GameState, string) {
	t.Helper()
	gd, s := hazardGame(t)
	for _, id := range []string{"black-cube", "cardboard-box"} {
		hazardDeckTake(t, s, id)
	}
	pawnID := s.Players[0].PawnID
	s.Cybernet.PawnByID(pawnID).Attachments = []domain.Attachment{{CardID: "black-cube", Slot: "add-on"}, {CardID: "cardboard-box", Slot: "armor", BonusPaid: 1}}
	s.NativeUseMarkers = []domain.NativeUseMarker{{PawnID: pawnID, Ability: "move", Uses: 1}}
	return gd, s, pawnID
}

func TestBlackCubeBilingualProvisionalRecord(t *testing.T) {
	gd, _, _ := blackCubeGame(t)
	card := cardByID(gd, "black-cube")
	want := domain.ActionCard{ID: "black-cube", Name: "Black Cube", Type: "add-on", Copies: 1, Movement: 3, Activates: []string{"delete"}, Attach: &domain.Attach{As: "pawn", Slot: "add-on", SkipsBeginningPhase: true}, AssetRefs: []string{"sp-en-action-cards-p05-c04"}, Provisional: true, Summary: card.Summary}
	if !reflect.DeepEqual(*card, want) {
		t.Fatalf("record = %+v", *card)
	}
}

func TestBlackCubeSkipsTheWholeBeginningPhase(t *testing.T) {
	gd, s, pawnID := blackCubeGame(t)
	r := AdvancePhase(s, gd)
	if !r.Accepted || !reflect.DeepEqual(r.Events, []EngineEvent{{Type: EventPhaseAdvanced, PlayerID: "p1", FromPhase: domain.PhaseBeginning, ToPhase: domain.PhaseAction}}) {
		t.Fatalf("advance = %+v", r)
	}
	if got := s.Cybernet.PawnByID(pawnID).Attachments; len(got) != 2 || got[1].CardID != "cardboard-box" {
		t.Fatalf("attachments = %+v", got)
	}
	if !reflect.DeepEqual(s.NativeUseMarkers, []domain.NativeUseMarker{{PawnID: pawnID, Ability: "move", Uses: 1}}) {
		t.Fatalf("markers = %+v", s.NativeUseMarkers)
	}
	gd, s, pawnID = blackCubeGame(t)
	s.Cybernet.PawnByID(pawnID).Attachments = s.Cybernet.PawnByID(pawnID).Attachments[1:]
	if r := AdvancePhase(s, gd); !r.Accepted {
		t.Fatal(r.Error)
	}
	if len(s.Cybernet.PawnByID(pawnID).Attachments) != 0 || len(s.NativeUseMarkers) != 0 {
		t.Fatalf("attachments %+v markers %+v", s.Cybernet.PawnByID(pawnID).Attachments, s.NativeUseMarkers)
	}
}
