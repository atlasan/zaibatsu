// Mission cards attached to a pawn (Shadowraiders rulebook pp.14-19, ADR-0047): activation at the printed location,
// progress, completion and rewards. The typed rule is card data; this module holds one handler per objective kind.
// Mirror: impl/go/internal/engine/missions.go.
import {coordEqual,coordKey,type Coord} from "../domain/hex.ts";
import type {Attachment,PawnOnBoard} from "../domain/pawn_board.ts";
import {blockById,currentPlayer,pawnById,playerById,type AttackCredit,type GameData,type GameState,type MissionRule,type ThreatOnBoard} from "../domain/types.ts";
import type {Action,EngineEvent} from "./index.ts";
import type {OpContext} from "./ops-define.ts";
import type {SpaceRef} from "./movement.ts";
import {activeCargo,attachRules,targetHasClass,threatHasClass} from "./pawn-traits.ts";
import {attachedCard} from "./attached-card.ts";
import {eliminatePawn} from "./combat.ts";
import {loseCounters} from "./board-effects.ts";
import {completeMission} from "./completed-missions.ts";
import {placePawnUnderControl} from "./controlled-placement.ts";
import {discardPawnAttachment} from "./attachment-slots.ts";
import {applyBlockEffectForTrigger} from "./effects.ts";
import {controllerHandRevealed} from "./player-view.ts";
import {phaseAreaAttack} from "./op-attack-cybernet.ts";

type Carried={pawn:PawnOnBoard;att:Attachment;rule:MissionRule};

const missionRule=(gd:GameData,att:Attachment):MissionRule|undefined=>gd.cards.find(card=>card.id===att.cardId)?.mission;
function carried(gd:GameData,pawn:PawnOnBoard|undefined):Carried[] {
  return (pawn?.attachments??[]).flatMap(att=>{const rule=missionRule(gd,att);return rule?[{pawn:pawn!,att,rule}]:[];});
}
const markId=(att:Attachment):string=>`mark:${att.instanceId??""}`;
const liveAt=(s:GameState,coord:Coord):ThreatOnBoard[]=>(s.threats??[]).filter(t=>t.status!=="eliminated" && coordEqual(t.coord,coord));

/** Whether the pawn's block is the mission's printed location. */
function atLocation(s:GameState,gd:GameData,{pawn,rule}:Carried):boolean {
  const place=rule.location;
  if(!place) return false;
  if(place.block) return s.cybernet.at(pawn.coord)?.blockId===place.block;
  const others=s.cybernet.pawnsAt(pawn.coord).filter(p=>p.pawnId!==pawn.pawnId);
  if(place.rivalPawn) return others.some(p=>!!p.ownerId && p.ownerId!==pawn.ownerId);
  return liveAt(s,pawn.coord).some(t=>!t.id.startsWith("mark:") && threatHasClass(gd,t,place.withClass!)) || others.some(p=>targetHasClass(s,gd,p.pawnId,place.withClass!));
}

function dropMark(s:GameState,att:Attachment):void {
  if(s.threats?.some(t=>t.id===markId(att))) s.threats=s.threats.filter(t=>t.id!==markId(att));
}

/** Moves the card to its owner's completed missions, pays the reward and runs the card's follow-up attack (p.19). */
function finish(s:GameState,gd:GameData,{pawn,att,rule}:Carried,medals:number,events:EngineEvent[],playerId=pawn.ownerId):void {
  const owner=playerById(s,pawn.ownerId);
  pawn.attachments=pawn.attachments?.filter(other=>other!==att);
  if(owner) owner.bonusCounters+=att.bonusPaid??0;
  dropMark(s,att);
  completeMission(s,playerId,att.cardId,medals,events);
  if(s.winnerId) return;
  if(rule.reward?.pawnId) placeRewardPawn(s,gd,rule.reward.pawnId,playerId,events);
  if(rule.afterAttack && !s.winnerId) withAttackCredit(s,gd,{playerId,pawnIds:[pawn.pawnId]},()=>phaseAreaAttack(cardContext(s,gd,att.cardId,playerId,events),att.cardId,rule.afterAttack!.skulls,{...pawn.coord},false,["explosive"]));
}
const cardContext=(s:GameState,gd:GameData,cardId:string,actor:string,events:EngineEvent[]):OpContext=>({state:s,data:gd,surface:"attach-phase",trigger:"",sourceId:cardId,actor,events});

