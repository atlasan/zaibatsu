import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {runOpVectors} from "./ops-vectors.ts";
import {loadDefault} from "../src/data/index.ts";
import {advancePhase,newGame,snapshot} from "../src/engine/index.ts";
import {pullCard} from "./physical-card.ts";
// Financial Crisis (SR-CARD-022). Mirrors impl/go/internal/engine/op_discard_all_hands_test.go.
test("op discard-all-hands: catalog vectors",()=>{expect(runOpVectors("discard-all-hands")).toEqual([]);});
// Player 1's pawn carries Financial Crisis; both hands hold known cards when player 1's turn begins.
export function financialCrisis(){
 const gd=loadDefault("speedrunners"),s=newGame({allowProvisional:true,data:gd,playerNames:["A","B"],seed:42});
 for(const p of s.players){s.deck.push(...p.hand);p.hand=[];}
 const take=(i:number,id:string)=>{const k=s.deck.indexOf(id);if(k<0)throw new Error(id);s.deck.splice(k,1);s.players[i]!.hand.push(id);};
 take(0,"dj");take(0,"move-1");take(1,"move-2");pullCard(s,"financial-crisis");
 const pawn=s.cybernet.pawnById(s.players[0]!.pawnId)!;pawn.attachments=[{cardId:"financial-crisis",slot:"add-on"}];
 return {gd,s,pawnId:pawn.pawnId};
}
function evidence(){
 const f=financialCrisis(),before=JSON.parse(snapshot(f.s)),r=advancePhase(f.s,f.gd);
 if(!r.accepted)throw new Error(r.error);
 return {before,after:JSON.parse(snapshot(f.s)),events:r.events};
}
test("op discard-all-hands: Financial Crisis discards itself, then every hand, at the beginning of the turn",()=>{
 const f=financialCrisis();expect(f.gd.cards.find(c=>c.id==="financial-crisis")).toMatchObject({type:"add-on",class:["hazard"],copies:1,movement:3,activates:["delete"],attach:{as:"pawn",slot:"add-on",phaseEffects:[{trigger:"begin-turn",kind:"discard-all-hands"}]},assetRefs:["sp-en-action-cards-p05-c01"]});expect(f.gd.cards.find(c=>c.id==="financial-crisis")!.attach!.cost).toBeUndefined();
 expect(advancePhase(f.s,f.gd).accepted).toBe(true);
 expect(f.s.cybernet.pawnById(f.pawnId)!.attachments).toEqual([]);expect(f.s.players.map(p=>p.hand)).toEqual([[],[]]);
 expect(f.s.discard).toEqual(["financial-crisis","dj","move-1","move-2"]);expect(f.s.phase).toBe("action");
});
test("op discard-all-hands: shared golden evidence",()=>{
  const url=new URL("../../../golden/op-discard-all-hands.json",import.meta.url),value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});
