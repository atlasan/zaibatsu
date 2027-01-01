// Financial Sector (SR-BOARD-028). Mirror: impl/go/internal/engine/financial_sector_test.go.
import {test,expect} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import type {Block} from "../src/domain/types.ts";
import {newGame,applyActionWithEvents,availableActions,snapshot,cloneGameState,playerView,handSizeProfile,type Action} from "../src/engine/index.ts";
import {validateBlockControlCard} from "../src/engine/block-control-card.ts";

const at={q:1,r:0},cardId="financial-sector-control";
function fixture(){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 const take=(i:number,id:string)=>{const k=s.deck.indexOf(id);if(k<0)throw new Error(id);s.deck.splice(k,1);s.players[i]!.hand.push(id);};
 for(const id of ["dj","move-1","move-2","worm"])take(0,id);for(const id of ["move-1","move-2"])take(1,id);
 s.blockPile=s.blockPile.filter(id=>id!=="financial-sector");s.blockPile.push("financial-sector");
 return {gd,s,actor:s.players[0]!.pawnId,target:s.players[1]!.pawnId};
}
type F=ReturnType<typeof fixture>;
function accept(f:F,a:Action){const r=applyActionWithEvents(f.s,f.gd,a);if(!r.accepted)throw new Error(r.error);return r;}
// Rotation 1 turns E3 (towers) toward the Core.
function open(f:F){const reveal=accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"}),placed=accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:1"}),moved=accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-1",path:[{coord:at,spaceId:"towers"}]});return [reveal.events,placed.events,moved.events];}
function capture(f:F,pawnId:string,card:string){f.s.rng=newRng(5);return accept(f,{type:"play-icebreak-block",pawnId,cardId:card,coord:at});}
function card(f:F){return f.s.controlCards!.find(c=>c.cardId===cardId)!;}
function golden(value:unknown){const url=new URL("../../../golden/financial-sector.json",import.meta.url);if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));}

test("Financial Sector: capture takes the control card",()=>{
 const f=fixture(),b=f.gd.blocks.find(b=>b.id==="financial-sector")!;
 expect(b.iceValue).toBe("black");expect(b.blackIce).toBe(true);expect(b.iceFaces).toEqual([6]);expect(b.bonusFragments).toBe(3);expect(b.bonusCorners).toEqual([true,true,false,false,true,false]);expect(b.edges).toEqual([true,false,true,false,true,true]);expect(b.nonPlayableZoneIds).toEqual(["h4","h6"]);expect(b.spaceArrows).toBeUndefined();expect(b.provisional).toBeUndefined();
 expect(b.effects).toEqual({underControl:{kind:"gain-control-card",text:"Place the Financial Sector card under your control."}});
 expect(b.boundarySpaces).toEqual([["dial"],[],["towers"],[],["left"],["logo"]]);
 expect(b.spaces!.map(s=>[s.id,s.type,s.zoneIds,s.capacity])).toEqual([["logo","normal",["h2"],1],["dial","normal",["h3"],1],["towers","special",["h1","h5"],"unlimited"],["left","normal",["h7"],1]]);
 expect(f.gd.controlCards!.find(c=>c.id===cardId)).toEqual({id:cardId,name:"Financial Sector",expansion:"speedrunners",subject:{kind:"block",id:"financial-sector"},handSize:2});
 expect(card(f)).toEqual({cardId,subject:{kind:"block",id:"financial-sector"},ownerId:"",zone:"common"});
 const initial=snapshot(fixture().s),opened=open(f),captured=capture(f,f.actor,"worm");
 expect(f.s.cybernet.at(at)!.ownerId).toBe("p1");expect(card(f).ownerId).toBe("p1");expect(card(f).zone).toBe("control");
 expect(handSizeProfile(f.s,f.gd,"p1")).toEqual({base:5,attachments:0,spaces:0,controlCards:2,maximum:7});expect(handSizeProfile(f.s,f.gd,"p2")).toEqual({base:5,attachments:0,spaces:0,maximum:5});
 const blockAt=captured.events.findIndex(e=>e.type==="control-changed" && e.element==="block"),cardAt=captured.events.findIndex(e=>e.type==="control-changed" && e.element==="control-card");
 expect(blockAt).toBeGreaterThanOrEqual(0);expect(cardAt).toBeGreaterThan(blockAt);
 expect(captured.events[cardAt]).toEqual({type:"control-changed",element:"control-card",elementId:cardId,cardId,toOwnerId:"p1"});
 golden({initial,controlled:snapshot(f.s),options:availableActions(f.s,f.gd),view:playerView(f.s,f.gd,"p2"),events:[...opened,captured.events]});
 expect(snapshot(cloneGameState(f.s))).toBe(snapshot(f.s));
});

