// The automated rivals of the solitaire modes (Shadowraiders rulebook pp.26-38, 42, ADR-0048): Chaos and Outbreak.
// A rival acts after a player's turn from its own hand of action cards. Numbers and components are mode data; Chaos'
// four sections are threats in the Cybernet, so ordinary combat rules read them.
// Mirror: impl/go/internal/engine/rival.go.
import {coordEqual,neighbor,type Coord,type PlacedBlock} from "../domain/hex.ts";
import {blockById,playerById,type GameData,type GameState,type RivalRule} from "../domain/types.ts";
import {cloneGameState,restoreGameState,type EngineEvent} from "./index.ts";
import {phaseAreaAttack} from "./op-attack-cybernet.ts";
import {applyBlockEffectForTrigger} from "./effects.ts";
import {seedEventSpaces} from "./board-effects.ts";
import {defeats} from "./combat.ts";
import {draw} from "./deck.ts";
import {checkWin} from "./win.ts";

export const CHAOS="chaos";
/** The megacard section of a Chaos threat id, or "" for any other threat. */
export const chaosSection=(threatId:string):string=>threatId.startsWith("chaos:")?threatId.slice(6):"";
const sameCoord=(at:Coord)=>(other:Coord):boolean=>coordEqual(at,other);

/** The Core whose printed direction dice orient the Cybernet (p.9). */
export function diceCore(s:GameState,gd:GameData):PlacedBlock|undefined {
  return s.cybernet.blocks.find(placed=>blockById(gd,placed.blockId)?.directionDice?.length===6);
}
/** The direction a die points to, read from that Core. */
export function dieDirection(s:GameState,gd:GameData,die:number):number {
  const core=diceCore(s,gd);if(!core) throw new Error("a direction roll needs a Core with direction dice");
  return (blockById(gd,core.blockId)!.directionDice!.indexOf(die)+core.rotation)%6;
}

/** Puts the rival beside the Cybernet: its cards, its shuffled Black ICE tokens and, for Chaos, its pawn on the Core. */
export function setupRival(s:GameState,gd:GameData,rule:RivalRule):void {
  const hand:string[]=[];s.rival={kind:rule.kind,hand};
  if(rule.kind==="outbreak") s.rival.steps=rule.iceTokens.map(()=>0);
  else {
    const icePile=[...rule.iceTokens],coord={...diceCore(s,gd)!.coord};s.rng.shuffle(icePile);
    Object.assign(s.rival,{coord,markers:[],ice:[],icePile});
    for(const section of (gd.threats??[]).filter(t=>t.type==="chaos")) (s.threats??=[]).push({id:`chaos:${section.id.slice(6)}`,threatId:section.id,coord:{...coord},spaceId:"",status:"inactive"});
  }
  dealRival(s,rule);
}
function dealRival(s:GameState,rule:RivalRule):void {
  for(let i=0;i<rule.hand;i++) {const card=draw(s);if(card===undefined) break;s.rival!.hand.push(card);}
}

/** Whether the rival takes a turn after the player's: a captured Chaos has stopped (p.34). */
export const rivalPlays=(s:GameState):boolean=>!!s.rival && !s.rival.capturedBy;
/** Whether Chaos controls the block or face-down block at coord. */
export const rivalControls=(s:GameState,coord:Coord):boolean=>!!s.rival?.markers?.some(sameCoord(coord));

const idle=(s:GameState):boolean=>!s.pendingChoice && !s.pendingBlockSacrifices && !s.pendingBlockDiscards && !s.pendingEliminations?.length && !s.effectContinuations?.length;

/** Plays the rival's turn until it ends or a player's decision interrupts it. Returns whether the turn is over. */
export function continueRival(s:GameState,gd:GameData,events:EngineEvent[]):boolean {
  // A refused effect restores the whole state, so the rival is always read from it.
  const rule=gd.mode.rival!;
  if(rule.kind==="outbreak" && !s.winnerId) spreadOutbreak(s,gd,events);
  while(!s.winnerId && idle(s) && s.rival!.hand.length) {
    moveChaos(s,gd,events);
    const cardId=s.rival!.hand.shift()!;s.discard.push(cardId);
    events.push({type:"rival-card",element:"pawn",elementId:CHAOS,cardId});
    activateChaos(s,gd,cardId,events);
  }
  if(s.winnerId || !idle(s)) return false;
  dealRival(s,rule);
  const rival=s.rival!,token=rival.ice?.shift();
  if(token) {
    rival.icePile!.push(token.value);s.rng.shuffle(rival.icePile!);
    for(const t of s.threats??[]) if(chaosSection(t.id)===token.section) t.status="inactive";
    events.push({type:"black-ice-removed",element:"pawn",elementId:CHAOS,amount:token.value});
  }
  delete rival.acting;
  return true;
}