/** The reward pawn enters on its printed icon space, or the block's first open space when that one is taken. Without its block in the Cybernet, or once out of the game, it cannot. */
function placeRewardPawn(s:GameState,gd:GameData,pawnId:string,playerId:string,events:EngineEvent[]):void {
  const placed=s.cybernet.blocks.find(b=>blockById(gd,b.blockId)?.spaces?.some(sp=>sp.pawnId===pawnId));
  if(placed && !s.outOfGame?.includes(pawnId)) placePawnUnderControl(s,gd,placed.coord,playerId,pawnId,events,true);
}

/** Runs one attack with its attacker on record; the record stays while a prevention decision holds an elimination.
 *  Only a game with Mission cards needs the record. */
export function withAttackCredit<T>(s:GameState,gd:GameData,credit:AttackCredit,attack:()=>T):T {
  if(!gd.cards.some(card=>card.mission)) return attack();
  const previous=s.attackCredit;s.attackCredit=credit;
  const result=attack();
  if(!s.pendingEliminations?.length) {if(previous) s.attackCredit=previous;else delete s.attackCredit;}
  return result;
}

/** Starts a mission's first tag. Counter missions begin when attached; the others when the pawn reaches the location. */
function activate(s:GameState,mission:Carried,events:EngineEvent[]):void {
  const {pawn,att,rule}=mission;
  att.missionTag=1;att.missionVisited=[coordKey(pawn.coord)];
  events.push({type:"mission-activated",playerId:pawn.ownerId,pawnId:pawn.pawnId,cardId:att.cardId});
  if(rule.tags[0]!.kind==="mark") (s.threats??=[]).push({id:markId(att),threatId:att.cardId,coord:{...pawn.coord},spaceId:"",status:"inactive"});
}

/** Applies one finished movement action to the pawn's missions, before the threats it woke respond. */
export function missionMoved(s:GameState,gd:GameData,pawnId:string,from:SpaceRef,path:readonly SpaceRef[],events:EngineEvent[]):void {
  const pawn=s.cybernet.pawnById(pawnId);
  if(!s.rulesVersion || !pawn?.ownerId || !path.length) return;
  const entered=path.filter((step,i)=>!coordEqual(step.coord,(i?path[i-1]!:from).coord));
  const arrived=entered.some(step=>coordEqual(step.coord,pawn.coord));
  for(const mission of carried(gd,pawn)) {
    if(s.winnerId || !pawn.attachments?.includes(mission.att)) continue;
    const {att,rule}=mission,{objective}=rule;
    if(objective.kind==="traverse") {
      const keys=objective.unit==="blocks"?entered.map(step=>coordKey(step.coord)):path.map(step=>`${coordKey(step.coord)}:${step.spaceId}`);
      att.missionVisited=[...new Set([...att.missionVisited??[],...keys])];
      if(att.missionVisited.length>=objective.count!) finish(s,gd,mission,rule.reward!.medals!,events);
    } else if(!att.missionTag) {
      if(arrived && rule.tags.length && atLocation(s,gd,mission)) activate(s,mission,events);
    } else if(arrived && activeCargo(gd,att) && (objective.kind==="deliver" || !!rule.thenDeliver) && blockById(gd,s.cybernet.at(pawn.coord)?.blockId??"")?.isCentralCore) finish(s,gd,mission,rule.reward!.medals!,events);
  }
  settleMissions(s,gd,events);
}

