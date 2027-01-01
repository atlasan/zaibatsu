import {test,expect} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import {newGame,applyActionWithEvents,snapshot,availableActions,gainPawnControl,type Action,type EngineEvent} from "../src/engine/index.ts";
import {MARKER_SACRIFICE_BATCH} from "../src/engine/marker-sacrifices.ts";

// Mirrors impl/go/internal/engine/hacktivism_test.go: p1 holds Idoru's card marker and controls the Core; p2 controls
// the block at 0,1, with one additional marker when extra is set. Hacktivism is the next block drawn.
function fixture(extra:boolean) {
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 const take=(i:number,id:string)=>{const at=s.deck.indexOf(id);if(at<0)throw new Error(id);s.deck.splice(at,1);s.players[i]!.hand.push(id);};for(const id of ["dj","move-1","move-1","octagon-dex"])take(0,id);for(const id of ["dummy","worm"])take(1,id);
 s.blockPile=s.blockPile.filter(id=>id!=="idoru" && id!=="chiba-city");s.blockPile.push("chiba-city");s.cybernet.blocks.push({blockId:"idoru",coord:{q:0,r:1},rotation:0});s.reserve=s.reserve!.filter(id=>id!=="idoru");s.cybernet.placePawn({pawnId:"idoru",ownerId:"",coord:{q:0,r:1},spaceId:"idoru"});gainPawnControl(s,gd,"idoru","p1");
 const target=s.players[1]!.pawnId;s.cybernet.removePawn(target);s.eliminated.push(target);
 s.blockPile=s.blockPile.filter(b=>b!=="hacktivism");s.blockPile.push("hacktivism");
 s.cybernet.at({q:0,r:0})!.ownerId="p1";s.players[0]!.controlMarkersPlaced++;
 const block=s.cybernet.at({q:0,r:1})!;block.ownerId="p2";s.players[1]!.controlMarkersPlaced++;if(extra){block.extraMarkers=1;s.players[1]!.controlMarkersPlaced++;}
 const actor=s.players[0]!.pawnId,command=(a:Action)=>applyActionWithEvents(s,gd,a);
 return {gd,s,actor,command};
}
function place(f:ReturnType<typeof fixture>) {expect(f.command({type:"play-search",pawnId:f.actor,cardId:"dj"}).accepted).toBe(true);expect(f.command({type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:0"}).accepted).toBe(true);}
function reject(f:ReturnType<typeof fixture>,a:Action) {const before=snapshot(f.s),rng=f.s.rng.clone();expect(f.command(a).accepted).toBe(false);expect(snapshot(f.s)).toBe(before);expect(f.s.rng.clone().intn(10000)).toBe(rng.clone().intn(10000));}
const has=(events:EngineEvent[],want:Partial<EngineEvent>)=>events.some(e=>e.type===want.type && e.playerId===want.playerId && e.element===want.element && e.elementId===want.elementId && e.fromOwnerId===want.fromOwnerId && e.toOwnerId===want.toOwnerId);

test("Hacktivism: every player sacrifices one placed marker",()=>{
 const f=fixture(true);expect(f.s.players.map(p=>p.controlMarkersPlaced)).toEqual([2,2]);place(f);
 const batch=f.s.pendingBlockSacrifices!;expect(batch.kind).toBe(MARKER_SACRIFICE_BATCH);expect(batch.blockId).toBe("hacktivism");expect(batch.decisions.map(d=>d.candidateMarkerIds)).toEqual([["block:0,0","control-card:idoru-control"],["block:0,1"]]);
 const p1=batch.decisions[0]!.id,p2=batch.decisions[1]!.id,options=availableActions(f.s,f.gd,"p2");expect(options).toHaveLength(1);expect(options[0]!.responses!.map(r=>r.targetId)).toEqual(["block:0,1"]);
 // Another player's marker, an unknown location and the wrong decision all reject without changing anything.
 reject(f,{type:"resolve-choice",playerId:"p2",choiceId:p2,optionId:"sacrifice",targetId:"block:0,0"});
 reject(f,{type:"resolve-choice",playerId:"p2",choiceId:p2,optionId:"sacrifice",targetId:"control-card:missing"});
 reject(f,{type:"resolve-choice",playerId:"p2",choiceId:p1,optionId:"sacrifice",targetId:"block:0,1"});
 const first=f.command({type:"resolve-choice",playerId:"p2",choiceId:p2,optionId:"sacrifice",targetId:"block:0,1"});expect(first.accepted).toBe(true);expect(f.s.pendingBlockSacrifices).toBeDefined();expect(f.s.cybernet.at({q:0,r:1})!.extraMarkers).toBe(1);
 expect(has(first.events,{type:"marker-sacrifice-selected",playerId:"p2",elementId:"block:0,1"})).toBe(true);
 const last=f.command({type:"resolve-choice",playerId:"p1",choiceId:p1,optionId:"sacrifice",targetId:"control-card:idoru-control"});expect(last.accepted).toBe(true);expect(f.s.pendingBlockSacrifices).toBeUndefined();expect(f.s.pendingChoice).toBeUndefined();
 // Freeside-style extra marker goes first; the block stays p2's. Idoru's card marker returns, but p1 keeps Idoru.
 const b=f.s.cybernet.at({q:0,r:1})!;expect(b.ownerId).toBe("p2");expect(b.extraMarkers??0).toBe(0);expect(f.s.players[1]!.controlMarkersPlaced).toBe(1);
 expect(f.s.controlCardMarkers??[]).toEqual([]);expect(f.s.players[0]!.controlMarkersPlaced).toBe(1);expect(f.s.cybernet.pawnById("idoru")!.ownerId).toBe("p1");expect(f.s.cybernet.at({q:0,r:0})!.ownerId).toBe("p1");
 expect(has(last.events,{type:"control-marker-returned",playerId:"p2",element:"block",elementId:"0,1"})).toBe(true);expect(has(last.events,{type:"control-marker-returned",playerId:"p1",element:"control-card",elementId:"idoru-control"})).toBe(true);
});

test("Hacktivism: the last block marker leaves it uncontrolled and players without markers are skipped",()=>{
 const f=fixture(false);delete f.s.cybernet.at({q:0,r:0})!.ownerId;f.s.controlCardMarkers=[];f.s.players[0]!.controlMarkersPlaced=0;place(f);
 const batch=f.s.pendingBlockSacrifices!;expect(batch.decisions.map(d=>d.playerId)).toEqual(["p2"]);expect(f.s.pendingChoice!.playerId).toBe("p2");
 const r=f.command({type:"resolve-choice",playerId:"p2",choiceId:batch.decisions[0]!.id,optionId:"sacrifice",targetId:"block:0,1"});expect(r.accepted).toBe(true);expect(f.s.cybernet.at({q:0,r:1})!.ownerId).toBeUndefined();expect(f.s.players[1]!.controlMarkersPlaced).toBe(0);
 expect(r.events.some(e=>e.type==="control-changed" && e.element==="block" && e.elementId==="0,1" && e.fromOwnerId==="p2")).toBe(true);
});

test("Hacktivism: with no placed markers no batch opens",()=>{
 const f=fixture(false);delete f.s.cybernet.at({q:0,r:0})!.ownerId;delete f.s.cybernet.at({q:0,r:1})!.ownerId;f.s.controlCardMarkers=[];for(const p of f.s.players)p.controlMarkersPlaced=0;place(f);
 expect(f.s.pendingBlockSacrifices).toBeUndefined();expect(f.s.pendingChoice).toBeUndefined();
});

test("Hacktivism: a completed mission stands outside the Cybernet and keeps its markers",()=>{
 const f=fixture(false);f.s.completedMissions=[{cardId:"wetwork",ownerId:"p1",markers:2},{cardId:"fragged",ownerId:"p2",markers:1}];f.s.players[0]!.controlMarkersPlaced+=2;f.s.players[1]!.controlMarkersPlaced++;place(f);
 expect(f.s.pendingBlockSacrifices!.decisions.map(d=>d.candidateMarkerIds)).toEqual([["block:0,0","control-card:idoru-control"],["block:0,1"]]);
});
