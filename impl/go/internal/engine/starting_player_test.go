package engine

import (
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// SR-SETUP-005 / ADR-0033. Mirrors impl/ts/test/starting-player.test.ts.

func TestStartingPlayerHighestRollStarts(t *testing.T) {
	got := RollStartingPlayer(domain.NewRNG(42), 4)
	if want := (StartingRoll{Rounds: [][]int{{6, 4, 2, 5}}, Start: 0}); !reflect.DeepEqual(got, want) {
		t.Fatalf("roll %+v", got)
	}
	if order := StartingSeatOrder([]string{"A", "B", "C", "D"}, 2); !slices.Equal(order, []string{"C", "D", "A", "B"}) {
		t.Fatalf("order %v", order)
	}
}

func TestStartingPlayerTiedHighRerollsAmongTied(t *testing.T) {
	got := RollStartingPlayer(domain.NewRNG(1), 4)
	if want := (StartingRoll{Rounds: [][]int{{2, 2, 2, 1}, {5, 5, 4, 0}, {1, 4, 0, 0}}, Start: 1}); !reflect.DeepEqual(got, want) {
		t.Fatalf("roll %+v", got)
	}
}

func TestNewGameRollsTheStartingPlayerBeforeSetup(t *testing.T) {
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	names := []string{"A", "B", "C", "D"}
	s, err := NewGame(Config{Data: gd, AllowProvisional: true, PlayerNames: names, Seed: 1, RollStartingPlayer: true})
	if err != nil {
		t.Fatal(err)
	}
	got := []string{}
	for _, p := range s.Players {
		got = append(got, p.Name)
	}
	if !slices.Equal(got, []string{"B", "C", "D", "A"}) || s.Players[0].ID != "p1" || s.CurrentPlayer != 0 {
		t.Fatalf("seats %v current %d", got, s.CurrentPlayer)
	}
	if want := (StartingRoll{Rounds: [][]int{{2, 2, 2, 1}, {5, 5, 4, 0}, {1, 4, 0, 0}}, Start: 1}); s.StartingRoll == nil || !reflect.DeepEqual(*s.StartingRoll, want) {
		t.Fatalf("recorded roll %+v", s.StartingRoll)
	}
	if !strings.Contains(Snapshot(s), `"eliminated":[],"startingRoll":{"rounds":[[2,2,2,1],[5,5,4,0],[1,4,0,0]],"start":1}`) {
		t.Fatalf("snapshot lacks the roll: %s", Snapshot(s))
	}
	// The roll draws from the game RNG first, so the remaining setup matches a game whose RNG was advanced by it.
	plain, err := NewGame(Config{Data: gd, AllowProvisional: true, PlayerNames: names, Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	if plain.StartingRoll != nil || strings.Contains(Snapshot(plain), "startingRoll") || plain.Players[0].Name != "A" {
		t.Fatal("a game without the roll keeps its given seat order and records no roll")
	}
	if slices.Equal(plain.Deck, s.Deck) {
		t.Fatal("the roll consumes the seeded RNG before the setup shuffles")
	}
}

// TestOfficialSetupAccountsForEveryComponent runs the printed setup (SR-SETUP-002/003/004/005) for every player count:
// marker allotment, the starting roll, seat-ordered opening hands, starters on the Core, and complete deck accounting.
func TestOfficialSetupAccountsForEveryComponent(t *testing.T) {
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	for n, markers := range map[int]int{2: 10, 3: 8, 4: 6} {
		names := []string{"A", "B", "C", "D"}[:n]
		s, err := NewGame(Config{Data: gd, AllowProvisional: true, PlayerNames: names, Seed: 7, RollStartingPlayer: true})
		if err != nil {
			t.Fatal(err)
		}
		if s.StartingRoll == nil || s.Players[0].Name != names[s.StartingRoll.Start] {
			t.Fatalf("%d players: the roll winner must be the first player", n)
		}
		dealt := 0
		for i, p := range s.Players {
			if p.ControlMarkersTotal != markers || p.ControlMarkersPlaced != 0 {
				t.Fatalf("%d players: %s holds %d markers", n, p.ID, p.ControlMarkersTotal)
			}
			if want := []int{3, 4, 5, 5}[i]; len(p.Hand) != want {
				t.Fatalf("%d players: seat %d opening hand %d, want %d", n, i, len(p.Hand), want)
			}
			dealt += len(p.Hand)
			if pw := s.Cybernet.PawnByID(p.PawnID); pw == nil || pw.OwnerID != p.ID || pw.Coord != (domain.Coord{}) {
				t.Fatalf("%d players: %s starter is not on the Core", n, p.ID)
			}
		}
		if len(buildDeck(gd)) != dealt+len(s.Deck) || len(s.Discard) != 0 {
			t.Fatalf("%d players: deck accounting %d dealt + %d deck", n, dealt, len(s.Deck))
		}
		if len(s.OutOfGame) != 4-n {
			t.Fatalf("%d players: unused starters %v", n, s.OutOfGame)
		}
	}
}