/** Chaos moves one block in a random direction and ignores spaces; outside the Cybernet it returns to the Core (p.30). */
function moveChaos(s:GameState,gd:GameData,events:EngineEvent[]):void {
  const rival=s.rival!;if(rival.ice!.some(t=>t.section==="d")) return;
  const at=neighbor(rival.coord!,dieDirection(s,gd,s.rng.intn(6)+1));
  rival.coord=s.cybernet.at(at) || s.cybernet.faceDownAt(at)?at:{...diceCore(s,gd)!.coord};
  for(const t of s.threats??[]) if(chaosSection(t.id)) t.coord={...rival.coord};
  events.push({type:"rival-moved",element:"pawn",elementId:CHAOS,coord:{...rival.coord}});
}

/** One printed ability of the card acts; a card that prints several takes one at random (SH-MODE-005). */
function activateChaos(s:GameState,gd:GameData,cardId:string,events:EngineEvent[]):void {
  const rival=s.rival!,rule=gd.mode.rival!,at=rival.coord!;
  const printed=(gd.cards.find(c=>c.id===cardId)?.activates??[]).filter(a=>["delete","icebreaker","reboot"].includes(a));
  if(!printed.length) return;
  const ability=printed.length===1?printed[0]!:printed[s.rng.intn(printed.length)]!;
  if(ability==="delete") {
    if(rival.ice!.some(t=>t.section==="c") || !s.cybernet.pawnsAt(at).some(p=>playerById(s,p.ownerId))) return;
    phaseAreaAttack({state:s,data:gd,surface:"attach-phase",trigger:"",sourceId:CHAOS,actor:"",events},"",rule.skulls!,{...at},true);
  } else if(ability==="icebreaker") chaosControls(s,gd,rule,events);
  else {
    // Reboot reactivates the block. An effect that cannot happen again, such as a pawn that already entered, does nothing.
    if(!s.cybernet.at(at)) return;
    const placed=seedEventSpaces(s,gd,[at]);if(placed) events.push({type:"threats-placed",amount:placed,element:"pawn",elementId:CHAOS});
    const backup=cloneGameState(s),reported=events.length;
    try {applyBlockEffectForTrigger(s,gd,{...at},"inCybernet",events);}
    catch {restoreGameState(s,backup);events.length=reported;}
  }
}

/** Removes the controller's marker and any additional markers from a block (SR-BOARD-027). */
function releaseBlock(s:GameState,placed:PlacedBlock|undefined,toOwnerId:string,events:EngineEvent[]):void {
  const owner=placed?.ownerId?playerById(s,placed.ownerId):undefined;if(!placed || !owner) return;
  owner.controlMarkersPlaced-=Math.min(owner.controlMarkersPlaced,1+(placed.extraMarkers??0));
  delete placed.extraMarkers;delete placed.ownerId;
  events.push({type:"control-changed",element:"block",elementId:`${placed.coord.q},${placed.coord.r}`,fromOwnerId:owner.id,toOwnerId});
}

/** Chaos controls its block, face down too, except a Core; the block's control effect stays unused (p.30). */
function chaosControls(s:GameState,gd:GameData,rule:RivalRule,events:EngineEvent[]):void {
  const rival=s.rival!,at={...rival.coord!},placed=s.cybernet.at(at);
  if(rivalControls(s,at) || placed && blockById(gd,placed.blockId)?.isCentralCore) return;
  releaseBlock(s,placed,CHAOS,events);
  rival.markers!.push(at);events.push({type:"rival-marker-placed",element:"pawn",elementId:CHAOS,coord:{...at}});
  if(rival.markers!.length>=rule.markers) s.winnerId=CHAOS;
}

