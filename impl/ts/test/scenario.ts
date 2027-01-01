// Shared rule scenarios (ADR-0047): one JSON file holds the arranged position, the actions, what each scenario must
// show and the recorded result. Both mirrors arrange and play it the same way, so a scenario is evidence for both.
// UPDATE_GOLDEN=1 records the results. Mirror: impl/go/internal/engine/scenario_test.go.
import {readFileSync,writeFileSync} from "node:fs";
import {loadDefault,loadMode} from "../src/data/index.ts";
import type {GameData,GameState} from "../src/domain/types.ts";
import type {Coord} from "../src/domain/hex.ts";
import type {Attachment} from "../src/domain/pawn_board.ts";
import {newRng} from "../src/domain/rng.ts";
import {advancePhase,applyActionWithEvents,deployThreats,newGame,snapshot,type Action} from "../src/engine/index.ts";
import {availableActions} from "../src/engine/options.ts";
import {setPawnControl} from "../src/engine/control.ts";
import {settleMissions} from "../src/engine/missions.ts";
import {shareTeamMarkers} from "../src/engine/teams.ts";

interface Arrange {
  blocks?:Array<{id:string;q:number;r:number;rotation?:number;owner?:string}>;
  pawns?:Array<{id:string;owner?:string;q?:number;r?:number;space?:string;attach?:Attachment[]}>;
  hands?:Record<string,string[]>;counters?:Record<string,number>;markers?:Record<string,number>;
  /** Threat tokens on top of the pile, first drawn first. */
  tokens?:string[];
  /** Block ids on top of the block pile, first drawn first. */
  pile?:string[];
  controlCards?:Record<string,string>;completed?:Array<{cardId:string;ownerId:string;markers:number}>;
  eliminated?:string[];/** Drone and event spaces without their threat, as "q,r:space". */cleared?:string[];phase?:GameState["phase"];
  /** Face-down blocks by place, taken from the pile. */
  faceDown?:Array<{id:string;q:number;r:number}>;
  /** The rival's hand and place, the blocks it controls, its Black ICE tokens and the Outbreak steps. */
  rival?:{hand?:string[];coord?:Coord;markers?:Coord[];ice?:Array<{section:string;value:number}>;steps?:number[]};
}
interface Step {action?:Action;advance?:true;/** Answers the open choice with its first response. */first?:true;/** The next dice, in order. */dice?:number[];/** Part of the refusal. */error?:string;}
export interface Scenario {name:string;pack?:string;mode?:string;players?:number;seed?:number;opening?:true;arrange?:Arrange;steps:Step[];expect:Record<string,unknown>;result?:unknown;}

