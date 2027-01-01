// Google ex Machina (SR-BOARD-029). Mirror: impl/go/internal/engine/google_ex_machina_test.go.
import {test,expect} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import type {ControlCard} from "../src/domain/types.ts";
import {newGame,applyActionWithEvents,advancePhase,availableActions,snapshot,cloneGameState,playerView,eventsForPlayer,handSizeProfile,type Action} from "../src/engine/index.ts";
import {validateControlCardPhaseEffects} from "../src/engine/control-card-phase.ts";

const at={q:1,r:0},cardId="google-ex-machina-control";
function fixture(){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 const take=(i:number,id:string)=>{const k=s.deck.indexOf(id);if(k<0)throw new Error(id);s.deck.splice(k,1);s.players[i]!.hand.push(id);};
 for(const id of ["dj","move-1","move-2","worm"])take(0,id);for(const id of ["move-1","move-2"])take(1,id);
 s.blockPile=s.blockPile.filter(id=>id!=="google-ex-machina");s.blockPile.push("google-ex-machina");
 return {gd,s,actor:s.players[0]!.pawnId,target:s.players[1]!.pawnId};
}
type F=ReturnType<typeof fixture>;
function accept(f:F,a:Action){const r=applyActionWithEvents(f.s,f.gd,a);if(!r.accepted)throw new Error(r.error);return r;}
function reject(f:F,a:Action){const before=snapshot(f.s),rng=f.s.rng.clone(),r=applyActionWithEvents(f.s,f.gd,a);expect(r.accepted).toBe(false);expect(snapshot(f.s)).toBe(before);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));}
// Rotation 2 turns E2 (capsule) toward the Core.
function open(f:F){const reveal=accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"}),placed=accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:2"}),moved=accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-1",path:[{coord:at,spaceId:"capsule"}]});return [reveal.events,placed.events,moved.events];}
function capture(f:F,pawnId:string,card:string){f.s.rng=newRng(5);return accept(f,{type:"play-icebreak-block",pawnId,cardId:card,coord:at});}
function begin(f:F,player:number){f.s.currentPlayer=player;f.s.phase="beginning";f.s.rng=newRng(11);const r=advancePhase(f.s,f.gd);if(!r.accepted)throw new Error(r.error);return r;}
function ready(){const f=fixture();open(f);capture(f,f.actor,"worm");return f;}
function card(f:F){return f.s.controlCards!.find(c=>c.cardId===cardId)!;}
function choose(f:F,id?:string):Action{return {type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:id?"search":"skip",...(id?{cardId:id}:{})};}
function golden(value:unknown){const url=new URL("../../../golden/google-ex-machina.json",import.meta.url);if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));}

test("Google ex Machina: capture takes the control card",()=>{
 const f=fixture(),b=f.gd.blocks.find(b=>b.id==="google-ex-machina")!;
 expect(b.iceValue).toBe("black");expect(b.blackIce).toBe(true);expect(b.iceFaces).toEqual([6]);expect(b.bonusFragments).toBe(5);expect(b.bonusCorners).toEqual([true,true,false,true,true,true]);expect(b.edges).toEqual([false,true,false,true,true,true]);expect(b.nonPlayableZoneIds).toEqual(["h3","h5"]);expect(b.spaceArrows).toBeUndefined();expect(b.provisional).toBeUndefined();
 expect(b.effects).toEqual({underControl:{kind:"gain-control-card",text:"Place the Google Ex Machina card under your control."}});
 expect(b.boundarySpaces).toEqual([[],["capsule"],[],["lower-left"],["dice"],["disc"]]);
 expect(b.spaces!.map(s=>[s.id,s.type,s.zoneIds,s.capacity])).toEqual([["disc","normal",["h2"],1],["capsule","normal",["h1","h4"],2],["dice","normal",["h7"],1],["lower-left","normal",["h6"],1]]);
 expect(b.spaces![2]!.modifier).toEqual({kind:"defense",dice:[{value:1,shielded:false},{value:2,shielded:false}]});
 expect(f.gd.controlCards!.find(c=>c.id===cardId)).toEqual({id:cardId,name:"Google ex Machina",expansion:"speedrunners",subject:{kind:"block",id:"google-ex-machina"},handSize:-1,phaseEffects:[{trigger:"begin-turn",kind:"search-action-deck",optional:true}]});
 expect(card(f)).toEqual({cardId,subject:{kind:"block",id:"google-ex-machina"},ownerId:"",zone:"common"});
 open(f);capture(f,f.actor,"worm");
 expect(card(f).ownerId).toBe("p1");expect(card(f).zone).toBe("control");
 expect(handSizeProfile(f.s,f.gd,"p1")).toEqual({base:5,attachments:0,spaces:0,controlCards:-1,maximum:4});
});

test("Google ex Machina: entrances face Core",()=>{
 const f=fixture();accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});
 // Rotation r turns local edge e toward direction (e+r) mod 6; E2, E5 and E6 face the Core at rotations 2, 5 and 4.
 expect(availableActions(f.s,f.gd)[0]!.responses!.filter(a=>a.optionId!.startsWith("place:0:")).map(a=>a.optionId)).toEqual(["place:0:0","place:0:2","place:0:4","place:0:5"]);
});

