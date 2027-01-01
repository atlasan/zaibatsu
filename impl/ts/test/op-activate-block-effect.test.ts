import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {runOpVectors} from "./ops-vectors.ts";
import {loadDefault} from "../src/data/index.ts";
import {advancePhase,applyActionWithEvents,newGame,snapshot} from "../src/engine/index.ts";
import type {BlockEffect} from "../src/domain/types.ts";
import {pullCard} from "./physical-card.ts";
// Deja Vu (SR-CARD-031). Mirrors impl/go/internal/engine/op_activate_block_effect_test.go.
test("op activate-block-effect: catalog vectors",()=>{expect(runOpVectors("activate-block-effect")).toEqual([]);});
// Player 1's pawn carries Deja Vu on the Central Core, whose in-Cybernet effect is replaced by the given one.
function dejaVu(effect:BlockEffect){
 const gd=loadDefault("speedrunners"),s=newGame({allowProvisional:true,data:gd,playerNames:["A","B"],seed:42});
 pullCard(s,"deja-vu");
 s.cybernet.pawnById(s.players[0]!.pawnId)!.attachments=[{cardId:"deja-vu",slot:"add-on"}];
 gd.blocks.find(b=>b.isCentralCore)!.effects={inCybernet:effect};
 for(const p of s.players)p.bonusCounters=0;
 return {gd,s};
}
function evidence(){
 const f=dejaVu({kind:"gain-bonus-all-players",amount:1}),before=JSON.parse(snapshot(f.s)),r=advancePhase(f.s,f.gd);
 if(!r.accepted)throw new Error(r.error);
 return {before,after:JSON.parse(snapshot(f.s)),events:r.events};
}
test("op activate-block-effect: Deja Vu discards itself, then activates its block's in-Cybernet effect",()=>{
 const f=dejaVu({kind:"gain-bonus-all-players",amount:1});
 expect(f.gd.cards.find(c=>c.id==="deja-vu")).toMatchObject({type:"add-on",copies:1,movement:3,activates:["delete"],attach:{as:"pawn",slot:"add-on",cost:1,phaseEffects:[{trigger:"begin-turn",kind:"activate-block-effect"}]},assetRefs:["sp-en-action-cards-p05-c03"]});
 const r=advancePhase(f.s,f.gd);expect(r.accepted).toBe(true);
 expect(f.s.discard).toEqual(["deja-vu"]);expect(f.s.cybernet.pawnById(f.s.players[0]!.pawnId)!.attachments).toEqual([]);
 expect(f.s.players.map(p=>p.bonusCounters)).toEqual([1,1]);expect(f.s.phase).toBe("action");
});
test("op activate-block-effect: a block effect that needs decisions pauses the phase until they are answered",()=>{
 const f=dejaVu({kind:"discard-per-controlled-pawn"});
 expect(advancePhase(f.s,f.gd).accepted).toBe(true);
 expect(f.s.discard).toEqual(["deja-vu"]);expect(f.s.pendingBlockDiscards).toBeDefined();expect(f.s.phase).toBe("beginning");expect(f.s.pendingPhase).toBe("beginning");
 // Each player answers their own discard with the first cards of their hand.
 for(const d of [...f.s.pendingBlockDiscards!.decisions]){
  const hand=f.s.players.find(p=>p.id===d.playerId)!.hand;
  expect(applyActionWithEvents(f.s,f.gd,{type:"resolve-choice",playerId:d.playerId,choiceId:d.id,optionId:"discard",cardIds:hand.slice(0,d.amount)}).accepted).toBe(true);
 }
 expect(f.s.pendingBlockDiscards).toBeUndefined();expect(f.s.pendingPhase).toBeUndefined();expect(f.s.phase).toBe("action");
});
// ADR-0045: on an Arms Industry-style block whose single counter was already placed, Deja Vu is discarded and adds
// nothing, so the beginning phase is never stuck; a block still without its counter receives it.
test("op activate-block-effect: Deja Vu on a spent block counter adds nothing",()=>{
 for(const placed of [true,false]){
  const f=dejaVu({kind:"place-block-bonus",amount:1});
  f.gd.blocks.find(b=>b.isCentralCore)!.effects!.underControl={kind:"collect-block-bonus"};
  const core=f.s.cybernet.at({q:0,r:0})!;
  if(placed)core.bonusCounter={};
  const r=advancePhase(f.s,f.gd);
  expect(r.accepted).toBe(true);
  expect(f.s.discard).toEqual(["deja-vu"]);expect(core.bonusCounter).toBeDefined();expect(f.s.phase).toBe("action");
  expect(r.events.some(e=>e.type==="bonus-counter-placed")).toBe(!placed);
 }
});
test("op activate-block-effect: Deja Vu on a block whose pawn is already in play adds nothing",()=>{
 const f=dejaVu({kind:"place-neutral-pawn",target:"idoru"});
 f.s.reserve=f.s.reserve!.filter(id=>id!=="idoru");
 expect(advancePhase(f.s,f.gd)).toMatchObject({accepted:true});
 expect(f.s.discard).toEqual(["deja-vu"]);expect(f.s.cybernet.pawnById("idoru")).toBeUndefined();expect(f.s.phase).toBe("action");
});
test("op activate-block-effect: shared golden evidence",()=>{
  const url=new URL("../../../golden/op-activate-block-effect.json",import.meta.url),value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});
