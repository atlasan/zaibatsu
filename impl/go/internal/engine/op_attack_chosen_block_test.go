package engine

import (
	"encoding/json"
	"reflect"
	"slices"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Rods from God (SR-CARD-024). Mirrors impl/ts/test/op-attack-chosen-block.test.ts.

// TestOpAttackChosenBlockCatalogVectors runs this op's spec/engine/ops.json vectors.
func TestOpAttackChosenBlockCatalogVectors(t *testing.T) {
	runOpVectors(t, "attack-chosen-block")
}

type rodsFixture struct {
	gd     *domain.GameData
	s      *domain.GameState
	begun  TransitionResult
	attack Action
	target string
}

// rodsFromGod: player 1's pawn carries Rods from God (two counters paid); player 1's turn begins and opens the
// choice. The seed is then the first whose one-skull roll defeats player 2's pawn.
func rodsFromGod(t *testing.T) rodsFixture {
	t.Helper()
	gd, s := hazardGame(t)
	hazardDeckTake(t, s, "rods-from-god")
	s.Cybernet.PawnByID(s.Players[0].PawnID).Attachments = []domain.Attachment{{CardID: "rods-from-god", Slot: "add-on", BonusPaid: 2}}
	for i := range s.Players {
		s.Players[i].BonusCounters = 0
	}
	begun := AdvancePhase(s, gd)
	if !begun.Accepted {
		t.Fatal(begun.Error)
	}
	target := s.Cybernet.PawnByID(s.Players[1].PawnID)
	for seed := uint64(1); seed < 500; seed++ {
		probe := CloneState(s)
		probe.RNG = domain.NewRNG(seed)
		defense, err := DefenseProfile(probe, gd, probe.Cybernet.PawnByID(target.PawnID))
		if err != nil {
			t.Fatal(err)
		}
		if Defeats(AttackRoll(probe.RNG, 1), defense) {
			s.RNG = domain.NewRNG(seed)
			break
		}
	}
	coord := target.Coord
	attack := Action{Type: ActResolveChoice, PlayerID: "p1", ChoiceID: s.PendingChoice.ID, OptionID: "attack", Coord: &coord}
	return rodsFixture{gd: gd, s: s, begun: begun, attack: attack, target: target.PawnID}
}

func TestOpAttackChosenBlockRodsFromGodOffersAndAttacks(t *testing.T) {
	f := rodsFromGod(t)
	card := cardByID(f.gd, "rods-from-god")
	if card.Type != "add-on" || !reflect.DeepEqual(card.Class, []string{"explosive"}) || card.Copies != 1 || card.Movement != 3 || !reflect.DeepEqual(card.Activates, []string{"delete"}) || card.Attach.Cost != 2 || !reflect.DeepEqual(card.Attach.PhaseEffects, []domain.PhaseEffect{{Trigger: "begin-turn", Kind: "attack-chosen-block", Amount: 1}}) || !reflect.DeepEqual(card.AssetRefs, []string{"sp-en-action-cards-p05-c08"}) {
		t.Fatalf("record = %+v", *card)
	}
	choice := f.s.PendingChoice
	if choice == nil || choice.Kind != "attack-block" || choice.PlayerID != "p1" || choice.CardID != "rods-from-god" || f.s.Phase != domain.PhaseBeginning {
		t.Fatalf("choice %+v phase %s", choice, f.s.Phase)
	}
	want := []Action{}
	for _, b := range f.s.Cybernet.Blocks {
		coord := b.Coord
		want = append(want, Action{Type: ActResolveChoice, PlayerID: "p1", ChoiceID: choice.ID, OptionID: "attack", Coord: &coord})
	}
	if got := AvailableActions(f.s, f.gd); len(got) != 1 || got[0].Action.ChoiceID != choice.ID || !reflect.DeepEqual(got[0].Responses, want) {
		t.Fatalf("options %+v", got)
	}
	before := Snapshot(f.s)
	far := domain.Coord{Q: 9, R: 9}
	for _, edit := range []func(*Action){
		func(a *Action) { a.OptionID = "discard" }, func(a *Action) { a.Coord = nil }, func(a *Action) { a.Coord = &far },
		func(a *Action) { a.SpaceID = "core" }, func(a *Action) { a.ChoiceID = "stale" }, func(a *Action) { a.PlayerID = "p2" },
	} {
		bad := f.attack
		edit(&bad)
		if r := ApplyWithEvents(f.s, f.gd, bad); r.Accepted || Snapshot(f.s) != before {
			t.Fatalf("accepted %+v", bad)
		}
	}
	onBlock := []string{}
	for _, p := range f.s.Cybernet.Pawns {
		if p.Coord == *f.attack.Coord {
			onBlock = append(onBlock, p.PawnID)
		}
	}
	r := ApplyWithEvents(f.s, f.gd, f.attack)
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	eliminated := []string{}
	for _, e := range r.Events {
		if e.Type == EventElimination {
			if !slices.Contains(onBlock, e.PawnID) {
				t.Fatalf("%s was not on the chosen block", e.PawnID)
			}
			eliminated = append(eliminated, e.PawnID)
		}
	}
	if !slices.Contains(eliminated, f.target) || f.s.Discard[0] != "rods-from-god" || f.s.Players[0].BonusCounters != 2 || f.s.PendingChoice != nil || f.s.Phase != domain.PhaseAction {
		t.Fatalf("eliminated %v discard %v counters %d phase %s", eliminated, f.s.Discard, f.s.Players[0].BonusCounters, f.s.Phase)
	}
}

// TestOpAttackChosenBlockSharedGolden compares the evidence with golden/op-attack-chosen-block.json, written by
// UPDATE_GOLDEN=1 bun test impl/ts/test/op-attack-chosen-block.test.ts.
func TestOpAttackChosenBlockSharedGolden(t *testing.T) {
	f := rodsFromGod(t)
	pending := json.RawMessage(Snapshot(f.s))
	options := AvailableActions(f.s, f.gd)
	r := ApplyWithEvents(f.s, f.gd, f.attack)
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	raw, _ := json.Marshal(map[string]any{"opened": f.begun.Events, "pending": pending, "options": options, "after": json.RawMessage(Snapshot(f.s)), "events": r.Events})
	var got, want any
	_ = json.Unmarshal(raw, &got)
	if err := json.Unmarshal([]byte(readGolden(t, "op-attack-chosen-block.json")), &want); err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("shared evidence mismatch:\n got %s", raw)
	}
}
