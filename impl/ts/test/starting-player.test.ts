import {expect,test} from "bun:test";
import {newRng} from "../src/domain/rng.ts";
import {loadDefault} from "../src/data/index.ts";
import {newGame,rollStartingPlayer,snapshot,startingSeatOrder} from "../src/engine/index.ts";
// SR-SETUP-005 / ADR-0033. Mirrors impl/go/internal/engine/starting_player_test.go.
test("starting player: the highest roll starts and play passes left",()=>{
 expect(rollStartingPlayer(newRng(42),4)).toEqual({rounds:[[6,4,2,5]],start:0});
 expect(startingSeatOrder(["A","B","C","D"],2)).toEqual(["C","D","A","B"]);
});
test("starting player: players tied for the highest roll reroll among themselves",()=>{
 expect(rollStartingPlayer(newRng(1),4)).toEqual({rounds:[[2,2,2,1],[5,5,4,0],[1,4,0,0]],start:1});
});
test("starting player: newGame rolls the starting player before setup",()=>{
 const gd=loadDefault("speedrunners"),names=["A","B","C","D"];
 const s=newGame({data:gd,allowProvisional:true,playerNames:names,seed:1,rollStartingPlayer:true});
 expect(s.players.map(p=>p.name)).toEqual(["B","C","D","A"]);expect(s.players[0]!.id).toBe("p1");expect(s.currentPlayer).toBe(0);
 expect(s.startingRoll).toEqual({rounds:[[2,2,2,1],[5,5,4,0],[1,4,0,0]],start:1});
 expect(snapshot(s)).toContain('"eliminated":[],"startingRoll":{"rounds":[[2,2,2,1],[5,5,4,0],[1,4,0,0]],"start":1}');
 // The roll draws from the game RNG first, so the remaining setup matches a game whose RNG was advanced by it.
 const plain=newGame({data:gd,allowProvisional:true,playerNames:names,seed:1});
 expect(plain.startingRoll).toBeUndefined();expect(snapshot(plain)).not.toContain("startingRoll");expect(plain.players[0]!.name).toBe("A");
 expect(plain.deck).not.toEqual(s.deck);
});
// The printed setup (SR-SETUP-002/003/004/005) for every player count: marker allotment, the starting roll,
// seat-ordered opening hands, starters on the Core, and complete deck accounting.
test("starting player: official setup accounts for every component",()=>{
 const gd=loadDefault("speedrunners"),copies=gd.cards.reduce((n,c)=>n+Math.max(1,c.copies??1),0);
 for(const [n,markers] of [[2,10],[3,8],[4,6]] as const){
  const names=["A","B","C","D"].slice(0,n);
  const s=newGame({data:gd,allowProvisional:true,playerNames:names,seed:7,rollStartingPlayer:true});
  expect(s.players[0]!.name).toBe(names[s.startingRoll!.start]!);
  let dealt=0;
  s.players.forEach((p,i)=>{
   expect([p.controlMarkersTotal,p.controlMarkersPlaced]).toEqual([markers,0]);
   expect(p.hand.length).toBe([3,4,5,5][i]!);dealt+=p.hand.length;
   const pw=s.cybernet.pawnById(p.pawnId);expect([pw?.ownerId,pw?.coord.q,pw?.coord.r]).toEqual([p.id,0,0]);
  });
  expect(dealt+s.deck.length).toBe(copies);expect(s.discard).toEqual([]);
  expect(s.outOfGame!.length).toBe(4-n);
 }
});
