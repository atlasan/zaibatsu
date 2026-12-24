// Bionic Implant and Cyber Brain rolled movement (SR-CARD-020). Mirror: impl/go/internal/engine/cyborg_movement_test.go.
import {test,expect} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {newGame,applyActionWithEvents,snapshot,effectiveMovementOptions,type Action} from "../src/engine/index.ts";

const at={q:1,r:0};
const printed=[["bionic-implant","Bionic Implant",5,2,"d6",1],["cyber-brain","Cyber Brain",6,3,"2d6",2]] as const;
function accept(f:{s:ReturnType<typeof newGame>;gd:ReturnType<typeof loadDefault>},a:Action){const r=applyActionWithEvents(f.s,f.gd,a);if(!r.accepted)throw new Error(r.error);return r;}
// Freeside is placed and entered; the add-on is then attached to the acting pawn.
function equipped(cardId:string){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 for(const id of ["dj","move-1",cardId]){const k=s.deck.indexOf(id);if(k<0)throw new Error(id);s.deck.splice(k,1);s.players[0]!.hand.push(id);}
 s.blockPile=s.blockPile.filter(id=>id!=="freeside");s.blockPile.push("freeside");s.players[0]!.bonusCounters=3;
 const f={gd,s,actor:s.players[0]!.pawnId};
 accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});accept(f,{type:"resolve-choice",choiceId:s.pendingChoice!.id,optionId:"place:0:0"});accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-1",path:[{coord:at,spaceId:"moon"}]});
 accept(f,{type:"attach-pawn",cardId,targetId:f.actor});
 return f;
}

test("Cyborg add-ons: bilingual printed records and granted rolled movement option",()=>{
 for(const [id,name,cell,cost,type] of printed){
  const f=equipped(id),card=f.gd.cards.find(c=>c.id===id)!;
  expect(card).toEqual({id,name,type:"add-on",class:["cyborg"],copies:1,movement:3,activates:["delete"],attach:{as:"pawn",slot:"add-on",cost,grantsMovement:[{type}],abilityUses:[{ability:"move",activation:"once-per-turn"}]},assetRefs:[`sp-en-action-cards-p05-c0${cell}`],summary:card.summary});
  expect(f.s.players[0]!.bonusCounters).toBe(3-cost);
  const pob=f.s.cybernet.pawnById(f.actor)!,options=effectiveMovementOptions(f.gd,f.gd.pawns.find(p=>p.id===f.actor)!,pob.attachments);
  expect(options).toHaveLength(2);expect(options[1]!.movement).toMatchObject({type,activation:"once-per-turn"});
 }
});

test("Cyborg add-ons: once per turn the pawn rolls its printed dice without a card",()=>{
 for(const [id,,,,,dice] of printed){
  const f=equipped(id),hand=[...f.s.players[0]!.hand],rng=f.s.rng.clone(),expected=Array.from({length:dice},()=>rng.intn(6)+1);
  accept(f,{type:"roll-movement",pawnId:f.actor,movementIndex:1});
  expect(f.s.pendingChoice!.movement!.roll).toEqual(expected);expect(f.s.pendingChoice!.movement!.budget).toBe(expected.reduce((a,b)=>a+b,0));expect(f.s.players[0]!.hand).toEqual(hand);
  accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"move",path:[]});
  const before=snapshot(f.s),again=applyActionWithEvents(f.s,f.gd,{type:"roll-movement",pawnId:f.actor,movementIndex:1});
  expect(again.accepted).toBe(false);expect(snapshot(f.s)).toBe(before);
 }
});