/** Keeps marks in the block of their pawn, drops marks whose card left play and completes cleared locations. */
export function settleMissions(s:GameState,gd:GameData,events:EngineEvent[]):void {
  if(!s.rulesVersion || s.winnerId) return;
  if(s.threats?.some(t=>t.id.startsWith("mark:"))) {
    const holders=new Map(s.cybernet.pawns.flatMap(pawn=>(pawn.attachments??[]).map(att=>[markId(att),pawn] as const)));
    s.threats=s.threats.filter(t=>!t.id.startsWith("mark:") || holders.has(t.id));
    for(const t of s.threats) if(holders.has(t.id)) t.coord={...holders.get(t.id)!.coord};
    if(s.pendingThreats && !s.pendingAttack && !liveAt(s,s.pendingThreats.coord).some(t=>t.status==="active")) delete s.pendingThreats;
  }
  for(const pawn of [...s.cybernet.pawns]) for(const mission of carried(gd,pawn)) {
    const {att,rule}=mission,{objective}=rule;
    if(s.winnerId || !pawn.attachments?.includes(att) || !pawn.ownerId || !att.missionCount || !(objective.kind==="clear-threats" || objective.kind==="eliminate-mark" && objective.allThreats)) continue;
    if(att.missionVisited?.[0]===coordKey(pawn.coord) && !liveAt(s,pawn.coord).length) finish(s,gd,mission,rule.reward!.medals!,events);
  }
}

/** Credits the attacking pawns' missions with eliminated threats. A mark defeated without its pawn, or away from the
 *  printed block, is gone and the pawn must reach the location again. */
export function creditThreats(s:GameState,gd:GameData,attackerIds:readonly string[],killed:readonly ThreatOnBoard[],events:EngineEvent[]):void {
  if(!s.rulesVersion) return;
  for(const pawn of [...s.cybernet.pawns]) for(const mission of carried(gd,pawn)) for(const threat of killed) {
    const {att,rule}=mission,{objective}=rule,credited=attackerIds.includes(pawn.pawnId);
    if(s.winnerId || !pawn.attachments?.includes(att)) break;
    if(threat.id===markId(att)) {
      dropMark(s,att);
      if(!credited || att.missionVisited?.[0]!==coordKey(threat.coord)) {delete att.missionTag;delete att.missionVisited;continue;}
      att.missionCount=1;
      if(rule.thenDeliver) att.missionTag=2;
      else if(!objective.allThreats) finish(s,gd,mission,rule.reward!.medals!,events);
    } else if(credited && objective.kind==="clear-threats") {
      if(att.missionTag && att.missionVisited?.[0]===coordKey(threat.coord)) att.missionCount=(att.missionCount??0)+1;
    } else if(credited && objective.kind==="eliminate-count" && objective.class && threatHasClass(gd,threat,objective.class)) count(s,gd,mission,events);
  }
  settleMissions(s,gd,events);
}

/** Counts one elimination; the last tag completes the mission by itself. */
function count(s:GameState,gd:GameData,mission:Carried,events:EngineEvent[]):void {
  const {att,rule}=mission;
  att.missionCount=(att.missionCount??0)+1;att.missionTag=Math.min(rule.tags.length,att.missionCount+1);
  if(att.missionCount>=rule.objective.count!) finish(s,gd,mission,earnedMedals(mission),events);
}
const earnedMedals=({att,rule}:Carried):number=>rule.reward!.medalsByCount?.[(att.missionCount??0)-1]??rule.reward!.medals??0;

/** Called while the victim still has its cards: a hunted mission goes to the player who eliminated the pawn, and the
 *  attackers' missions count the pawn. */
