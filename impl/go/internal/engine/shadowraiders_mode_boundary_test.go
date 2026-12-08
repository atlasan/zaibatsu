package engine

import (
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
)

// TestOutbreakModeLoadsButNewGameRejectsSetup: the pack loader recomposes Outbreak's play set
// ([speedrunners, shadowraiders]), so its content loads (the Speedrunners blocks plus the Guard threat), but the
// mode stays non-executable: NewGame rejects its first setup step until T-PLAY-002 transcribes Central Core 02 and
// the Outbreak markers. Loads the canonical data, whose manifest is v2 (T-DATA-036). Mirrors
// impl/ts/test/shadowraiders-mode-boundary.test.ts.
func TestOutbreakModeLoadsButNewGameRejectsSetup(t *testing.T) {
	gd, err := data.LoadMode("shadowraiders", "outbreak")
	if err != nil {
		t.Fatal(err)
	}
	if len(gd.Blocks) == 0 || len(gd.Threats) != 1 || gd.Threats[0].ID != "guard" || gd.Mode.ID != "outbreak" {
		t.Fatalf("outbreak loaded %d blocks, threats %v, mode %s", len(gd.Blocks), gd.Threats, gd.Mode.ID)
	}
	_, err = NewGame(Config{Data: gd, PlayerNames: []string{"Solo"}, Seed: 1, AllowProvisional: true})
	if want := `unsupported mode setup step "central-core-02"`; err == nil || err.Error() != want {
		t.Fatalf("NewGame(outbreak) = %v, want %q", err, want)
	}
}
