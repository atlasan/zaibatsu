package engine

import (
	"encoding/json"
	"slices"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// precedenceBlockJSON breaks two whole-block validators that the mirrors used to run in opposite
// order: controlled placement (an unknown pawn) and defense spaces (dice with a numeric amount).
// The TS twin parses the same literal.
const precedenceBlockJSON = `{"id":"precedence-fixture","spaces":[{"id":"s1","type":"normal","modifier":{"kind":"defense","amount":1,"dice":[{"value":1,"shielded":true}]}}],"effects":{"underControl":{"kind":"place-controlled-pawn","target":"no-such-pawn"}}}`

// TestConstructorPrecedenceMultiViolation checks that content breaking two constructor checks reports
// the same first error in both mirrors (T-DATA-008): a block that fails two whole-block validators, a
// card whose elimination prevention and phase effect are both unsupported, and official content that is
// provisional and has an unsupported player count. Each fixture first proves that both violations fire
// on their own. Mirrors "constructor precedence: multi-violation content reports the same first error"
// in impl/ts/test/constructor-precedence.test.ts.
func TestConstructorPrecedenceMultiViolation(t *testing.T) {
	load := func() *domain.GameData {
		t.Helper()
		gd, err := data.LoadDefault("speedrunners")
		if err != nil {
			t.Fatalf("load canonical speedrunners data: %v", err)
		}
		return gd
	}
	expectError := func(label string, cfg Config, want string) {
		t.Helper()
		if _, err := NewGame(cfg); err == nil || err.Error() != want {
			t.Errorf("%s: NewGame error %v, want %q", label, err, want)
		}
	}

	t.Run("block", func(t *testing.T) {
		gd := load()
		var block domain.Block
		if err := json.Unmarshal([]byte(precedenceBlockJSON), &block); err != nil {
			t.Fatalf("fixture block: %v", err)
		}
		var failing []string
		for _, v := range blockContentValidators {
			if v.Run(&block, gd, false) != nil {
				failing = append(failing, v.Name)
			}
		}
		if !slices.Equal(failing, []string{"ValidateControlledPlacement", "ValidateBlockDefenseSpaces"}) {
			t.Fatalf("fixture block must break exactly two validators, got %v", failing)
		}
		gd.Blocks = append(gd.Blocks, block)
		expectError("block", Config{Data: gd, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42},
			"controlled placement requires under-control timing, a known pawn, one matching space and physical control card")
	})

	t.Run("card", func(t *testing.T) {
		gd := load()
		var card *domain.ActionCard
		for i := range gd.Cards {
			if gd.Cards[i].ID == "dummy" {
				card = &gd.Cards[i]
			}
		}
		if card == nil || card.Attach == nil || card.Attach.EliminationPrevention == nil {
			t.Fatal("canonical dummy card with elimination prevention")
		}
		cfg := Config{Data: gd, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42}
		phaseEffects, preventionKind := card.Attach.PhaseEffects, card.Attach.EliminationPrevention.Kind
		card.Attach.EliminationPrevention.Kind = "unknown-handler"
		expectError("prevention alone", cfg, "unsupported elimination prevention handler")
		card.Attach.EliminationPrevention.Kind = preventionKind
		card.Attach.PhaseEffects = []domain.PhaseEffect{{Trigger: "never", Kind: "discard-self"}}
		expectError("phase effect alone", cfg, `unsupported phase trigger "never"`)
		card.Attach.EliminationPrevention.Kind = "unknown-handler"
		expectError("prevention and phase effect", cfg, "unsupported elimination prevention handler")
		card.Attach.PhaseEffects = phaseEffects
	})

	t.Run("mode and provisional content", func(t *testing.T) {
		gd := load()
		// Keep blocks the official Search whitelist accepts, so the official checks reach the player count.
		gd.Blocks = slices.DeleteFunc(gd.Blocks, func(b domain.Block) bool { return !SupportsSearchBlockEffect(&b) })
		// A printed pawn that is not accepted refuses the official mode; an unsourced pilot record would only be left out (ADR-0044).
		gd.Pawns = slices.Clone(gd.Pawns)
		gd.Pawns[slices.IndexFunc(gd.Pawns, func(p domain.Pawn) bool { return len(p.AssetRefs) > 0 })].Provisional = true
		expectError("player count alone", Config{Data: gd, AllowProvisional: true, PlayerNames: []string{"A"}, Seed: 42},
			`mode "speedrunners" supports 2-4 players, got 1`)
		expectError("provisional content alone", Config{Data: gd, PlayerNames: []string{"A", "B"}, Seed: 42},
			"official mode requires non-provisional content; use an explicit experimental profile or source-review fixture")
		expectError("mode and provisional content", Config{Data: gd, PlayerNames: []string{"A"}, Seed: 42},
			`mode "speedrunners" supports 2-4 players, got 1`)
	})
}
