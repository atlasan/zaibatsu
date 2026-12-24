package engine

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Tsar Bomba (SR-CARD-023). Mirrors impl/ts/test/op-attack-cybernet.test.ts.

// TestOpAttackCybernetCatalogVectors runs this op's spec/engine/ops.json vectors.
func TestOpAttackCybernetCatalogVectors(t *testing.T) { runOpVectors(t, "attack-cybernet") }

// tsarBomba: player 1's pawn carries Tsar Bomba (three counters paid). The seed is the first whose single
// three-skull roll, drawn when player 1's turn begins, defeats player 2's pawn.
func tsarBomba(t *testing.T, prepare func(*domain.GameState)) (*domain.GameData, *domain.GameState, []int) {
	t.Helper()
	gd, s := hazardGame(t)
	hazardDeckTake(t, s, "tsar-bomba")
	s.Cybernet.PawnByID(s.Players[0].PawnID).Attachments = []domain.Attachment{{CardID: "tsar-bomba", Slot: "add-on", BonusPaid: 3}}
	for i := range s.Players {
		s.Players[i].BonusCounters = 0
	}
	if prepare != nil {
		prepare(s)
	}
	for seed := uint64(1); seed < 500; seed++ {
		probe := CloneState(s)
		probe.RNG = domain.NewRNG(seed)
		roll := AttackRoll(probe.RNG, 3)
		defense, err := DefenseProfile(probe, gd, probe.Cybernet.PawnByID(probe.Players[1].PawnID))
		if err != nil {
			t.Fatal(err)
		}
		if Defeats(roll, defense) {
			s.RNG = domain.NewRNG(seed)
			return gd, s, roll
		}
	}
	t.Fatal("no seed")
	return nil, nil, nil
}

func TestOpAttackCybernetTsarBombaAttacksEveryPawn(t *testing.T) {
	gd, s, roll := tsarBomba(t, nil)
	card := cardByID(gd, "tsar-bomba")
	if card.Type != "add-on" || !reflect.DeepEqual(card.Class, []string{"explosive"}) || card.Copies != 1 || card.Movement != 3 || !reflect.DeepEqual(card.Activates, []string{"delete"}) || card.Attach.Cost != 3 || !reflect.DeepEqual(card.Attach.PhaseEffects, []domain.PhaseEffect{{Trigger: "begin-turn", Kind: "attack-cybernet", Amount: 3}}) || !reflect.DeepEqual(card.AssetRefs, []string{"sp-en-action-cards-p05-c09"}) {
		t.Fatalf("record = %+v", *card)
	}
	defeated, remaining := []string{}, []string{}
	for _, p := range s.Cybernet.Pawns {
		defense, _ := DefenseProfile(s, gd, p)
		if Defeats(roll, defense) {
			defeated = append(defeated, p.PawnID)
		} else {
			remaining = append(remaining, p.PawnID)
		}
	}
	r := AdvancePhase(s, gd)
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	at := slices.IndexFunc(r.Events, func(e EngineEvent) bool { return e.Type == EventRoll })
	if at < 0 || r.Events[at].PlayerID != "p1" || r.Events[at].CardID != "tsar-bomba" || !reflect.DeepEqual(r.Events[at].Roll, roll) {
		t.Fatalf("events %+v", r.Events)
	}
	eliminated := []string{}
	for _, e := range r.Events {
		if e.Type == EventElimination {
			eliminated = append(eliminated, e.PawnID)
		}
	}
	left := []string{}
	for _, p := range s.Cybernet.Pawns {
		left = append(left, p.PawnID)
	}
	if !reflect.DeepEqual(eliminated, defeated) || !reflect.DeepEqual(left, remaining) {
		t.Fatalf("eliminated %v want %v; left %v want %v", eliminated, defeated, left, remaining)
	}
	if s.Discard[0] != "tsar-bomba" || s.Players[0].BonusCounters != 3 || s.Phase != domain.PhaseAction {
		t.Fatalf("discard %v counters %d phase %s", s.Discard, s.Players[0].BonusCounters, s.Phase)
	}
}

func TestOpAttackCybernetRefusesPreventableElimination(t *testing.T) {
	gd, s, _ := tsarBomba(t, func(s *domain.GameState) {
		hazardDeckTake(t, s, "dummy")
		s.Cybernet.PawnByID(s.Players[1].PawnID).Attachments = []domain.Attachment{{CardID: "dummy", Slot: "add-on"}}
	})
	before := Snapshot(s)
	r := AdvancePhase(s, gd)
	if r.Accepted || !strings.Contains(r.Error, "unresolved") || Snapshot(s) != before {
		t.Fatalf("accepted=%v error=%q", r.Accepted, r.Error)
	}
}

// TestOpAttackCybernetSharedGolden compares the evidence with golden/op-attack-cybernet.json, written by
// UPDATE_GOLDEN=1 bun test impl/ts/test/op-attack-cybernet.test.ts.
func TestOpAttackCybernetSharedGolden(t *testing.T) {
	gd, s, _ := tsarBomba(t, nil)
	before := json.RawMessage(Snapshot(s))
	r := AdvancePhase(s, gd)
	if !r.Accepted {
		t.Fatal(r.Error)
	}
	hazardGolden(t, "op-attack-cybernet.json", before, s, r.Events)
}
