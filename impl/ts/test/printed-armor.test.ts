// Printed Armor cards (SR-CARD-021). Mirror: impl/go/internal/engine/printed_armor_test.go.
import {test,expect} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {newGame,applyActionWithEvents,snapshot,effectiveMovementOptions,type Action} from "../src/engine/index.ts";
import {effectiveDefenseDice} from "../src/engine/attach.ts";
import {deleteActivationOptions} from "../src/engine/delete-profile.ts";
import {icebreakBlock} from "../src/engine/icebreaker.ts";

const at={q:1,r:0};
// id, name, cell, highest shielded face, class, granted movement type
const printed=[
 ["military-exo-skeleton","Military Exo-Skeleton",1,5,undefined,undefined],
 ["battle-suit","Battle Suit",2,5,undefined,undefined],
 ["combat-armour","Combat Armour",3,5,undefined,undefined],
 ["full-body-prosthesis","Full-Body Prosthesis",6,4,"cyborg","d6"],
 ["walker-m-75","Walker M-75",7,4,undefined,"hex"],
 ["coffin","Coffin",9,6,undefined,undefined],
] as const;
const row=(shielded:number)=>[1,2,3,4,5,6].map(value=>({value,shielded:value<=shielded}));
function accept(f:{s:ReturnType<typeof newGame>;gd:ReturnType<typeof loadDefault>},a:Action){const r=applyActionWithEvents(f.s,f.gd,a);if(!r.accepted)throw new Error(r.error);return r;}
// Freeside is placed and entered; the armor is then attached to the acting Speedrunner's armor slot.
function equipped(cardId:string){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 for(const id of ["dj","move-1",cardId]){const k=s.deck.indexOf(id);if(k<0)throw new Error(id);s.deck.splice(k,1);s.players[0]!.hand.push(id);}
 s.blockPile=s.blockPile.filter(id=>id!=="freeside");s.blockPile.push("freeside");s.players[0]!.bonusCounters=3;
 const f={gd,s,actor:s.players[0]!.pawnId};
 accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});accept(f,{type:"resolve-choice",choiceId:s.pendingChoice!.id,optionId:"place:0:0"});accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-1",path:[{coord:at,spaceId:"moon"}]});
 accept(f,{type:"attach-pawn",cardId,targetId:f.actor});
 return f;
}

test("Printed armor: bilingual records, paid counters and printed defense rows",()=>{
 for(const [id,name,cell,shielded,cls] of printed){
  const f=equipped(id),card=f.gd.cards.find(c=>c.id===id)!;
  expect(card).toMatchObject({id,name,type:"armor",copies:1,movement:3,activates:["reboot"],attach:{as:"pawn",slot:"armor",cost:3,defenseOverride:row(shielded)},assetRefs:[`sp-en-action-cards-p06-c0${cell}`]});
  expect(card.class).toEqual(cls?[cls]:undefined);
  expect(f.s.players[0]!.bonusCounters).toBe(0);
  const pob=f.s.cybernet.pawnById(f.actor)!;expect(pob.attachments!.map(a=>[a.cardId,a.slot])).toEqual([[id,"armor"]]);
  expect(effectiveDefenseDice(f.gd,pob)).toEqual(row(shielded));
 }
});

test("Printed armor: Full-Body Prosthesis and Walker M-75 grant once-per-turn movement",()=>{
 for(const [id,,,,,type] of printed.filter(p=>p[5])){
  const f=equipped(id),pob=f.s.cybernet.pawnById(f.actor)!,options=effectiveMovementOptions(f.gd,f.gd.pawns.find(p=>p.id===f.actor)!,pob.attachments);
  expect(options).toHaveLength(2);expect(options[1]!.movement).toMatchObject({type,activation:"once-per-turn"});
 }
 const f=equipped("full-body-prosthesis"),hand=[...f.s.players[0]!.hand],roll=f.s.rng.clone().intn(6)+1;
 accept(f,{type:"roll-movement",pawnId:f.actor,movementIndex:1});expect(f.s.pendingChoice!.movement!.roll).toEqual([roll]);expect(f.s.players[0]!.hand).toEqual(hand);
 accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"move",path:[]});
 const before=snapshot(f.s);expect(applyActionWithEvents(f.s,f.gd,{type:"roll-movement",pawnId:f.actor,movementIndex:1}).accepted).toBe(false);expect(snapshot(f.s)).toBe(before);
});

test("Printed armor: Coffin cancels Icebreaker and Delete",()=>{
 // Speedrunners print no Delete, so the actor is given a card-activated Delete to show the cancellation.
 const f=equipped("coffin"),pob=f.s.cybernet.pawnById(f.actor)!,pawn=f.gd.pawns.find(p=>p.id===f.actor)!;pawn.abilities=[...pawn.abilities??[],{ability:"delete",activation:"card"}];
 expect(deleteActivationOptions(f.gd,pawn,[]).length).toBeGreaterThan(0);expect(deleteActivationOptions(f.gd,pawn,pob.attachments)).toEqual([]);
 const before=snapshot(f.s);expect(()=>icebreakBlock(f.s,f.gd,f.actor,at)).toThrow();expect(snapshot(f.s)).toBe(before);
 const plain=equipped("battle-suit");expect(()=>icebreakBlock(plain.s,plain.gd,plain.actor,at)).not.toThrow();
});