export function creditElimination(s:GameState,gd:GameData,victim:PawnOnBoard,events:EngineEvent[]):void {
  const credit=s.attackCredit;
  if(!s.rulesVersion || !credit || !playerById(s,credit.playerId)) return;
  if(victim.ownerId && victim.ownerId!==credit.playerId) for(const mission of carried(gd,victim)) if(mission.rule.rewardToEliminator && !s.winnerId) finish(s,gd,mission,mission.rule.reward!.medals!,events,credit.playerId);
  const definition=pawnById(gd,victim.pawnId);
  for(const id of credit.pawnIds) for(const mission of carried(gd,s.cybernet.pawnById(id))) {
    if(s.winnerId || id===victim.pawnId || !mission.pawn.attachments?.includes(mission.att)) continue;
    const {objective}=mission.rule;
    if(objective.kind==="eliminate-count" && (objective.starterOf?!!definition?.isStarter && definition.expansion===objective.starterOf:!!objective.class && targetHasClass(s,gd,victim.pawnId,objective.class))) count(s,gd,mission,events);
    if(mission.rule.stealOnElimination) stealRandom(s,gd,victim,mission,events);
  }
}

function stealRandom(s:GameState,gd:GameData,victim:PawnOnBoard,{pawn,rule}:Carried,events:EngineEvent[]):void {
  const from=playerById(s,victim.ownerId),to=playerById(s,pawn.ownerId);
  for(let i=0;from && to && from!==to && i<rule.stealOnElimination! && from.hand.length;i++) {
    const cardId=from.hand.splice(s.rng.intn(from.hand.length),1)[0]!;to.hand.push(cardId);
    events.push({type:"card-stolen",playerId:to.id,pawnId:pawn.pawnId,element:"pawn",elementId:victim.pawnId,fromOwnerId:from.id,toOwnerId:to.id,cardId,...(controllerHandRevealed(s,gd,from.id)||controllerHandRevealed(s,gd,to.id)?{cardRevealed:true as const}:{})});
  }
}

/** Gaining control of the location with the active bot completes a bot mission (p.18). */
export function missionBlockControlled(s:GameState,gd:GameData,pawnId:string,coord:Coord,events:EngineEvent[]):void {
  for(const mission of carried(gd,s.cybernet.pawnById(pawnId))) if(!s.winnerId && mission.pawn.attachments?.includes(mission.att) && mission.rule.objective.kind==="control-block" && activeCargo(gd,mission.att) && s.cybernet.at(coord)?.blockId===mission.rule.location?.block) finish(s,gd,mission,mission.rule.reward!.medals!,events);
}

/** At the beginning of the controller's turn, survival missions count one full turn (The Running Man, Bodyguard). */
export function advanceSurvival(s:GameState,gd:GameData,events:EngineEvent[]):void {
  if(!s.rulesVersion) return;
  for(const pawn of s.cybernet.pawns.filter(p=>p.ownerId===currentPlayer(s).id)) for(const mission of carried(gd,pawn)) {
    const {att,rule}=mission;
    if(s.winnerId || !pawn.attachments?.includes(att) || rule.objective.kind!=="survive") continue;
    att.missionCount=(att.missionCount??0)+1;att.missionTag=Math.min(rule.tags.length,att.missionCount+1);
    if(att.missionCount>=rule.objective.turns!) finish(s,gd,mission,rule.reward!.medals!,events);
  }
}

/** The blocks and spaces of a traverse mission count within one turn only. */
export function clearTraversed(s:GameState,gd:GameData):void {
  for(const pawn of s.cybernet.pawns) for(const {att,rule} of carried(gd,pawn)) if(rule.objective.kind==="traverse") delete att.missionVisited;
}