/** One die per Icebreaker card moves the marker of its direction one block toward the Core (pp.37-38). */
function spreadOutbreak(s:GameState,gd:GameData,events:EngineEvent[]):void {
  const rival=s.rival!,rule=gd.mode.rival!,dice=rival.hand.filter(id=>gd.cards.find(c=>c.id===id)?.activates?.includes("icebreaker")).length;
  for(const cardId of rival.hand) events.push({type:"rival-card",element:"pawn",elementId:"outbreak",cardId});
  s.discard.push(...rival.hand);rival.hand.length=0;
  if(!dice) return;
  const roll=Array.from({length:dice},()=>s.rng.intn(6)+1);
  events.push({type:"roll",element:"pawn",elementId:"outbreak",roll});
  for(const die of roll) {
    const steps=++rival.steps![die-1]!,coord=outbreakCoord(s,gd,rule,die,steps);
    events.push({type:"rival-moved",element:"pawn",elementId:"outbreak",coord:{...coord}});
    if(steps>rule.arm!) {s.winnerId="outbreak";return;}
    releaseBlock(s,s.cybernet.at(coord),"outbreak",events);
  }
}
/** Where a marker stands after its steps; 0 steps is its Black ICE token at the edge. */
export function outbreakCoord(s:GameState,gd:GameData,rule:RivalRule,die:number,steps:number):Coord {
  const dir=dieDirection(s,gd,die);let at=diceCore(s,gd)!.coord;
  for(let i=0;i<rule.arm!+1-steps;i++) at=neighbor(at,dir);
  return {...at};
}

/** A player who gains a block drives the rival from it: Chaos' marker returns, an Outbreak marker starts over (p.38). */
export function rivalLosesBlock(s:GameState,gd:GameData,coord:Coord,events:EngineEvent[]):void {
  const rival=s.rival;if(!rival) return;
  if(rivalControls(s,coord)) {
    rival.markers=rival.markers!.filter(at=>!coordEqual(at,coord));
    events.push({type:"rival-marker-returned",element:"pawn",elementId:rival.kind,coord:{...coord}});
  }
  rival.steps?.forEach((steps,i)=>{
    if(!steps || !coordEqual(outbreakCoord(s,gd,gd.mode.rival!,i+1,steps),coord)) return;
    rival.steps![i]=0;events.push({type:"rival-marker-returned",element:"pawn",elementId:rival.kind,coord:{...coord}});
  });
}

/** A defeated section opens a random Black ICE value on the megacard (p.34). */
export function woundChaos(s:GameState,threatIds:readonly string[],events:EngineEvent[]):void {
  const rival=s.rival;
  for(const id of threatIds) {
    const section=chaosSection(id);if(!section || !rival?.ice) continue;
    const value=rival.icePile!.pop()!;
    rival.ice.push({section,value});rival.ice.sort((a,b)=>a.section<b.section?-1:1);
    events.push({type:"black-ice-placed",element:"pawn",elementId:CHAOS,amount:value});
  }
}
/** An area attack strikes every section of Chaos in its area; coord absent means the whole Cybernet (p.34). */
export function areaHitsChaos(s:GameState,gd:GameData,roll:number[],coord:Coord|undefined,events:EngineEvent[]):void {
  const hit=(s.threats??[]).filter(t=>chaosSection(t.id) && t.status!=="eliminated" && (!coord || coordEqual(t.coord,coord)) && defeats(roll,gd.threats!.find(d=>d.id===t.threatId)!.defense!));
  for(const t of hit) t.status="eliminated";
  woundChaos(s,hit.map(t=>t.id),events);
}

/** The ICE values a pawn in the block may break: those of the tokens on the megacard (p.34). */
export function chaosFaces(s:GameState,coord:Coord):number[] {
  const rival=s.rival;
  return rival?.kind===CHAOS && !rival.capturedBy && coordEqual(rival.coord!,coord)?rival.ice!.map(t=>t.value):[];
}
/** The player takes the megacard with one marker per printed medal; Chaos leaves the Cybernet. */
export function captureChaos(s:GameState,gd:GameData,playerId:string,events:EngineEvent[]):void {
  const rival=s.rival!,p=playerById(s,playerId)!;
  rival.capturedBy=playerId;rival.medals=Math.min(gd.mode.rival!.reward!,p.controlMarkersTotal-p.controlMarkersPlaced);
  p.controlMarkersPlaced+=rival.medals;
  s.threats=(s.threats??[]).filter(t=>!chaosSection(t.id));
  events.push({type:"rival-captured",playerId,element:"pawn",elementId:CHAOS,amount:rival.medals});
  checkWin(s);
}
