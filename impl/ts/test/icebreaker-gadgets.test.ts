// Bot and Cyberdeck Icebreaker gadgets (SR-CARD-019). Mirror: impl/go/internal/engine/icebreaker_gadgets_test.go.
import {test,expect} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import {newGame,applyActionWithEvents,cloneGameState,handSizeProfile,type Action} from "../src/engine/index.ts";
import {icebreakBlock} from "../src/engine/icebreaker.ts";

const at={q:1,r:0};
const printed:[string,string,string,number,number|undefined,{faces?:number[];rollDice?:number;black?:boolean}][]=[
 ["eriela","Eriela","bot",2,undefined,{faces:[5]}],
 ["durendin","Durendin","bot",3,undefined,{faces:[2]}],
 ["gaspar","Gaspar","bot",5,undefined,{faces:[4]}],
 ["ad-zarat","Ad-Zarat","bot",6,undefined,{faces:[3]}],
 ["cyberspace-vii","Cyberspace-VII","cyberdeck",7,3,{rollDice:2,black:true}],
 ["hyperdeck-6","Hyperdeck-6","cyberdeck",8,2,{rollDice:1}],
 ["7g-ma-mi","7G Ma-Mi","cyberdeck",9,1,{rollDice:1,black:true}],
];
function accept(s:ReturnType<typeof newGame>,gd:ReturnType<typeof loadDefault>,a:Action){const r=applyActionWithEvents(s,gd,a);if(!r.accepted)throw new Error(r.error);return r;}
// Freeside is placed and entered, then re-authored as plain high ICE 6, and the starter pawn loses its printed
// Icebreaker modifier, so only the gadget changes the odds.
function equipped(cardId:string){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 for(const id of ["dj","move-1",cardId]){const k=s.deck.indexOf(id);if(k<0)throw new Error(id);s.deck.splice(k,1);s.players[0]!.hand.push(id);}
 s.blockPile=s.blockPile.filter(id=>id!=="freeside");s.blockPile.push("freeside");s.players[0]!.bonusCounters=3;
 const actor=s.players[0]!.pawnId;
 accept(s,gd,{type:"play-search",pawnId:actor,cardId:"dj"});accept(s,gd,{type:"resolve-choice",choiceId:s.pendingChoice!.id,optionId:"place:0:0"});accept(s,gd,{type:"play-move",pawnId:actor,cardId:"move-1",path:[{coord:at,spaceId:"moon"}]});
 const before=handSizeProfile(s,gd,"p1").attachments;accept(s,gd,{type:"attach-pawn",cardId,targetId:actor});
 const block=gd.blocks.find(b=>b.id==="freeside")!;block.iceValue="high";block.blackIce=false;block.iceFaces=[6];gd.pawns.find(p=>p.id===actor)!.icebreakerModifier=undefined;
 return {gd,s,actor,before};
}
// The first seed whose attempt satisfies want, from a clone so the fixture keeps its state.
function attempt(f:ReturnType<typeof equipped>,want:(r:ReturnType<typeof icebreakBlock>)=>boolean){
 for(let seed=1;seed<500;seed++){const s=cloneGameState(f.s);s.rng=newRng(seed);const r=icebreakBlock(s,f.gd,f.actor,at);if(want(r))return {seed,r,s};}
 throw new Error("no seed");
}

test("Icebreaker gadgets: bilingual printed records and hand penalty",()=>{
 for(const [id,name,cls,cell,cost,mod] of printed){
  const f=equipped(id),card=f.gd.cards.find(c=>c.id===id)!;
  expect(card).toEqual({id,name,type:"gadget",class:[cls],copies:1,movement:2,activates:["icebreaker"],attach:{as:"pawn",slot:"gadget",...(cost?{cost}:{}),handModifier:-1,icebreakerModifier:mod},assetRefs:[`sp-en-action-cards-p04-c0${cell}`],summary:card.summary});
  expect(f.s.cybernet.pawnById(f.actor)!.attachments!.map(a=>a.cardId)).toEqual([id]);
  expect(handSizeProfile(f.s,f.gd,"p1").attachments).toBe(f.before-1);
  expect(f.s.players[0]!.bonusCounters).toBe(3-(cost??0));
 }
});

test("Icebreaker gadgets: Bot faces add a success face",()=>{
 for(const [id,,,,,mod] of printed.filter(p=>p[5].faces)){
  const face=mod.faces![0]!,f=equipped(id);
  const hit=attempt(f,r=>r.roll[0]===face);expect(hit.r.roll).toEqual([face]);expect(hit.r.success).toBe(true);expect(hit.s.cybernet.at(at)!.ownerId).toBe("p1");
  const miss=attempt(f,r=>r.roll[0]!==face && r.roll[0]!==6);expect(miss.r.success).toBe(false);expect(miss.r.attackerEliminated).toBe(false);
 }
});

test("Icebreaker gadgets: Cyberdeck plus dice roll extra dice and black dice add Black ICE",()=>{
 for(const [id,,,,,mod] of printed.filter(p=>p[5].rollDice)){
  const f=equipped(id);
  const hit=attempt(f,r=>r.success);expect(hit.r.roll).toHaveLength(1+mod.rollDice!);expect(hit.r.roll).toContain(6);
  const miss=attempt(f,r=>!r.success);expect(miss.r.roll).toHaveLength(1+mod.rollDice!);expect(miss.r.roll).not.toContain(6);
  expect(miss.r.attackerEliminated).toBe(!!mod.black);expect(!!miss.s.cybernet.pawnById(f.actor)).toBe(!mod.black);
 }
});
