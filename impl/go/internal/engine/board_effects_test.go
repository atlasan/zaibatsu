package engine

// Whole-board block effects of the Shadowraiders blocks (SH-BOARD-003). Mirror: impl/ts/test/board-effects.test.ts.

import (
	"strings"
	"testing"
)

func TestBoardEffectsCatalogVectors(t *testing.T) {
	for _, id := range []string{"discard-hands-by-missions", "draw-cards", "eliminate-pawns", "lose-bonus", "release-pawns", "relocate-pawns", "seed-event-spaces", "take-completed-mission"} {
		runOpVectors(t, id)
	}
}

func TestBoardEffectsSharedGolden(t *testing.T) {
	runScenarios(t, "board-effects.json", func(name string) bool { return !strings.HasPrefix(name, "NORAD") })
}

func TestTakeCompletedMission(t *testing.T) {
	runScenarios(t, "board-effects.json", func(name string) bool { return strings.HasPrefix(name, "NORAD") })
}
