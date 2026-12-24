import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {runOpVectors} from "./ops-vectors.ts";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import {advancePhase,applyActionWithEvents,cloneGameState,newGame,snapshot} from "../src/engine/index.ts";
import {preventionResponses} from "../src/engine/prevention.ts";
import {attackRoll,defeats} from "../src/engine/combat.ts";
import {defenseProfile} from "../src/engine/defense.ts";
import {pullCard} from "./physical-card.ts";
// Tsar Bomba (SR-CARD-023). Mirrors impl/go/internal/engine/op_attack_cybernet_test.go.
test("op attack-cybernet: catalog vectors",()=>{expect(runOpVectors("attack-cybernet")).toEqual([]);});
// Player 1's pawn carries Tsar Bomba (three counters paid). The seed is the first whose single three-skull roll,
// drawn when player 1's turn begins, defeats the pawn named by want.
function tsarBomba(want:(s:ReturnType<typeof newGame>)=>string,prepare:(s:ReturnType<typeof newGame>)=>void=()=>{}){
 const gd=loadDefault("speedrunners"),s=newGame({allowProvisional:true,data:gd,playerNames:["A","B"],seed:42});
 pullCard(s,"tsar-bomba");
 s.cybernet.pawnById(s.players[0]!.pawnId)!.attachments=[{cardId:"tsar-bomba",slot:"add-on",bonusPaid:3}];
 for(const p of s.players)p.bonusCounters=0;prepare(s);
 for(let seed=1;seed<500;seed++){
  const probe=cloneGameState(s);probe.rng=newRng(seed);const roll=attackRoll(probe.rng,3),target=probe.cybernet.pawnById(want(probe))!;
  if(defeats(roll,defenseProfile(probe,gd,target))){s.rng=newRng(seed);return {gd,s,roll};}
 }
 throw new Error("no seed");
}
function evidence(){
 const f=tsarBomba(s=>s.players[1]!.pawnId),before=JSON.parse(snapshot(f.s)),r=advancePhase(f.s,f.gd);
 if(!r.accepted)throw new Error(r.error);
 return {before,after:JSON.parse(snapshot(f.s)),events:r.events};
}
test("op attack-cybernet: Tsar Bomba discards itself, then one roll attacks every pawn",()=>{
 const f=tsarBomba(s=>s.players[1]!.pawnId);
 expect(f.gd.cards.find(c=>c.id==="tsar-bomba")).toMatchObject({type:"add-on",class:["explosive"],copies:1,movement:3,activates:["delete"],attach:{as:"pawn",slot:"add-on",cost:3,phaseEffects:[{trigger:"begin-turn",kind:"attack-cybernet",amount:3}]},assetRefs:["sp-en-action-cards-p05-c09"]});
 const defeated=f.s.cybernet.pawns.filter(p=>defeats(f.roll,defenseProfile(f.s,f.gd,p))).map(p=>p.pawnId),all=f.s.cybernet.pawns.map(p=>p.pawnId);
 const r=advancePhase(f.s,f.gd);expect(r.accepted).toBe(true);
 expect(r.events.find(e=>e.type==="roll")).toMatchObject({playerId:"p1",cardId:"tsar-bomba",roll:f.roll});
 expect(r.events.filter(e=>e.type==="elimination").map(e=>e.pawnId)).toEqual(defeated);
 expect(f.s.cybernet.pawns.map(p=>p.pawnId)).toEqual(all.filter(id=>!defeated.includes(id)));
 expect(f.s.discard[0]).toBe("tsar-bomba");expect(f.s.players[0]!.bonusCounters).toBe(3);expect(f.s.phase).toBe("action");
});
// ADR-0034. Mirror: TestOpAttackCybernetProtectedCasualtyDecides.
test("op attack-cybernet: the protected casualty decides, pausing the phase until answered",()=>{
 const f=tsarBomba(s=>s.players[1]!.pawnId,s=>{pullCard(s,"dummy");s.cybernet.pawnById(s.players[1]!.pawnId)!.attachments=[{cardId:"dummy",slot:"add-on"}];});
 const protectedPawn=f.s.players[1]!.pawnId,r=advancePhase(f.s,f.gd);
 expect(r.accepted).toBe(true);expect(f.s.pendingChoice).toMatchObject({kind:"prevent-elimination",pawnId:protectedPawn});expect(f.s.phase).toBe("beginning");
 const prevent=preventionResponses(f.s,f.gd)[0]!;expect(prevent.optionId).toBe("prevent");
 expect(applyActionWithEvents(f.s,f.gd,prevent).accepted).toBe(true);
 expect(f.s.cybernet.pawnById(protectedPawn)).toBeDefined();expect(f.s.discard).toContain("dummy");expect(f.s.phase).toBe("action");
});
test("op attack-cybernet: shared golden evidence",()=>{
  const url=new URL("../../../golden/op-attack-cybernet.json",import.meta.url),value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});
