package engine

import "github.com/zaibatsu/zaibatsu-go/internal/domain"

// returnMarkers takes markers back to their supply. A team's supply is shared, so its other members can place them at
// once.
func returnMarkers(s *domain.GameState, p *domain.Player, amount int) {
	returned := min(p.ControlMarkersPlaced, amount)
	p.ControlMarkersPlaced -= returned
	if p.Team == "" {
		return
	}
	for _, mate := range s.Players {
		if mate != p && mate.Team == p.Team {
			mate.ControlMarkersTotal += returned
		}
	}
}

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
