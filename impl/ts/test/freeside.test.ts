// Freeside (SR-BOARD-027). Mirror: impl/go/internal/engine/freeside_test.go.
import {test,expect} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import type {Block} from "../src/domain/types.ts";
import {newGame,applyActionWithEvents,availableActions,snapshot,cloneGameState,playerView,cybernetControlMarkerCount,type Action} from "../src/engine/index.ts";
import {controlMarkerAllocations} from "../src/engine/control-markers.ts";
import {validateExtraControlMarker} from "../src/engine/block-extra-markers.ts";

const at={q:1,r:0};
function fixture(){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 const take=(i:number,id:string)=>{const k=s.deck.indexOf(id);if(k<0)throw new Error(id);s.deck.splice(k,1);s.players[i]!.hand.push(id);};
 for(const id of ["dj","move-1","move-2","worm"])take(0,id);for(const id of ["move-1","move-2"])take(1,id);
 s.blockPile=s.blockPile.filter(id=>id!=="freeside");s.blockPile.push("freeside");
 return {gd,s,actor:s.players[0]!.pawnId,target:s.players[1]!.pawnId};
}
type F=ReturnType<typeof fixture>;
function accept(f:F,a:Action){const r=applyActionWithEvents(f.s,f.gd,a);if(!r.accepted)throw new Error(r.error);return r;}
function open(f:F){const reveal=accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"}),placed=accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:0"}),moved=accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-1",path:[{coord:at,spaceId:"moon"}]});return [reveal.events,placed.events,moved.events];}
function capture(f:F,pawnId:string,cardId:string){f.s.rng=newRng(5);return accept(f,{type:"play-icebreak-block",pawnId,cardId,coord:at});}
function golden(value:unknown){const url=new URL("../../../golden/freeside.json",import.meta.url);if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));}

test("Freeside: bilingual record and extra marker on capture",()=>{
 const f=fixture(),b=f.gd.blocks.find(b=>b.id==="freeside")!;
 expect(b.iceValue).toBe("black");expect(b.blackIce).toBe(true);expect(b.iceFaces).toEqual([6]);expect(b.bonusFragments).toBe(2);expect(b.bonusCorners).toEqual([false,false,true,false,false,true]);expect(b.edges).toEqual([true,true,false,true,false,true]);expect(b.nonPlayableZoneIds).toEqual(["h5","h7"]);expect(b.spaceArrows).toBeUndefined();expect(b.provisional).toBeUndefined();
 expect(b.effects).toEqual({underControl:{kind:"place-additional-control-marker",amount:1,text:"Place an additional control marker on this block."}});
 expect(b.boundarySpaces).toEqual([["tower"],["hand"],[],["moon"],[],["tower"]]);
 expect(b.spaces!.map(s=>[s.id,s.type,s.zoneIds,s.capacity])).toEqual([["tower","normal",["h2","h3"],2],["hand","normal",["h4"],1],["moon","special",["h1","h6"],"unlimited"]]);expect(b.spaces![1]!.modifier).toEqual({kind:"hand-size",amount:-1});
 const initial=snapshot(fixture().s),opened=open(f),captured=capture(f,f.actor,"worm"),pb=f.s.cybernet.at(at)!;
 expect(pb.ownerId).toBe("p1");expect(pb.extraMarkers).toBe(1);expect(f.s.players[0]!.controlMarkersPlaced).toBe(2);expect(f.s.winnerId??"").toBe("");
 expect(controlMarkerAllocations(f.s)).toEqual([{playerId:"p1",kind:"block",elementId:"1,0",amount:2}]);expect(cybernetControlMarkerCount(f.s,"p1")).toBe(2);
 const placedAt=captured.events.findIndex(e=>e.type==="control-marker-placed" && e.element==="block" && e.elementId==="1,0" && e.playerId==="p1" && e.amount===1),changedAt=captured.events.findIndex(e=>e.type==="control-changed" && e.elementId==="1,0");
 expect(placedAt).toBeGreaterThan(changedAt);expect(changedAt).toBeGreaterThanOrEqual(0);
 golden({initial,controlled:snapshot(f.s),options:availableActions(f.s,f.gd),view:playerView(f.s,f.gd,"p2"),events:[...opened,captured.events]});
 const copy=cloneGameState(f.s);expect(copy.cybernet.at(at)!.extraMarkers).toBe(1);expect(snapshot(copy)).toBe(snapshot(f.s));
});

test("Freeside: entrances face Core",()=>{
 const f=fixture();accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});
 // Rotation r turns local edge e toward direction (e+r) mod 6; E1, E2, E4 and E6 face the Core at rotations 3, 2, 0 and 4.
 expect(availableActions(f.s,f.gd)[0]!.responses!.filter(a=>a.optionId!.startsWith("place:0:")).map(a=>a.optionId)).toEqual(["place:0:0","place:0:2","place:0:3","place:0:4"]);
});

test("Freeside: takeover returns both markers",()=>{
 const f=fixture();open(f);capture(f,f.actor,"worm");f.s.currentPlayer=1;accept(f,{type:"play-move",pawnId:f.target,cardId:"move-1",path:[{coord:at,spaceId:"moon"}]});
 const r=capture(f,f.target,"move-2"),pb=f.s.cybernet.at(at)!;
 expect(pb.ownerId).toBe("p2");expect(pb.extraMarkers).toBe(1);expect(f.s.players[0]!.controlMarkersPlaced).toBe(0);expect(f.s.players[1]!.controlMarkersPlaced).toBe(2);
 expect(r.events.some(e=>e.type==="control-marker-placed" && e.playerId==="p2")).toBe(true);
});

test("Freeside: victory timing",()=>{
 const extra=fixture();extra.s.players[0]!.controlMarkersTotal=2;open(extra);capture(extra,extra.actor,"worm");expect(extra.s.winnerId).toBe("p1");expect(extra.s.cybernet.at(at)!.extraMarkers).toBe(1);
 const last=fixture();last.s.players[0]!.controlMarkersTotal=1;open(last);capture(last,last.actor,"worm");expect(last.s.winnerId).toBe("p1");expect(last.s.cybernet.at(at)!.extraMarkers).toBeUndefined();expect(last.s.players[0]!.controlMarkersPlaced).toBe(1);
});

test("Freeside: the validator accepts only the printed instruction",()=>{
 const block=loadDefault("speedrunners").blocks.find(b=>b.id==="freeside")!;validateExtraControlMarker(block);
 for(const bad of [{kind:"place-additional-control-marker" as const,amount:2},{kind:"place-additional-control-marker" as const,amount:1,target:"tower"},{kind:"place-additional-control-marker" as const}]){
  const copy:Block={...block,effects:{underControl:bad}};expect(()=>validateExtraControlMarker(copy)).toThrow(/amount 1/);
 }
 expect(()=>validateExtraControlMarker({...block,effects:{inCybernet:{kind:"place-additional-control-marker",amount:1}}})).toThrow();
});
