import {expect,test} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {applyActionWithEvents,newGame,snapshot,type EngineEvent} from "../src/engine/index.ts";
import {discardPawnAttachment} from "../src/engine/attachment-slots.ts";
import {bonusCounterPool} from "../src/engine/bonus-pool.ts";
import {setPawnControl} from "../src/engine/control.ts";
import {reconcileControlledBonus} from "../src/engine/controlled-bonus.ts";
// SR-CARD-006 / ADR-0036. Mirrors impl/go/internal/engine/simstim_test.go.

// The source-foundation fixture (impl/ts/test/source-foundation.test.ts).
function sourceGame() {
  const gd = loadDefault("speedrunners");
  const s = newGame({allowProvisional:true,data: gd, playerNames: ["A", "B"], seed: 5 });
  s.phase = "action";
  s.players[0]!.pawnId="speedrunner-blue";s.players[0]!.color="blue";
  s.players[1]!.pawnId="speedrunner-green";s.players[1]!.color="green";
  s.cybernet.pawns = [{pawnId:"speedrunner-blue",ownerId:"p1",coord:{q:0,r:0},spaceId:"a"},{pawnId:"speedrunner-green",ownerId:"p2",coord:{q:-1,r:0},spaceId:"a"}];
  s.outOfGame=["speedrunner-pink","speedrunner-orange"];
  s.reserve=gd.pawns.filter(pawn=>!s.cybernet.pawnById(pawn.id) && !s.outOfGame!.includes(pawn.id)).map(pawn=>pawn.id);
  s.controlCards=gd.controlCards!.map(card=>({cardId:card.id,subject:{...card.subject},ownerId:card.subject.id==="speedrunner-blue"?"p1":card.subject.id==="speedrunner-green"?"p2":"",zone:["speedrunner-blue","speedrunner-green"].includes(card.subject.id)?"control" as const:card.isStarter?"out-of-game" as const:"common" as const}));
  // Explicit synthetic board: tests rule semantics, not unreviewed block geometry.
  gd.blocks.push({ id: "source-test-board", name: "Synthetic rule board", expansion: "speedrunners", iceValue: "high", iceFaces: [6], edges: [true,true,true,true,true,true], boundarySpaces: Array.from({length:6}, () => ["a"]), spaces: [{id:"a",type:"special",capacity:"unlimited",direction:0,neighbors:["b"]},{id:"b",type:"special",capacity:"unlimited",neighbors:["a","c"]},{id:"c",type:"special",capacity:"unlimited",neighbors:["b"]}] });
  s.cybernet.blocks = [{blockId:"source-test-board",rotation:0,coord:{q:0,r:0}}, {blockId:"source-test-board",rotation:0,coord:{q:-1,r:0}}];
  return { gd, s };
}

const count=(events:EngineEvent[],type:string,playerId:string)=>events.filter(e=>e.type===type && e.playerId===playerId && e.cardId==="simstim-record").length;

test("Simstim: holds one counter while controlled",()=>{
  const {gd,s}=sourceGame();s.players[0]!.hand=["simstim-record"];
  const result=applyActionWithEvents(s,gd,{type:"attach-pawn",cardId:"simstim-record",targetId:"speedrunner-blue"});
  expect(result.accepted).toBe(true);expect(s.players[0]!.bonusCounters).toBe(1);expect(count(result.events,"bonus-awarded","p1")).toBe(1);
  expect(snapshot(s)).toContain('"controlledBonusGrants":[{"instanceId":"attachment-1","cardId":"simstim-record","playerId":"p1"}]');
  // A later transition with the same controller grants nothing more.
  let events:EngineEvent[]=[];reconcileControlledBonus(s,gd,events);expect(events).toEqual([]);expect(s.players[0]!.bonusCounters).toBe(1);
  // Control of the pawn, and with it the card, passes to p2: p1 returns the counter and p2 takes one.
  setPawnControl(s,"speedrunner-blue","p2");
  events=[];reconcileControlledBonus(s,gd,events);
  expect([s.players[0]!.bonusCounters,s.players[1]!.bonusCounters]).toEqual([0,1]);
  expect([count(events,"bonus-withdrawn","p1"),count(events,"bonus-awarded","p2")]).toEqual([1,1]);
  // p2 spends the counter; losing the card then returns nothing and undoes no paid cost.
  s.players[1]!.bonusCounters=0;
  discardPawnAttachment(s,gd,s.cybernet.pawnById("speedrunner-blue")!,0);
  events=[];reconcileControlledBonus(s,gd,events);
  expect(events).toEqual([]);expect(s.players[1]!.bonusCounters).toBe(0);expect(s.controlledBonusGrants).toBeUndefined();expect(snapshot(s)).not.toContain("controlledBonusGrants");
  expect(()=>bonusCounterPool(s)).not.toThrow();
});

test("Simstim: waits for an empty reserve",()=>{
  const {gd,s}=sourceGame();s.players[0]!.hand=["simstim-record"];
  s.players[1]!.bonusCounters+=bonusCounterPool(s)!.reserve; // the reserve is empty
  expect(applyActionWithEvents(s,gd,{type:"attach-pawn",cardId:"simstim-record",targetId:"speedrunner-blue"}).accepted).toBe(true);
  expect(s.players[0]!.bonusCounters).toBe(0);expect(s.controlledBonusGrants).toBeUndefined();
  s.players[1]!.bonusCounters--; // one counter returns to the reserve
  const events:EngineEvent[]=[];reconcileControlledBonus(s,gd,events);
  expect(s.players[0]!.bonusCounters).toBe(1);expect(count(events,"bonus-awarded","p1")).toBe(1);
});

test("Simstim: printed and source-backed record",()=>{
  const card=loadDefault("speedrunners").cards.find(c=>c.id==="simstim-record")!;
  expect(card.provisional).toBeUndefined();expect(card.attach).toMatchObject({slot:"add-on",removes:["move"],controlledBonus:1});
});
