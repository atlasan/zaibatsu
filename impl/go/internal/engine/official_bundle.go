package engine

import (
	"fmt"
	"slices"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// OfficialBundle composes the content of an official match (ADR-0044). Accepted records take part as they are. A
// provisional block, pawn or action card that cites no printed asset is experimental pilot content and stays out of
// the match. A provisional record that cites a printed asset, or any provisional control card, threat or mission,
// is printed content that is not yet accepted, so the official mode refuses to start rather than drop it.
// The caller's data is not changed. Mirror: officialBundle in impl/ts/src/engine/official-bundle.ts.
func OfficialBundle(gd *domain.GameData) (*domain.GameData, error) {
	refuse := fmt.Errorf("official mode requires non-provisional content; use an explicit experimental profile or source-review fixture")
	out := *gd
	pilot := func(provisional bool, refs []string) (bool, error) {
		if !provisional {
			return false, nil
		}
		if len(refs) > 0 {
			return false, refuse
		}
		return true, nil
	}
	var err error
	keep := func(provisional bool, refs []string) bool {
		drop, e := pilot(provisional, refs)
		if e != nil && err == nil {
			err = e
		}
		return drop
	}
	out.Blocks = slices.DeleteFunc(slices.Clone(gd.Blocks), func(b domain.Block) bool { return keep(b.Provisional, b.AssetRefs) })
	out.Pawns = slices.DeleteFunc(slices.Clone(gd.Pawns), func(p domain.Pawn) bool { return keep(p.Provisional, p.AssetRefs) })
	out.Cards = slices.DeleteFunc(slices.Clone(gd.Cards), func(c domain.ActionCard) bool { return keep(c.Provisional, c.AssetRefs) })
	if err != nil {
		return nil, err
	}
	for _, v := range gd.ControlCards {
		if v.Provisional {
			return nil, refuse
		}
	}
	for _, v := range gd.Threats {
		if v.Provisional {
			return nil, refuse
		}
	}
	for _, v := range gd.Missions {
		if v.Provisional {
			return nil, refuse
		}
	}
	return &out, nil
}