test("Financial Sector: entrances face Core",()=>{
 const f=fixture();accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});
 // Rotation r turns local edge e toward direction (e+r) mod 6; E1, E3, E5 and E6 face the Core at rotations 3, 1, 5 and 4.
 expect(availableActions(f.s,f.gd)[0]!.responses!.filter(a=>a.optionId!.startsWith("place:0:")).map(a=>a.optionId)).toEqual(["place:0:1","place:0:3","place:0:4","place:0:5"]);
});

test("Financial Sector: the left disc is entered through E5 and touches logo and towers, not the dial",()=>{
 const f=fixture();accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:5"});
 const move=(spaceId:string):Action=>({type:"play-move",pawnId:f.actor,cardId:"move-2",path:[{coord:at,spaceId:"left"},{coord:at,spaceId}]});
 const before=snapshot(f.s);expect(applyActionWithEvents(f.s,f.gd,move("dial")).accepted).toBe(false);expect(snapshot(f.s)).toBe(before);
 for(const spaceId of ["logo","towers"])expect(applyActionWithEvents(cloneGameState(f.s),f.gd,move(spaceId)).accepted).toBe(true);
});

test("Financial Sector: takeover moves the card and its hand size",()=>{
 const f=fixture();open(f);capture(f,f.actor,"worm");f.s.currentPlayer=1;accept(f,{type:"play-move",pawnId:f.target,cardId:"move-1",path:[{coord:at,spaceId:"towers"}]});
 const r=capture(f,f.target,"move-2");
 expect(f.s.cybernet.at(at)!.ownerId).toBe("p2");expect(card(f).ownerId).toBe("p2");expect(card(f).zone).toBe("control");
 expect(handSizeProfile(f.s,f.gd,"p1").maximum).toBe(5);expect(handSizeProfile(f.s,f.gd,"p2")).toEqual({base:5,attachments:0,spaces:0,controlCards:2,maximum:7});
 expect(r.events.filter(e=>e.element==="control-card")).toEqual([{type:"control-changed",element:"control-card",elementId:cardId,cardId,fromOwnerId:"p1",toOwnerId:"p2"}]);
});

test("Financial Sector: victory stops before the card",()=>{
 const f=fixture();f.s.players[0]!.controlMarkersTotal=1;open(f);capture(f,f.actor,"worm");
 expect(f.s.winnerId).toBe("p1");expect(card(f).zone).toBe("common");expect(card(f).ownerId).toBe("");
});

test("Financial Sector: the validator accepts only the printed instruction",()=>{
 const gd=loadDefault("speedrunners"),block=gd.blocks.find(b=>b.id==="financial-sector")!;validateBlockControlCard(block,gd);
 for(const bad of [{kind:"gain-control-card" as const,amount:1},{kind:"gain-control-card" as const,target:"towers"},{kind:"gain-control-card" as const,optional:true as const}]){
  const copy:Block={...block,effects:{underControl:bad}};expect(()=>validateBlockControlCard(copy,gd)).toThrow(/under-control timing/);
 }
 expect(()=>validateBlockControlCard({...block,effects:{inCybernet:{kind:"gain-control-card"}}},gd)).toThrow(/under-control timing/);
 expect(()=>validateBlockControlCard(block,{...gd,controlCards:gd.controlCards!.filter(c=>c.id!==cardId)})).toThrow("block financial-sector needs exactly one control card for its gain-control-card effect");
});
