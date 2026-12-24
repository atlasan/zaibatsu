import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {runOpVectors} from "./ops-vectors.ts";
import {pullCard} from "./physical-card.ts";
import {loadDefault} from "../src/data/index.ts";
import {advancePhase,newGame,snapshot} from "../src/engine/index.ts";
import {effectiveDefenseDice} from "../src/engine/attach.ts";
import {deleteAbility} from "../src/engine/combat.ts";
import {deleteActivationOptions} from "../src/engine/delete-profile.ts";
// Berserker (SR-CARD-026). Mirrors impl/go/internal/engine/op_sacrifice_attached_pawn_test.go.
test("op sacrifice-attached-pawn: catalog vectors",()=>{expect(runOpVectors("sacrifice-attached-pawn")).toEqual([]);});
// Player 1's pawn wears Berserker (three counters paid) on the Core beside player 2's pawn.
function berserker(){
 const gd=loadDefault("speedrunners"),s=newGame({allowProvisional:true,data:gd,playerNames:["A","B"],seed:42});
 pullCard(s,"berserker");
 const pawnId=s.players[0]!.pawnId;s.cybernet.pawnById(pawnId)!.attachments=[{cardId:"berserker",slot:"armor",bonusPaid:3}];
 for(const p of s.players)p.bonusCounters=0;
 return {gd,s,pawnId,target:s.players[1]!.pawnId};
}
function evidence(){
 const f=berserker(),before=JSON.parse(snapshot(f.s)),r=advancePhase(f.s,f.gd);
 if(!r.accepted)throw new Error(r.error);
 return {before,after:JSON.parse(snapshot(f.s)),events:r.events};
}
test("op sacrifice-attached-pawn: Berserker record and its free three-skull Delete once per turn",()=>{
 const f=berserker(),card=f.gd.cards.find(c=>c.id==="berserker")!;
 expect(card).toMatchObject({type:"armor",copies:1,movement:3,activates:["reboot"],attach:{as:"pawn",slot:"armor",cost:3,delete:{skulls:3,activation:"once-per-turn"},phaseEffects:[{trigger:"begin-turn",kind:"sacrifice-self"}]},assetRefs:["sp-en-action-cards-p06-c08"]});
 expect(effectiveDefenseDice(f.gd,f.s.cybernet.pawnById(f.pawnId)!)).toEqual([1,2,3,4,5,6].map(value=>({value,shielded:value<=4})));
 const pawn=f.gd.pawns.find(p=>p.id===f.pawnId)!,pob=f.s.cybernet.pawnById(f.pawnId)!;
 expect(deleteActivationOptions(f.gd,pawn,[])).toEqual([]);expect(deleteActivationOptions(f.gd,pawn,pob.attachments).map(o=>o.activation)).toEqual(["once-per-turn"]);
 f.s.phase="action";const r=deleteAbility(f.s,f.gd,f.pawnId,f.target,0,"once-per-turn");expect(r.roll).toHaveLength(3);
 if(!r.eliminated){const before=snapshot(f.s);expect(()=>deleteAbility(f.s,f.gd,f.pawnId,f.target,0,"once-per-turn")).toThrow();expect(snapshot(f.s)).toBe(before);}
});
test("op sacrifice-attached-pawn: Berserker sacrifices its pawn at the beginning of the turn",()=>{
 const f=berserker(),r=advancePhase(f.s,f.gd);expect(r.accepted).toBe(true);
 expect(r.events.filter(e=>e.type==="elimination").map(e=>e.pawnId)).toEqual([f.pawnId]);
 expect(f.s.cybernet.pawnById(f.pawnId)).toBeUndefined();expect(f.s.discard).toContain("berserker");expect(f.s.players[0]!.bonusCounters).toBe(3);
 expect(f.s.cybernet.pawnById(f.target)).toBeDefined();
});
test("op sacrifice-attached-pawn: shared golden evidence",()=>{
  const url=new URL("../../../golden/op-sacrifice-attached-pawn.json",import.meta.url),value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});
