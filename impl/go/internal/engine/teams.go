package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// shareTeamMarkers keeps the shared control markers of a team mode (Cyber-Revolution, Shadowraiders rulebook p.42,
// SH-MODE-007): a team has one supply, so each member's total is what the teammates left.
// Mirror: impl/ts/src/engine/teams.ts.
func shareTeamMarkers(s *domain.GameState, gd *domain.GameData) {
	if !gd.Mode.Teams {
		return
	}
	supply := ControlMarkersFor(gd.Mode, len(s.Players))
	for _, p := range s.Players {
		placed := 0
		for _, mate := range s.Players {
			if mate != p && mate.Team == p.Team {
				placed += mate.ControlMarkersPlaced
			}
		}
		p.ControlMarkersTotal = supply - placed
	}
	checkWin(s)
}
