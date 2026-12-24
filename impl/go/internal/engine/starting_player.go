package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// StartingRoll records the printed starting-player procedure (SR-SETUP-005, ADR-0033): every player rolls one die,
// the highest roll starts and play passes left. Players tied for the highest roll reroll among themselves until
// one is highest. Rounds holds one entry per seat for each round; a seat that did not roll in a round holds 0.
// Mirror: impl/ts/src/engine/starting-player.ts.
type StartingRoll struct {
	Rounds [][]int `json:"rounds"`
	Start  int     `json:"start"`
}

// RollStartingPlayer runs the starting-player roll for players seats with the seeded RNG.
func RollStartingPlayer(rng *domain.RNG, players int) StartingRoll {
	contenders := make([]int, players)
	for i := range contenders {
		contenders[i] = i
	}
	out := StartingRoll{Rounds: [][]int{}}
	for {
		round := make([]int, players)
		high := 0
		for _, seat := range contenders {
			round[seat] = rng.Intn(6) + 1
			high = max(high, round[seat])
		}
		out.Rounds = append(out.Rounds, round)
		next := []int{}
		for _, seat := range contenders {
			if round[seat] == high {
				next = append(next, seat)
			}
		}
		if len(next) == 1 {
			out.Start = next[0]
			return out
		}
		contenders = next
	}
}

// StartingSeatOrder rotates names so the starting seat comes first and play passes left, the order NewGame expects.
func StartingSeatOrder(names []string, start int) []string {
	return append(append([]string{}, names[start:]...), names[:start]...)
}