/** The missions a player may complete now by choice: an early Terminator, Bribery's payment, Gangsta's Accelerator. */
export function completableMissions(s:GameState,gd:GameData,pawn:PawnOnBoard):Action[] {
  const out:Action[]=[],owner=playerById(s,pawn.ownerId);
  if(!s.rulesVersion || !owner) return out;
  for(const mission of carried(gd,pawn)) {
    const {att,rule}=mission,action:Action={type:"complete-mission",pawnId:pawn.pawnId,cardId:att.cardId};
    if(rule.objective.stopEarly && att.missionCount) out.push(action);
    if(rule.objective.kind==="pay-at-location" && atLocation(s,gd,mission) && owner.bonusCounters>=rule.objective.counters!) out.push(action);
    if(rule.alternative && atLocation(s,gd,mission)) for(const other of pawn.attachments??[]) if(other!==att && attachedCard(gd,other)?.class?.includes(rule.alternative.class)) out.push({...action,targetId:other.cardId});
  }
  return out;
}
export function completeByChoice(s:GameState,gd:GameData,a:Action,events:EngineEvent[]):void {
  const pawn=s.cybernet.pawnById(a.pawnId??"");
  if(!pawn || !completableMissions(s,gd,pawn).some(option=>option.cardId===a.cardId && option.targetId===a.targetId)) throw new Error("this mission cannot be completed now");
  const mission=carried(gd,pawn).find(m=>m.att.cardId===a.cardId)!;
  if(mission.rule.objective.kind==="pay-at-location") loseCounters(s,pawn.ownerId,mission.rule.objective.counters!);
  if(a.targetId) discardPawnAttachment(s,gd,pawn,pawn.attachments!.findIndex(att=>att.cardId===a.targetId),events);
  finish(s,gd,mission,mission.rule.objective.stopEarly?earnedMedals(mission):mission.rule.reward!.medals!,events);
}

/** Activated text: the pawn's own sacrifice attack (Bot-Bombs) or giving up an active cargo (Hot Potato, Shipper). */
export function activatedMissionCard(gd:GameData,pawn:PawnOnBoard,cardId:string):boolean {
  return carried(gd,pawn).some(({att,rule})=>att.cardId===cardId && !!rule.sacrifice && activeCargo(gd,att));
}
export function sacrificePawnAttack(s:GameState,gd:GameData,pawn:PawnOnBoard,playerId:string,events:EngineEvent[]):void {
  const definition=pawnById(gd,pawn.pawnId),attack=definition?.sacrificeAttack,coord={...pawn.coord};
  if(!attack) throw new Error(`pawn "${pawn.pawnId}" has no activated attack`);
  const ctx:OpContext={...cardContext(s,gd,pawn.pawnId,playerId,events)};
  eliminatePawn(s,pawn.pawnId,gd,"sacrifice",events);
  withAttackCredit(s,gd,{playerId,pawnIds:[]},()=>phaseAreaAttack(ctx,"",attack.skulls,coord,false,definition!.class));
}
export function sacrificeCargo(s:GameState,gd:GameData,pawn:PawnOnBoard,cardId:string,events:EngineEvent[]):void {
  const {att,rule}=carried(gd,pawn).find(m=>m.att.cardId===cardId)!,playerId=pawn.ownerId,coord={...pawn.coord},classes=attachedCard(gd,att)?.class??[];
  discardPawnAttachment(s,gd,pawn,pawn.attachments!.indexOf(att),events);
  if(rule.sacrifice!.kind==="activate-under-control") {applyBlockEffectForTrigger(s,gd,coord,"underControl",events,playerId);return;}
  withAttackCredit(s,gd,{playerId,pawnIds:[pawn.pawnId]},()=>phaseAreaAttack(cardContext(s,gd,cardId,playerId,events),cardId,rule.sacrifice!.skulls!,coord,false,classes));
}

/** Whether the player attaches a card of these classes without paying (Runner B). */
export function attachesFree(s:GameState,gd:GameData,playerId:string,classes:readonly string[]):boolean {
  return s.cybernet.pawns.some(pawn=>pawn.ownerId===playerId && attachRules(gd,pawn.attachments).some(rule=>rule.freeCostClasses?.some(name=>classes.includes(name))));
}
