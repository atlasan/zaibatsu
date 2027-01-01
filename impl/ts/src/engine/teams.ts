// Shared control markers of a team mode (Cyber-Revolution, Shadowraiders rulebook p.42, SH-MODE-007): a team has one
// supply, so each member's total is what the teammates left. Mirror: impl/go/internal/engine/teams.go.
import {controlMarkersFor,type GameData,type GameState,type Player} from "../domain/types.ts";
import {checkWin} from "./win.ts";

/** Takes markers back to their supply. A team's supply is shared, so its other members can place them at once. */
export function returnMarkers(s:GameState,p:Player,amount:number):void {
  const returned=Math.min(p.controlMarkersPlaced,amount);
  p.controlMarkersPlaced-=returned;
  if(p.team) for(const mate of s.players) if(mate!==p && mate.team===p.team) mate.controlMarkersTotal+=returned;
}

export function shareTeamMarkers(s:GameState,gd:GameData):void {
  if(!gd.mode.teams) return;
  const supply=controlMarkersFor(gd.mode,s.players.length);
  for(const p of s.players) p.controlMarkersTotal=supply-s.players.filter(mate=>mate!==p && mate.team===p.team).reduce((sum,mate)=>sum+mate.controlMarkersPlaced,0);
  checkWin(s);
}
