package engine

import (
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Canonical JSON and the setup RNG protocol. Mirrors impl/ts/test/canonical.test.ts.
// See DOCS/parity.md ("Differential parity harness", "Setup RNG protocol").

func TestCanonicalJSONSortsKeysAndKeepsArrayOrder(t *testing.T) {
	raw := []byte(`{"b":1,"a":{"z":[3,{"y":"","x":0}],"c":"<&>\n\u0001"},"10":true,"2":false,"n":null}`)
	got, err := CanonicalJSON(raw, false)
	if err != nil {
		t.Fatal(err)
	}
	if want := `{"10":true,"2":false,"a":{"c":"<&>\n\u0001","z":[3,{"x":0,"y":""}]},"b":1,"n":null}`; got != want {
		t.Fatalf("canonical\n got: %s\nwant: %s", got, want)
	}
	got, _ = CanonicalJSON(raw, true)
	if want := `{"10":true,"a":{"c":"<&>\n\u0001","z":[3,{}]},"b":1}`; got != want {
		t.Fatalf("canonical dropEmpty\n got: %s\nwant: %s", got, want)
	}
}

func TestCanonicalActionMatchesAcrossZeroFields(t *testing.T) {
	got := CanonicalValue(Action{Type: ActMoveHex, PawnID: "p", Dir: 0, MovementIndex: 0}, true)
	if want := `{"pawnId":"p","type":"move-hex"}`; got != want {
		t.Fatalf("got %s want %s", got, want)
	}
}

// TestGoldenGame1Canonical pins the canonical state encoding to a shared golden.
func TestGoldenGame1Canonical(t *testing.T) {
	gd := loadOrSkip(t)
	s, _ := NewGame(Config{Data: gd, PlayerNames: []string{"Arasaka", "Militech"}, Seed: 42})
	for guard := 0; Winner(s) == ""; guard++ {
		if guard > 10000 {
			t.Fatal("game did not terminate")
		}
		if err := RunTurn(s, gd, []Action{{Type: ActPlaceMarker}}); err != nil {
			t.Fatalf("RunTurn: %v", err)
		}
	}
	if got, want := CanonicalState(s), readGolden(t, "game1.canonical.json"); got != want {
		t.Errorf("game1 canonical mismatch\n got: %s\nwant: %s", got, want)
	}
}

// TestSetupShuffleProtocol replays the documented setup RNG protocol with a bare
// RNG and checks NewGame consumed the stream in exactly that order.
func TestSetupShuffleProtocol(t *testing.T) {
	for _, n := range []int{2, 3, 4} {
		gd, err := data.LoadRegression("speedrunners")
		if err != nil {
			t.Fatal(err)
		}
		names := []string{"A", "B", "C", "D"}[:n]
		s, err := NewGame(Config{Data: gd, PlayerNames: names, Seed: 42})
		if err != nil {
			t.Fatal(err)
		}
		rng := domain.NewRNG(42)
		starters := []string{}
		for _, p := range gd.Pawns {
			if p.IsStarter {
				starters = append(starters, p.ID)
			}
		}
		rng.Shuffle(starters)
		deck := []string{}
		for _, c := range gd.Cards {
			for i := 0; i < max(c.Copies, 1); i++ {
				deck = append(deck, c.ID)
			}
		}
		rng.Shuffle(deck)
		pile := []string{}
		for _, b := range gd.Blocks {
			if !b.IsCentralCore {
				pile = append(pile, b.ID)
			}
		}
		rng.Shuffle(pile)
		if len(gd.Threats) > 0 {
			t.Fatal("protocol test expects the regression corpus to have no threats")
		}
		for i, p := range s.Players {
			if p.PawnID != starters[i] {
				t.Fatalf("n=%d seat %d pawn %s, protocol %s", n, i, p.PawnID, starters[i])
			}
			count := gd.Mode.MaxHandSize
			if i < len(gd.Mode.StartingHand) {
				count = gd.Mode.StartingHand[i]
			}
			hand := []string{}
			for j := 0; j < count; j++ {
				hand = append(hand, deck[len(deck)-1])
				deck = deck[:len(deck)-1]
			}
			if CanonicalValue(p.Hand, false) != CanonicalValue(hand, false) {
				t.Fatalf("n=%d seat %d hand %v, protocol %v", n, i, p.Hand, hand)
			}
		}
		if CanonicalValue(s.Deck, false) != CanonicalValue(deck, false) || CanonicalValue(s.BlockPile, false) != CanonicalValue(pile, false) {
			t.Fatalf("n=%d deck or block pile differs from the protocol", n)
		}
		after := *s.RNG
		if after.Intn(1<<30) != rng.Intn(1<<30) {
			t.Fatalf("n=%d setup consumed a different number of draws", n)
		}
	}
}
