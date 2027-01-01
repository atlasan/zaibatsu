// Shared control markers of a team mode (Cyber-Revolution, Shadowraiders rulebook p.42, SH-MODE-007): a team has one
// supply, so each member's total is what the teammates left. Mirror: impl/go/internal/engine/teams.go.
import {controlMarkersFor,type GameData,type GameState} from "../domain/types.ts";
import {checkWin} from "./win.ts";

export function shareTeamMarkers(s:GameState,gd:GameData):void {
  if(!gd.mode.teams) return;
  const supply=controlMarkersFor(gd.mode,s.players.length);
  for(const p of s.players) p.controlMarkersTotal=supply-s.players.filter(mate=>mate!==p && mate.team===p.team).reduce((sum,mate)=>sum+mate.controlMarkersPlaced,0);
  checkWin(s);
}