const take=(from:string[],id:string)=>{const at=from.indexOf(id);if(at<0)return false;from.splice(at,1);return true;};
function takeCard(s:GameState,id:string):void {
  if(!take(s.deck,id) && !s.players.some(p=>take(p.hand,id)))throw new Error(`scenario card ${id} is not available`);
}
function arrange(s:GameState,gd:GameData,a:Arrange):void {
  s.phase=a.phase??"action";
  for(const p of s.players){s.deck.unshift(...p.hand);p.hand=[];}
  for(const b of a.blocks??[]) {
    if(!take(s.blockPile,b.id))throw new Error(`scenario block ${b.id} is not in the pile`);
    s.cybernet.blocks.push({blockId:b.id,rotation:b.rotation??0,coord:{q:b.q,r:b.r},...(b.owner?{ownerId:b.owner}:{})});
    if(b.owner)s.players.find(p=>p.id===b.owner)!.controlMarkersPlaced++;
  }
  for(const p of a.pawns??[]) {
    const id=p.id.startsWith("$")?s.players.find(player=>player.id===p.id.slice(1))!.pawnId:p.id;
    let pawn=s.cybernet.pawnById(id);
    if(!pawn) {
      s.reserve=s.reserve!.filter(other=>other!==id);
      pawn={pawnId:id,ownerId:p.owner??"",coord:{q:p.q??0,r:p.r??0},spaceId:p.space??"core"};s.cybernet.placePawn(pawn);setPawnControl(s,id,p.owner??"");
    }
    if(p.q!==undefined)pawn.coord={q:p.q,r:p.r!};if(p.space)pawn.spaceId=p.space;
    for(const att of p.attach??[]) {
      const {slot,...rest}=att;
      takeCard(s,att.cardId);s.attachmentSerial=(s.attachmentSerial??0)+1;
      (pawn.attachments??=[]).push({...rest,slot:slot??gd.cards.find(c=>c.id===att.cardId)!.attach!.slot,bonusPaid:att.bonusPaid??0,instanceId:`scenario-${s.attachmentSerial}`});
    }
  }
  for(const [id,cards] of Object.entries(a.hands??{}))for(const card of cards){takeCard(s,card);s.players.find(p=>p.id===id)!.hand.push(card);}
  for(const p of s.players){p.bonusCounters=a.counters?.[p.id]??0;p.controlMarkersPlaced+=a.markers?.[p.id]??0;}
  for(const [id,owner] of Object.entries(a.controlCards??{})){const card=s.controlCards!.find(c=>c.cardId===id)!;card.ownerId=owner;card.zone="control";}
  if(a.completed)s.completedMissions=a.completed.map(m=>{takeCard(s,m.cardId);s.players.find(p=>p.id===m.ownerId)!.controlMarkersPlaced+=m.markers;return {...m};});
  for(const id of a.eliminated??[]){s.cybernet.removePawn(id.startsWith("$")?s.players.find(p=>p.id===id.slice(1))!.pawnId:id);s.eliminated.push(id.startsWith("$")?s.players.find(p=>p.id===id.slice(1))!.pawnId:id);}
  for(const id of [...a.tokens??[]].reverse()){if(!take(s.threatPile!,id))throw new Error(`scenario token ${id} is not in the pile`);s.threatPile!.push(id);}
  for(const b of a.blocks??[])deployThreats(s,gd,{q:b.q,r:b.r});
  for(const key of a.cleared??[]){s.threats=s.threats!.filter(t=>`${t.coord.q},${t.coord.r}:${t.spaceId}`!==key);(s.clearedEvents??=[]).push(key);}
  for(const id of [...a.pile??[]].reverse()){if(!take(s.blockPile,id))throw new Error(`scenario block ${id} is not in the pile`);s.blockPile.push(id);}
}
function arrangeRival(s:GameState,a:Arrange):void {
  for(const {id,q,r} of a.faceDown??[]) {if(!take(s.blockPile,id))throw new Error(`scenario block ${id} is not in the pile`);s.cybernet.faceDown.push({blockId:id,coord:{q,r}});}
  const rival=s.rival,want=structuredClone(a.rival);if(!rival || !want)return;
  if(want.hand){s.deck.unshift(...rival.hand);rival.hand=[];for(const card of want.hand){takeCard(s,card);rival.hand.push(card);}}
  if(want.coord){rival.coord=want.coord;for(const t of s.threats??[])if(t.id.startsWith("chaos:"))t.coord={...want.coord};}
  if(want.markers)rival.markers=want.markers;
  if(want.steps)rival.steps=want.steps;
  for(const token of want.ice??[]) {
    rival.icePile=rival.icePile!.filter(value=>value!==token.value);rival.ice!.push(token);
    s.threats!.find(t=>t.id===`chaos:${token.section}`)!.status="eliminated";
  }
}
/** Reseeds the match with the first seed whose next dice are the wanted ones. */
function setDice(s:GameState,dice:readonly number[]):void {
  for(let seed=1;seed<200000;seed++){const rng=newRng(seed);if(dice.every(die=>rng.intn(6)+1===die)){s.rng=newRng(seed);return;}}
  throw new Error("no seed rolls the scenario dice");
}
/** "$p1" names a player's starting pawn and "$" the open choice. */
function resolve(s:GameState,value:unknown):unknown {
  if(typeof value==="string" && value.startsWith("$"))return value==="$"?s.pendingChoice?.id:s.players.find(p=>p.id===value.slice(1))?.pawnId??value;
  if(Array.isArray(value))return value.map(v=>resolve(s,v));
  if(value && typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,resolve(s,v)]));
  return value;
}
/** A dotted path into the snapshot. "[key=value]" picks a list entry and "length" counts. */
export function pathValue(root:unknown,path:string):unknown {
  let at=root as any;
  for(const part of path.match(/\[[^\]]+\]|[^.[]+/g)??[]) {
    if(at===undefined || at===null)return undefined;
    if(part.startsWith("[")){const [key,want]=part.slice(1,-1).split("=");at=(at as any[]).find(entry=>String(entry[key!])===want);}
    else if(part==="length")return Array.isArray(at)?at.length:undefined;
    else at=at[part];
  }
  return at;
}

