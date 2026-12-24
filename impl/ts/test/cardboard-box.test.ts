// Cardboard Box Delete immunity (SR-CARD-025). Mirror: impl/go/internal/engine/cardboard_box_test.go.
import {test,expect} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {advancePhase,newGame,snapshot} from "../src/engine/index.ts";
import {effectiveDefenseDice} from "../src/engine/attach.ts";
import {deleteAbility,deleteMulti} from "../src/engine/combat.ts";
import {pullCard} from "./physical-card.ts";

// Player 1's pawn wears the box (one counter paid); player 2's pawn shares the Core and can Delete by card.
function boxed(){
 const gd=loadDefault("speedrunners"),s=newGame({allowProvisional:true,data:gd,playerNames:["A","B"],seed:42});
 pullCard(s,"cardboard-box");
 const boxedId=s.players[0]!.pawnId,attacker=s.players[1]!.pawnId;
 s.cybernet.pawnById(boxedId)!.attachments=[{cardId:"cardboard-box",slot:"armor",bonusPaid:1}];s.players[0]!.bonusCounters=0;
 const def=gd.pawns.find(p=>p.id===attacker)!;def.abilities=[...def.abilities??[],{ability:"delete",activation:"card"}];
 return {gd,s,boxedId,attacker};
}

test("Cardboard Box: bilingual record and all-unshielded defense row",()=>{
 const f=boxed();
 expect(f.gd.cards.find(c=>c.id==="cardboard-box")).toEqual({id:"cardboard-box",name:"Cardboard Box",type:"armor",copies:1,movement:3,activates:["reboot"],attach:{as:"pawn",slot:"armor",cost:1,deleteImmune:true,phaseEffects:[{trigger:"begin-turn",kind:"discard-self"}],defenseOverride:[1,2,3,4,5,6].map(value=>({value,shielded:false}))},assetRefs:["sp-en-action-cards-p06-c04"],summary:f.gd.cards.find(c=>c.id==="cardboard-box")!.summary});
 expect(effectiveDefenseDice(f.gd,f.s.cybernet.pawnById(f.boxedId)!)).toEqual([1,2,3,4,5,6].map(value=>({value,shielded:false})));
});

test("Cardboard Box: Delete cannot target the pawn until the box is discarded at its turn beginning",()=>{
 const f=boxed(),before=snapshot(f.s);
 expect(()=>deleteAbility(f.s,f.gd,f.attacker,f.boxedId,0,"card")).toThrow(/cannot be targeted by Delete abilities/);
 expect(()=>deleteMulti(f.s,f.gd,f.attacker,[f.boxedId],0,"card")).toThrow(/cannot be targeted by Delete abilities/);
 expect(snapshot(f.s)).toBe(before);
 expect(advancePhase(f.s,f.gd).accepted).toBe(true);
 expect(f.s.cybernet.pawnById(f.boxedId)!.attachments).toEqual([]);expect(f.s.discard).toEqual(["cardboard-box"]);expect(f.s.players[0]!.bonusCounters).toBe(1);
 let error="";try{deleteAbility(f.s,f.gd,f.attacker,f.boxedId,0,"card");}catch(e){error=(e as Error).message;}
 expect(error).not.toContain("cannot be targeted by Delete abilities");
});
