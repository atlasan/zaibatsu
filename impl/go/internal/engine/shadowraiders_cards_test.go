package engine

// Shadowraiders missions, pawns and cards (SH-MISSION-*, SH-PAWN-*, SH-BOARD-004/005).
// Mirror: impl/ts/test/shadowraiders-cards.test.ts.

import (
	"strings"
	"testing"
)

func playShadowraiders(t *testing.T, group string) {
	t.Helper()
	runScenarios(t, "shadowraiders-missions.json", func(name string) bool { return strings.HasPrefix(name, group) })
}

func TestOpDiscardToRebootCatalogVectors(t *testing.T) { runOpVectors(t, "discard-to-reboot") }
func TestMaasBiolabsDiscardsToReboot(t *testing.T)     { playShadowraiders(t, "Maas Biolabs") }
func TestShadowraidersMissions(t *testing.T)           { playShadowraiders(t, "Mission") }
func TestShadowraidersPawnsAndCards(t *testing.T)      { playShadowraiders(t, "Card") }
func TestShadowraidersOpeningBlocks(t *testing.T)      { playShadowraiders(t, "Opening") }
