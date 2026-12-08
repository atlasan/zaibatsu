package data_test

import (
	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
	"github.com/zaibatsu/zaibatsu-go/internal/engine"
)

// init installs engine.NewGame for the constructor checks of golden/pack-loader-cases.json (addendum d10). The
// engine imports package data, so only this external test package can call it; TS calls newGame directly.
func init() {
	data.NewGameForLoaderCases = func(gd *domain.GameData, playerNames []string, seed uint64, allowProvisional bool) error {
		_, err := engine.NewGame(engine.Config{Data: gd, PlayerNames: playerNames, Seed: seed, AllowProvisional: allowProvisional})
		return err
	}
}
