package engine

import (
	"encoding/json"
	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func classGame(t *testing.T) (*domain.GameData, *domain.GameState, string) {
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
	return gd, s, s.Players[0].PawnID
}
func TestSourcePrintedAttachmentOwnClasses(t *testing.T) {
	type evidence struct {
		CardID   string   `json:"cardId"`
		Name     string   `json:"name"`
		Attached []string `json:"attached"`
		After    []string `json:"after"`
	}
	rows := []evidence{}
	for _, c := range []struct {
		id, class string
		cost      int
	}{{"accelerator-transgenic-therapy", "accelerator", 1}, {"hyper-accelerator", "accelerator", 1}, {"accela-accelerator", "accelerator", 1}, {"biochip", "e-synapse", 1}, {"e-synapse-neural-interface", "e-synapse", 2}, {"selective-disclosure", "trade-secret", 0}, {"insider-trading", "trade-secret", 1}} {
		gd, s, id := classGame(t)
		s.Players[0].Hand = []string{c.id}
		s.Players[0].BonusCounters = c.cost
		if !slices.Equal(cardByID(gd, c.id).Class, []string{c.class}) || !ApplyWithEvents(s, gd, Action{Type: ActAttachPawn, TargetID: id, CardID: c.id}).Accepted || !slices.Equal(EffectivePawnClasses(gd, s.Cybernet.PawnByID(id)), []string{"operative", c.class}) {
			t.Fatal("missing printed class grant", c)
		}
		attached := EffectivePawnClasses(gd, s.Cybernet.PawnByID(id))
		def, _ := gd.PawnByID(id)
		if !slices.Equal(def.Class, []string{"operative"}) {
			t.Fatal("mutated definition")
		}
		def.IceFaces = []int{1, 2, 3, 4, 5, 6}
		s.CurrentPlayer = 1
		s.Players[1].Hand = []string{"dj"}
		if !ApplyWithEvents(s, gd, Action{Type: ActPlayIcebreakPawn, PawnID: s.Players[1].PawnID, TargetID: id, CardID: "dj"}).Accepted || !slices.Equal(EffectivePawnClasses(gd, s.Cybernet.PawnByID(id)), []string{"operative"}) || s.Players[0].BonusCounters != c.cost {
			t.Fatal("class cleanup", c)
		}
		rows = append(rows, evidence{CardID: c.id, Name: cardByID(gd, c.id).Name, Attached: attached, After: EffectivePawnClasses(gd, s.Cybernet.PawnByID(id))})
	}
	var expected []evidence
	if err := json.Unmarshal([]byte(readGolden(t, "attachment-classes.json")), &expected); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(rows, expected) {
		t.Fatal("class query parity", rows)
	}
}
func blockClassGame(t *testing.T) (*domain.GameData, *domain.GameState, string) {
	gd, s, id := classGame(t)
	gd.Blocks = append(gd.Blocks, domain.Block{ID: "fixture-attachment-block", Name: "Synthetic attachment block", Expansion: domain.ExpSpeedrunners, IceValue: domain.IceHigh, IceFaces: []int{1, 2, 3, 4, 5, 6}, Spaces: []domain.Space{{ID: "core", Type: "special", Capacity: domain.UnlimitedCapacity}}})
	s.Cybernet.Blocks[0].BlockID = "fixture-attachment-block"
	s.Players[0].Hand = []string{"cracker"}
	return gd, s, id
}
func TestSourceGentlemanLoserIsNotIcebreakerPlacement(t *testing.T) {
	gd, s, id := blockClassGame(t)
	card := cardByID(gd, "cracker")
	if card.Name != "Gentleman Loser" || card.Type != "block" || card.Attach == nil || card.Attach.As != "block" || card.Provisional || card.Effects[0].Trigger != "on-attach" {
		t.Fatal(card)
	}
	r := ApplyWithEvents(s, gd, Action{Type: ActPlayIcebreakBlk, PawnID: id, CardID: "cracker", Coord: &domain.Coord{}})
	if !r.Accepted || s.Cybernet.PawnByID("cracker") != nil || !slices.Contains(s.Reserve, "cracker") || !slices.Equal(s.PlayedCards, []string{"cracker"}) {
		t.Fatal("attachment use leaked into ability activation", r)
	}
}

// TestSourceBlockAttachmentNeedsAFreeSide: a block whose edges hold no space offers no side, so the attachment is
// neither offered nor accepted, and the refusal changes nothing (ADR-0035).
func TestSourceBlockAttachmentNeedsAFreeSide(t *testing.T) {
	gd, s, id := blockClassGame(t)
	before := Snapshot(s)
	rng := *s.RNG
	r := ApplyWithEvents(s, gd, Action{Type: ActAttachBlock, PawnID: id, CardID: "cracker", Coord: &domain.Coord{}})
	if r.Accepted || !strings.Contains(r.Error, "cannot attach to side") || Snapshot(s) != before {
		t.Fatal(r)
	}
	for _, option := range AvailableActions(s, gd) {
		if option.Action.Type == ActAttachBlock && option.Action.CardID == "cracker" {
			t.Fatal("sideless option offered")
		}
	}
	if Snapshot(s) != before || s.RNG.Intn(1000) != rng.Intn(1000) {
		t.Fatal("query or rejection mutated state")
	}
}

// TestGentlemanLoserAttachesToASideAndPlacesCracker: SR-CARD-009 / ADR-0035. The card sits against a free edge with
// a space, covers the neighbouring cell, adds one space adjacent to that edge's spaces, and places Cracker on it
// under the attaching player's control. Mirror: "Gentleman Loser attaches to a side and places Cracker".
func TestGentlemanLoserAttachesToASideAndPlacesCracker(t *testing.T) {
	gd, s, actor := classGame(t)
	coord := domain.Coord{}.Neighbor(0)
	if _, err := PlaceBlock(s, domain.Coord{}, 0, gd, "data-haven", rotFacing(t, gd, "data-haven", 0)); err != nil {
		t.Fatalf("place block: %v", err)
	}
	pawn := s.Cybernet.PawnByID(actor)
	pawn.Coord, pawn.SpaceID = coord, "a"
	s.Players[0].Hand = []string{"cracker"}
	sides := BlockAttachmentSides(gd, s.Cybernet, coord)
	if len(sides) == 0 {
		t.Fatal("no free side")
	}
	side := sides[0]
	offered := false
	for _, option := range AvailableActions(s, gd, s.Players[0].ID) {
		a := option.Action
		offered = offered || a.Type == ActAttachBlock && a.CardID == "cracker" && a.Dir == side
	}
	if !offered {
		t.Fatal("attach-block side not offered")
	}
	r := ApplyWithEvents(s, gd, Action{Type: ActAttachBlock, PlayerID: s.Players[0].ID, CardID: "cracker", PawnID: actor, Coord: &coord, Dir: side})
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	att := s.Cybernet.At(coord).Attachments[0]
	if att.CardID != "cracker" || att.Side == nil || *att.Side != side || !s.Cybernet.Occupied(coord.Neighbor(side)) || slices.Contains(BlockAttachmentSides(gd, s.Cybernet, coord), side) {
		t.Fatalf("attachment %+v", att)
	}
	cracker := s.Cybernet.PawnByID("cracker")
	if cracker == nil || cracker.OwnerID != s.Players[0].ID || cracker.Coord != coord || cracker.SpaceID != BlockAttachmentSpaceID("cracker") {
		t.Fatalf("cracker %+v", cracker)
	}
	pb := s.Cybernet.At(coord)
	def, _ := gd.BlockByID(pb.BlockID)
	edge := def.BoundarySpaces[((side-pb.Rotation)%6+6)%6]
	steps := []string{}
	for _, ref := range StepTargets(gd, s.Cybernet, coord, cracker.SpaceID) {
		steps = append(steps, ref.SpaceID)
	}
	if !slices.Equal(steps, edge) {
		t.Fatalf("steps from the card %v, want %v", steps, edge)
	}
	back := false
	for _, ref := range StepTargets(gd, s.Cybernet, coord, edge[0]) {
		back = back || ref.SpaceID == cracker.SpaceID
	}
	if !back || CanEndOn(gd, s.Cybernet, coord, cracker.SpaceID, actor) == nil {
		t.Fatal("the added space is adjacent and holds one pawn")
	}
}
