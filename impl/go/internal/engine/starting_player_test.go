package engine

import (
	"reflect"
	"slices"
	"testing"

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
