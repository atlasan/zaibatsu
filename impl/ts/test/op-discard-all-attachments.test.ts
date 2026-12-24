import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {runOpVectors} from "./ops-vectors.ts";
import {loadDefault} from "../src/data/index.ts";
import {advancePhase,newGame,snapshot} from "../src/engine/index.ts";
import {pullCard} from "./physical-card.ts";
// Zero-Day Attack (SR-CARD-022). Mirrors impl/go/internal/engine/op_discard_all_attachments_test.go.
test("op discard-all-attachments: catalog vectors",()=>{expect(runOpVectors("discard-all-attachments")).toEqual([]);});
// Player 1's pawn carries Zero-Day Attack and Phase-Loop; player 2's pawn carries Hyper; each paid one counter.
function zeroDay(){
 const gd=loadDefault("speedrunners"),s=newGame({allowProvisional:true,data:gd,playerNames:["A","B"],seed:42});
 for(const id of ["zero-day-attack","phase-loop","hyper-accelerator"])pullCard(s,id);
 const own=s.cybernet.pawnById(s.players[0]!.pawnId)!,other=s.cybernet.pawnById(s.players[1]!.pawnId)!;
 own.attachments=[{cardId:"zero-day-attack",slot:"add-on",bonusPaid:1},{cardId:"phase-loop",slot:"gadget",bonusPaid:1}];other.attachments=[{cardId:"hyper-accelerator",slot:"add-on",bonusPaid:1}];
 for(const p of s.players)p.bonusCounters=0;
 return {gd,s,own:own.pawnId,other:other.pawnId};
}
function evidence(){
 const f=zeroDay(),before=JSON.parse(snapshot(f.s)),r=advancePhase(f.s,f.gd);
 if(!r.accepted)throw new Error(r.error);
 return {before,after:JSON.parse(snapshot(f.s)),events:r.events};
}
test("op discard-all-attachments: Zero-Day Attack strips every pawn and refunds paid counters",()=>{
 const f=zeroDay();expect(f.gd.cards.find(c=>c.id==="zero-day-attack")).toMatchObject({type:"add-on",class:["hazard"],copies:1,movement:3,activates:["delete"],attach:{as:"pawn",slot:"add-on",cost:1,phaseEffects:[{trigger:"begin-turn",kind:"discard-all-attachments"}]},assetRefs:["sp-en-action-cards-p05-c02"]});
 expect(advancePhase(f.s,f.gd).accepted).toBe(true);
 expect(f.s.cybernet.pawns.flatMap(p=>p.attachments??[])).toEqual([]);
 expect(f.s.discard).toEqual(["zero-day-attack","phase-loop","hyper-accelerator"]);
 expect(f.s.players.map(p=>p.bonusCounters)).toEqual([2,1]);expect(f.s.phase).toBe("action");
});
test("op discard-all-attachments: shared golden evidence",()=>{
  const url=new URL("../../../golden/op-discard-all-attachments.json",import.meta.url),value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});
