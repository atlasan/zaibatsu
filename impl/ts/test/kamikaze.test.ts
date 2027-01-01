// Kamikaze sacrifice attack (SR-CARD-030, ADR-0030). Mirror: impl/go/internal/engine/kamikaze_test.go.
import {test,expect} from "bun:test";
import {newRng} from "../src/domain/rng.ts";
import {loadDefault} from "../src/data/index.ts";
import {applyActionWithEvents,newGame,cloneGameState} from "../src/engine/index.ts";
import {availableActions} from "../src/engine/options.ts";
import {pullCard} from "./physical-card.ts";

// Both starters share the Central Core in player 1's action phase; player 1's pawn carries Kamikaze.
function kamikaze(){
 const gd=loadDefault("speedrunners"),s=newGame({allowProvisional:true,data:gd,playerNames:["A","B"],seed:42});
 pullCard(s,"kamikaze");s.phase="action";
 const pawnId=s.players[0]!.pawnId;s.cybernet.pawnById(pawnId)!.attachments=[{cardId:"kamikaze",slot:"add-on"}];
 return {gd,s,pawnId,target:s.players[1]!.pawnId};
}

test("Kamikaze: bilingual record and its offered activation",()=>{
 const f=kamikaze(),card=f.gd.cards.find(c=>c.id==="kamikaze")!;
 expect(card).toEqual({id:"kamikaze",name:"Kamikaze",type:"add-on",class:["explosive"],copies:1,movement:3,activates:["delete"],attach:{as:"pawn",slot:"add-on",cost:1,sacrificeAttack:{skulls:2}},assetRefs:["sp-en-action-cards-p05-c07"],summary:card.summary});
 expect(availableActions(f.s,f.gd).map(o=>o.action).filter(a=>a.type==="activate-attachment")).toEqual([{type:"activate-attachment",pawnId:f.pawnId,cardId:"kamikaze"}]);
});

test("Kamikaze: sacrifices its pawn, then attacks each pawn left in the block",()=>{
 const f=kamikaze();f.s.rng=newRng(7); // pinned apart from the deck shuffle, so new cards do not move the roll
 const r=applyActionWithEvents(f.s,f.gd,{type:"activate-attachment",pawnId:f.pawnId,cardId:"kamikaze"});
 expect(r.accepted).toBe(true);
 expect(r.events.filter(e=>e.type==="roll"||e.type==="elimination")).toEqual([{type:"elimination",pawnId:f.pawnId},{type:"roll",playerId:"p1",cardId:"kamikaze",roll:[6,1]},{type:"elimination",pawnId:f.target}]);
 expect(f.s.discard).toContain("kamikaze");expect(f.s.cybernet.pawnById(f.pawnId)).toBeUndefined();expect(f.s.cybernet.pawnById(f.target)).toBeUndefined();
 const g=kamikaze(),bare=cloneGameState(g.s);bare.cybernet.pawnById(g.pawnId)!.attachments=[];
 expect(applyActionWithEvents(bare,g.gd,{type:"activate-attachment",pawnId:g.pawnId,cardId:"kamikaze"}).error).toContain("carries no activatable card");
 const other=cloneGameState(g.s);other.cybernet.pawnById(g.target)!.attachments=[{cardId:"kamikaze",slot:"add-on"}];other.cybernet.pawnById(g.pawnId)!.attachments=[];
 expect(applyActionWithEvents(other,g.gd,{type:"activate-attachment",pawnId:g.target,cardId:"kamikaze"}).accepted).toBe(false);
});