export function playScenario(sc:Scenario):{state:GameState;gd:GameData;problems:string[];result:unknown} {
  const pack=sc.pack??"shadowraiders",gd=sc.mode?loadMode(pack,sc.mode):loadDefault(pack);
  if(!sc.opening)gd.mode={...gd.mode,setup:[]};
  const s=newGame({data:gd,allowProvisional:true,playerNames:Array.from({length:sc.players??2},(_,i)=>`P${i+1}`),seed:sc.seed??1}),problems:string[]=[],events:unknown[]=[];
  if(sc.arrange){arrange(s,gd,sc.arrange);arrangeRival(s,sc.arrange);shareTeamMarkers(s,gd);settleMissions(s,gd,[]);}
  sc.steps.forEach((step,i)=>{
    if(step.dice)setDice(s,step.dice);
    if(!step.action && !step.advance && !step.first)return;
    const r=step.advance?advancePhase(s,gd):applyActionWithEvents(s,gd,step.first?availableActions(s,gd)[0]!.responses![0]!:resolve(s,step.action) as Action);
    if(step.error?(r.accepted || !r.error?.includes(step.error)):!r.accepted)problems.push(`step ${i}: ${r.accepted?"accepted":r.error}`);
    events.push(r.accepted?r.events:{error:r.error});
  });
  const after=JSON.parse(snapshot(s));
  for(const [path,want] of Object.entries(sc.expect)) {
    const got=pathValue(after,path.replace(/\$(p\d)/g,(_,id)=>s.players.find(p=>p.id===id)!.pawnId))??null,wanted=resolve(s,want);
    if(JSON.stringify(got)!==JSON.stringify(wanted))problems.push(`${path}: got ${JSON.stringify(got)}, want ${JSON.stringify(wanted)}`);
  }
  return {state:s,gd,problems,result:JSON.parse(JSON.stringify({events,after}))};
}

/** Plays the scenarios of golden/<file> and returns every problem; UPDATE_GOLDEN=1 records the results. */
export function runScenarios(file:string,only?:(name:string)=>boolean):string[] {
  const url=new URL(`../../../golden/${file}`,import.meta.url),data=JSON.parse(readFileSync(url,"utf8")) as {scenarios:Scenario[]},problems:string[]=[];
  let update=false;
  for(const sc of data.scenarios) {
    if(only && !only(sc.name))continue;
    try {
      const played=playScenario(sc);problems.push(...played.problems.map(p=>`${sc.name}: ${p}`));
      if(process.env.UPDATE_GOLDEN==="1"){sc.result=played.result;update=true;}
      else if(!Bun.deepEquals(sc.result,played.result))problems.push(`${sc.name}: the result differs from the golden`);
    } catch(error) {problems.push(`${sc.name}: ${(error as Error).message}`);}
  }
  if(update)writeFileSync(url,`{\n "scenarios": [\n${data.scenarios.map(sc=>"  "+JSON.stringify(sc)).join(",\n")}\n ]\n}\n`);
  return problems;
}
