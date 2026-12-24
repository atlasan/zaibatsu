// Navi Icebreaks adjacent blocks (SR-CARD-029). Mirror: impl/go/internal/engine/navi_test.go.
import {test,expect} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import {newGame,applyActionWithEvents,cloneGameState,type Action} from "../src/engine/index.ts";
import {availableActions} from "../src/engine/options.ts";

const at={q:1,r:0};
function accept(s:ReturnType<typeof newGame>,gd:ReturnType<typeof loadDefault>,a:Action){const r=applyActionWithEvents(s,gd,a);if(!r.accepted)throw new Error(r.error);return r;}
// Player 1 places Freeside (re-authored as plain high ICE 6) beside the Central Core, stays on the Core and
// attaches Navi, keeping Eriela, an Icebreaker card, in hand.
function navi(){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 for(const id of ["dj","navi","eriela"]){const k=s.deck.indexOf(id);if(k<0)throw new Error(id);s.deck.splice(k,1);s.players[0]!.hand.push(id);}
 s.blockPile=s.blockPile.filter(id=>id!=="freeside");s.blockPile.push("freeside");s.players[0]!.bonusCounters=2;
 const actor=s.players[0]!.pawnId;
 accept(s,gd,{type:"play-search",pawnId:actor,cardId:"dj"});accept(s,gd,{type:"resolve-choice",choiceId:s.pendingChoice!.id,optionId:"place:0:0"});
 accept(s,gd,{type:"attach-pawn",cardId:"navi",targetId:actor});
 const block=gd.blocks.find(b=>b.id==="freeside")!;block.iceValue="high";block.blackIce=false;block.iceFaces=[6];gd.pawns.find(p=>p.id===actor)!.icebreakerModifier=undefined;
 return {gd,s,actor};
}

test("Navi: bilingual record",()=>{
 const f=navi(),card=f.gd.cards.find(c=>c.id==="navi")!;
 expect(card).toEqual({id:"navi",name:"Navi",type:"gadget",class:["cyberdeck"],copies:1,movement:2,activates:["icebreaker"],attach:{as:"pawn",slot:"gadget",cost:2,handModifier:-2,icebreakerModifier:{rollDice:1},icebreakAdjacent:true},assetRefs:["sp-en-action-cards-p04-c04"],summary:card.summary});
 expect(f.s.cybernet.at(at)!.blockId).toBe("freeside");expect(f.s.cybernet.pawnById(f.actor)!.coord).toEqual({q:0,r:0});
});

test("Navi: Icebreaker reaches an adjacent block, and only with Navi",()=>{
 const f=navi();
 expect(availableActions(f.s,f.gd).map(o=>o.action).filter(a=>a.type.includes("icebreak"))).toEqual([{type:"play-icebreak-block",pawnId:f.actor,coord:at,cardId:"eriela"}]);
 let s=f.s,events:{type:string;element?:string;elementId?:string}[]=[];
 for(let seed=1;;seed++){s=cloneGameState(f.s);s.rng=newRng(seed);events=accept(s,f.gd,{type:"play-icebreak-block",pawnId:f.actor,cardId:"eriela",coord:at}).events;if(s.cybernet.at(at)!.ownerId==="p1")break;}
 expect(events.filter(e=>e.type==="control-changed"&&e.element==="block").map(e=>e.elementId)).toContain("1,0");expect(s.players[0]!.hand).not.toContain("eriela");
 const far=applyActionWithEvents(cloneGameState(f.s),f.gd,{type:"play-icebreak-block",pawnId:f.actor,cardId:"eriela",coord:{q:2,r:0}});
 expect(far.accepted).toBe(false);expect(far.error).toContain("is not on the target block");
 const bare=cloneGameState(f.s);bare.cybernet.pawnById(f.actor)!.attachments=[];
 const refused=applyActionWithEvents(bare,f.gd,{type:"play-icebreak-block",pawnId:f.actor,cardId:"eriela",coord:at});
 expect(refused.accepted).toBe(false);expect(refused.error).toContain("is not on the target block");
});