test("Google ex Machina: the lower-left disc is entered through E4 and touches capsule and dice, not the title disc",()=>{
 const f=fixture();accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:0"});
 const move=(spaceId:string):Action=>({type:"play-move",pawnId:f.actor,cardId:"move-2",path:[{coord:at,spaceId:"lower-left"},{coord:at,spaceId}]});
 const before=snapshot(f.s);expect(applyActionWithEvents(f.s,f.gd,move("disc")).accepted).toBe(false);expect(snapshot(f.s)).toBe(before);
 for(const spaceId of ["capsule","dice"])expect(applyActionWithEvents(cloneGameState(f.s),f.gd,move(spaceId)).accepted).toBe(true);
});

test("Google ex Machina: beginning-of-turn deck search",()=>{
 const f=fixture(),initial=snapshot(f.s),opened=open(f),captured=capture(f,f.actor,"worm"),controlled=snapshot(f.s),start=begin(f,0);
 expect(f.s.phase).toBe("beginning");expect(f.s.pendingChoice).toMatchObject({kind:"search-deck",playerId:"p1",cardId});
 const options=availableActions(f.s,f.gd),responses=options[0]!.responses!,ids=[...new Set(f.s.deck)].sort();
 expect(responses.map(a=>a.optionId==="search"?a.cardId:"skip")).toEqual(["skip",...ids]);expect(availableActions(f.s,f.gd,"p2")).toEqual([]);
 const pending=snapshot(f.s),observer=playerView(f.s,f.gd,"p2");
 reject(f,{...choose(f,"no-such-card")});reject(f,{...choose(f,ids[0]),playerId:"p2"});reject(f,{...choose(f,ids[0]),targetId:f.target});reject(f,{...choose(f,ids[0]),choiceId:"stale"});
 const wanted="dummy",deck=[...f.s.deck],rng=f.s.rng.clone();expect(deck).toContain(wanted);
 const r=accept(f,choose(f,wanted));
 const rest=[...deck];rest.splice(rest.indexOf(wanted),1);rng.shuffle(rest);
 expect(f.s.deck).toEqual(rest);expect(f.s.players[0]!.hand.at(-1)).toBe(wanted);expect(f.s.phase).toBe("action");expect(f.s.pendingChoice).toBeUndefined();
 expect(r.events.map(e=>e.type)).toEqual(["choice-resolved","deck-searched","phase-advanced"]);
 expect(eventsForPlayer(f.s,r.events,"p1").find(e=>e.type==="deck-searched")!.cardId).toBe(wanted);
 for(const id of ["p2",""])expect(eventsForPlayer(f.s,r.events,id).find(e=>e.type==="deck-searched")!.cardId).toBeUndefined();
 golden({initial,controlled,pending,options,observer,finished:snapshot(f.s),events:[...opened,captured.events,start.events,r.events],history:{holder:eventsForPlayer(f.s,r.events,"p1"),other:eventsForPlayer(f.s,r.events,"p2"),spectator:eventsForPlayer(f.s,r.events)}});
 expect(snapshot(cloneGameState(f.s))).toBe(snapshot(f.s));
});

test("Google ex Machina: declining reads no randomness",()=>{
 const f=ready();begin(f,0);const deck=[...f.s.deck],hand=[...f.s.players[0]!.hand],rng=f.s.rng.clone();
 const r=accept(f,choose(f));
 expect(f.s.deck).toEqual(deck);expect(f.s.players[0]!.hand).toEqual(hand);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));expect(f.s.phase).toBe("action");
 expect(r.events.some(e=>e.type==="deck-searched")).toBe(false);
 const empty=ready();empty.s.discard.push(...empty.s.deck);empty.s.deck=[];begin(empty,0);
 expect(availableActions(empty.s,empty.gd)[0]!.responses!.map(a=>a.optionId)).toEqual(["skip"]);accept(empty,choose(empty));expect(empty.s.phase).toBe("action");
});

test("Google ex Machina: only the card's holder searches",()=>{
 const f=ready();f.s.currentPlayer=1;accept(f,{type:"play-move",pawnId:f.target,cardId:"move-1",path:[{coord:at,spaceId:"capsule"}]});capture(f,f.target,"move-2");
 expect(card(f).ownerId).toBe("p2");expect(handSizeProfile(f.s,f.gd,"p1").maximum).toBe(5);expect(handSizeProfile(f.s,f.gd,"p2").maximum).toBe(4);
 begin(f,0);expect(f.s.pendingChoice).toBeUndefined();expect(f.s.phase).toBe("action");
 begin(f,1);expect(f.s.pendingChoice).toMatchObject({kind:"search-deck",playerId:"p2"});
});

test("Google ex Machina: the validator accepts only the printed card effect",()=>{
 const def=loadDefault("speedrunners").controlCards!.find(c=>c.id===cardId)!;validateControlCardPhaseEffects(def);
 const effect=def.phaseEffects![0]!;
 for(const bad of [{...def,subject:{kind:"pawn" as const,id:"gynoid"}},{...def,phaseEffects:[effect,effect]},{...def,phaseEffects:[{...effect,optional:false}]},{...def,phaseEffects:[{...effect,trigger:"end-turn"}]},{...def,phaseEffects:[{...effect,kind:"steal-random-card"}]}] as unknown as ControlCard[])expect(()=>validateControlCardPhaseEffects(bad)).toThrow(/control-card phase effect/);
});
