// Ghost in the Machine free Icebreaker and Module slot (SR-CARD-027). Mirror: impl/go/internal/engine/ghost_in_the_machine_test.go.
import {test,expect} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import {newGame,applyActionWithEvents,cloneGameState,type Action} from "../src/engine/index.ts";
import {availableActions} from "../src/engine/options.ts";
import {effectiveDefenseDice,effectivePawnClasses} from "../src/engine/attach.ts";

const at={q:1,r:0};
function accept(s:ReturnType<typeof newGame>,gd:ReturnType<typeof loadDefault>,a:Action){const r=applyActionWithEvents(s,gd,a);if(!r.accepted)throw new Error(r.error);return r;}
// Player 1's starter enters Freeside (re-authored as plain high ICE 6) and attaches Ghost in the Machine, keeping
// Eriela, an Icebreaker card, in hand.
function ghost(){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 for(const id of ["dj","move-1","ghost-in-the-machine","eriela"]){const k=s.deck.indexOf(id);if(k<0)throw new Error(id);s.deck.splice(k,1);s.players[0]!.hand.push(id);}
 s.blockPile=s.blockPile.filter(id=>id!=="freeside");s.blockPile.push("freeside");s.players[0]!.bonusCounters=3;
 const actor=s.players[0]!.pawnId;
 accept(s,gd,{type:"play-search",pawnId:actor,cardId:"dj"});accept(s,gd,{type:"resolve-choice",choiceId:s.pendingChoice!.id,optionId:"place:0:0"});accept(s,gd,{type:"play-move",pawnId:actor,cardId:"move-1",path:[{coord:at,spaceId:"moon"}]});
 accept(s,gd,{type:"attach-pawn",cardId:"ghost-in-the-machine",targetId:actor});
 const block=gd.blocks.find(b=>b.id==="freeside")!;block.iceValue="high";block.blackIce=false;block.iceFaces=[6];gd.pawns.find(p=>p.id===actor)!.icebreakerModifier=undefined;
 return {gd,s,actor};
}
const icebreaks=(f:ReturnType<typeof ghost>,s=f.s)=>availableActions(s,f.gd).map(o=>o.action).filter(a=>a.type.includes("icebreak")).map(a=>`${a.type}:${a.cardId??""}`);

test("Ghost in the Machine: bilingual record, Drone class, Module slot and defense row",()=>{
 const f=ghost(),card=f.gd.cards.find(c=>c.id==="ghost-in-the-machine")!,pob=f.s.cybernet.pawnById(f.actor)!;
 expect(card).toEqual({id:"ghost-in-the-machine",name:"Ghost in the Machine",type:"armor",class:["drone"],copies:1,movement:3,activates:["reboot"],attach:{as:"pawn",slot:"armor",cost:3,grantsSlot:["module"],abilityUses:[{ability:"icebreaker",activation:"once-per-turn"}],defenseOverride:[1,2,3,4,5,6].map(value=>({value,shielded:value<=3}))},assetRefs:["sp-en-action-cards-p06-c05"],summary:card.summary});
 expect(effectivePawnClasses(f.gd,pob)).toContain("drone");
 expect(effectiveDefenseDice(f.gd,pob)).toEqual([1,2,3,4,5,6].map(value=>({value,shielded:value<=3})));
 f.s.players[0]!.hand.push("servocanon");f.s.deck.splice(f.s.deck.indexOf("servocanon"),1);f.s.players[0]!.bonusCounters=1;
 accept(f.s,f.gd,{type:"attach-pawn",cardId:"servocanon",targetId:f.actor});
 expect((pob.attachments??[]).map(a=>a.cardId)).toEqual(["ghost-in-the-machine","servocanon"]);
});

test("Ghost in the Machine: a free Icebreaker beside the card play, once per turn",()=>{
 const f=ghost();
 expect(icebreaks(f)).toEqual(["play-icebreak-block:eriela","icebreak-block:"]);
 let s=f.s;
 for(let seed=1;;seed++){s=cloneGameState(f.s);s.rng=newRng(seed);const r=applyActionWithEvents(s,f.gd,{type:"icebreak-block",pawnId:f.actor,coord:at});expect(r.accepted).toBe(true);if(s.cybernet.at(at)!.ownerId!=="p1")break;}
 expect(s.players[0]!.hand).toEqual(["eriela"]);expect(s.cybernet.pawnById(f.actor)!.attachments?.[0]?.useMarkers).toEqual([{ability:"icebreaker",uses:1}]);
 expect(icebreaks(f,s)).toEqual(["play-icebreak-block:eriela"]);
 const again=applyActionWithEvents(s,f.gd,{type:"icebreak-block",pawnId:f.actor,coord:at});
 expect(again.accepted).toBe(false);expect(again.error).toContain("once-per-turn Icebreaker");
});
