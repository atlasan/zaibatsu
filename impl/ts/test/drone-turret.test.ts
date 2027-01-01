import {test,expect} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import {newGame,applyActionWithEvents,advancePhase,availableActions,snapshot,cloneGameState,playerView,eventsForPlayer,grantBonusCounters,effectiveMovementOptions,handSizeProfile,useMarkerAllocations,gainPawnControl,eliminatePawn,type Action} from "../src/engine/index.ts";

function fixture(){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";
 s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 const take=(i:number,id:string)=>{const at=s.deck.indexOf(id);if(at<0)throw new Error(id);s.deck.splice(at,1);s.players[i]!.hand.push(id);};
 for(const id of ["dj","move-2","worm","move-1","move-1","servocanon"])take(0,id);
 for(const id of ["move-2","move-1","dummy"])take(1,id);
 grantBonusCounters(s,"p1",1);s.blockPile=s.blockPile.filter(id=>id!=="military-development");s.blockPile.push("military-development");
 return {gd,s,take,actor:s.players[0]!.pawnId,target:s.players[1]!.pawnId};
}
function accept(f:ReturnType<typeof fixture>,a:Action){const r=applyActionWithEvents(f.s,f.gd,a);if(!r.accepted)throw new Error(r.error);return r;}
function reject(f:ReturnType<typeof fixture>,a:Action){const before=snapshot(f.s),rng=f.s.rng.clone();expect(applyActionWithEvents(f.s,f.gd,a).accepted).toBe(false);expect(snapshot(f.s)).toBe(before);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));}
function prepare(f:ReturnType<typeof fixture>){
 const events=[];events.push(accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"}).events);
 expect(f.s.reserve).toContain("drone-turret");events.push(accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:5"}).events);
 expect(f.s.cybernet.pawnById("drone-turret")).toBeUndefined();events.push(accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-2",path:[{coord:{q:1,r:0},spaceId:"hand"},{coord:{q:1,r:0},spaceId:"drone-turret"}]}).events);
 f.s.rng=newRng(5);events.push(accept(f,{type:"play-icebreak-block",pawnId:f.actor,cardId:"worm",coord:{q:1,r:0}}).events);return events;
}
function turn(f:ReturnType<typeof fixture>){for(const c of [()=>advancePhase(f.s,f.gd),()=>applyActionWithEvents(f.s,f.gd,{type:"recycle"}),()=>advancePhase(f.s,f.gd),()=>advancePhase(f.s,f.gd)]){const r=c();if(!r.accepted)throw new Error(r.error);}}
function approach(f:ReturnType<typeof fixture>){turn(f);return accept(f,{type:"play-move",pawnId:f.target,cardId:"move-2",path:[{coord:{q:1,r:0},spaceId:"hand"},{coord:{q:1,r:0},spaceId:"drone-turret"}]});}
function roll(f:ReturnType<typeof fixture>,cardId="move-1"){return accept(f,{type:"roll-delete",playerId:"p1",pawnId:"drone-turret",cardId});}
function inventory(f:ReturnType<typeof fixture>){return [...f.s.deck,...f.s.discard,...f.s.playedCards??[],...f.s.players.flatMap(p=>p.hand),...f.s.cybernet.pawns.flatMap(p=>(p.attachments??[]).map(a=>a.cardId))].sort();}
function evidence(){const f=fixture(),initial=snapshot(f.s),deployed=prepare(f),controlled=snapshot(f.s),entered=approach(f),before=snapshot(f.s),options=availableActions(f.s,f.gd,"p1"),view=playerView(f.s,f.gd,"p1"),rolled=roll(f),pending=snapshot(f.s),assignmentOptions=availableActions(f.s,f.gd,"p1"),assigned=accept(f,{type:"assign-delete",playerId:"p1",targetIds:[f.target]});return {initial,controlled,before,options,view,pending,assignmentOptions,finished:snapshot(f.s),events:[...deployed,entered.events,rolled.events,assigned.events],spectator:eventsForPlayer(f.s,rolled.events)};}

test("Military Development / Drone Turret: bilingual facts, ordinary deployment and controller-owned off-turn public combat share byte evidence",()=>{
 const f=fixture(),b=f.gd.blocks.find(b=>b.id==="military-development")!,p=f.gd.pawns.find(p=>p.id==="drone-turret")!;
 expect(b.edges).toEqual([true,true,true,false,true,false]);expect(b.boundarySpaces).toEqual([["upper-right"],["right"],["lower-right"],[],["hand"],[]]);expect(b.iceFaces).toEqual([5,6]);expect(b.bonusCorners).toEqual([true,true,true,true,false,true]);expect(b.nonPlayableZoneIds).toEqual(["h2","h6"]);expect(b.spaces!.map(s=>[s.id,s.zoneIds,s.capacity])).toEqual([["hand",["h7"],1],["drone-turret",["h1"],"unlimited"],["right",["h4"],1],["upper-right",["h3"],1],["lower-right",["h5"],1]]);expect(b.spaces![0]!.modifier).toEqual({kind:"hand-size",amount:1});expect(p.class).toEqual(["drone"]);expect(p.defense).toEqual([1,2,3,4,5,6].map(value=>({value,shielded:value<=4})));expect(p.iceFaces).toEqual([1,4]);expect(p.abilities).toEqual([{ability:"delete",activation:"card",skulls:1}]);expect(p.abilityTurn).toBe("any-player-turn");expect(p.slots).toEqual(["module"]);expect(p.movement.activation).toBe("none");const url=new URL("../../../golden/drone-turret.json",import.meta.url);if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(evidence()));expect(evidence()).toEqual(JSON.parse(readFileSync(url,"utf8")));
});
test("Drone Turret: off-turn roll and assignment retain the active turn and pay only the controller's card",()=>{
 const f=fixture();prepare(f);approach(f);const cards=inventory(f),otherHand=[...f.s.players[1]!.hand],rng=f.s.rng.clone();const r=roll(f);expect(r.events.find(e=>e.type==="roll")!.roll).toEqual([3]);expect(f.s.pendingAttack!.playerId).toBe("p1");expect(f.s.currentPlayer).toBe(1);expect(f.s.phase).toBe("action");expect(f.s.players[1]!.hand).toEqual(otherHand);expect(f.s.playedCardOwners).toEqual(["p2","p1"]);
 reject(f,{type:"assign-delete",playerId:"p2",targetIds:[f.target]});reject(f,{type:"assign-delete",targetIds:[f.target]});reject(f,{type:"roll-delete",playerId:"p1",pawnId:"drone-turret",cardId:"move-1"});reject(f,{type:"assign-delete",playerId:"p1",targetIds:["missing"]});expect(advancePhase(f.s,f.gd).accepted).toBe(false);expect(availableActions(f.s,f.gd,"p2")).toEqual([]);
 accept(f,{type:"assign-delete",playerId:"p1",targetIds:[f.target]});expect(f.s.eliminated).toContain(f.target);expect(f.s.currentPlayer).toBe(1);expect(f.s.phase).toBe("action");expect(inventory(f)).toEqual(cards);expect(f.s.rng.clone().intn(100000)).not.toBe(rng.intn(100000));
});
test("Drone Turret: pure off-turn options expose only permitted abilities and respect hidden hands",()=>{
 const f=fixture();prepare(f);approach(f);const before=snapshot(f.s),rng=f.s.rng.clone(),opts=availableActions(f.s,f.gd,"p1");expect(opts.length).toBeGreaterThan(0);expect(opts.every(o=>o.action.playerId==="p1" && o.action.pawnId==="drone-turret" && ["roll-delete","play-delete"].includes(o.action.type))).toBe(true);const v=playerView(f.s,f.gd,"p1");expect(v.options).toEqual(opts);expect(v.players[1]!.hand.cards).toEqual([]);expect(playerView(f.s,f.gd,"").options).toEqual([]);expect(snapshot(f.s)).toBe(before);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));opts[0]!.action.pawnId="changed";expect(availableActions(f.s,f.gd,"p1")[0]!.action.pawnId).toBe("drone-turret");
});
test("Drone Turret: permission grants no pawn, native/free ability, movement, attachment or turn control",()=>{
 const f=fixture();prepare(f);approach(f);for(const a of [{type:"pass"},{type:"recycle"},{type:"place-marker"},{type:"play-search",pawnId:f.actor,cardId:"move-1"},{type:"roll-delete",pawnId:f.actor,cardId:"move-1"},{type:"roll-delete",pawnId:"drone-turret"},{type:"search",pawnId:"drone-turret"},{type:"play-search",pawnId:"drone-turret",cardId:"move-1"},{type:"play-icebreak-block",pawnId:"drone-turret",cardId:"move-1",coord:{q:1,r:0}},{type:"attach-pawn",targetId:"drone-turret",cardId:"servocanon"},{type:"play-move",pawnId:"drone-turret",cardId:"move-1",path:[]},{type:"roll-delete",pawnId:"drone-turret",cardId:"worm"},{type:"roll-delete",pawnId:"drone-turret",cardId:"move-1",joint:true}] as Action[])reject(f,{...a,playerId:"p1"});reject(f,{type:"roll-delete",playerId:"p2",pawnId:"drone-turret",cardId:"move-1"});
});
test("Drone Turret: permission works between completed actions in every turn phase, retaining the paid face-up card",()=>{
 for(const phase of ["beginning","action","recycle","end"] as const){const f=fixture();prepare(f);approach(f);f.s.phase=phase;const beforeHand=f.s.players[0]!.hand.length;roll(f);expect(f.s.players[0]!.hand.length).toBe(beforeHand-1);expect(f.s.playedCards).toContain("move-1");expect(f.s.playedCardOwners!.at(-1)).toBe("p1");accept(f,{type:"assign-delete",playerId:"p1",targetIds:[""]});expect(f.s.phase).toBe(phase);expect(f.s.currentPlayer).toBe(1);expect(availableActions(f.s,f.gd,"p1").some(o=>o.action.type==="roll-delete")).toBe(true);if(phase==="recycle")expect(availableActions(f.s,f.gd,"p2")[0]!.action.type).toBe("recycle");}
});
test("Drone Turret: each controller recycles only their face-up cards, including duplicate physical definitions",()=>{
 const f=fixture();prepare(f);approach(f);roll(f);accept(f,{type:"assign-delete",playerId:"p1",targetIds:[""]});roll(f);accept(f,{type:"assign-delete",playerId:"p1",targetIds:[""]});expect(f.s.playedCards).toEqual(["move-2","move-1","move-1"]);const cards=inventory(f);expect(advancePhase(f.s,f.gd).accepted).toBe(true);accept(f,{type:"recycle"});expect(f.s.playedCards).toEqual(["move-1","move-1"]);expect(f.s.playedCardOwners).toEqual(["p1","p1"]);expect(inventory(f)).toEqual(cards);for(let i=0;i<2;i++)expect(advancePhase(f.s,f.gd).accepted).toBe(true);expect(f.s.currentPlayer).toBe(0);expect(f.s.playedCards).toEqual(["move-1","move-1"]);expect(advancePhase(f.s,f.gd).accepted).toBe(true);accept(f,{type:"recycle"});expect(f.s.playedCards).toEqual([]);expect(f.s.playedCardOwners).toBeUndefined();expect(inventory(f)).toEqual(cards);
});
test("Drone Turret: ongoing Search and rolled movement choices cannot be interrupted",()=>{
 const f=fixture();prepare(f);approach(f);accept(f,{type:"play-search",pawnId:f.target,cardId:"move-1"});reject(f,{type:"roll-delete",playerId:"p1",pawnId:"drone-turret",cardId:"move-1"});expect(availableActions(f.s,f.gd,"p1")).toEqual([]);expect(f.s.pendingChoice!.kind).toBe("place-block");
 const g=fixture();prepare(g);approach(g);const p=g.gd.pawns.find(p=>p.id===g.target)!;p.movement={type:"d6",activation:"once-per-turn"};accept(g,{type:"roll-movement",pawnId:g.target});reject(g,{type:"roll-delete",playerId:"p1",pawnId:"drone-turret",cardId:"move-1"});expect(g.s.pendingChoice!.kind).toBe("move-path");
});
test("Drone Turret: defending Dummy gets its own authorized window after the controller assigns the public roll",()=>{
 const f=fixture();prepare(f);approach(f);grantBonusCounters(f.s,"p2",1);accept(f,{type:"attach-pawn",cardId:"dummy",targetId:f.target});roll(f);accept(f,{type:"assign-delete",playerId:"p1",targetIds:[f.target]});expect(f.s.pendingChoice).toMatchObject({kind:"prevent-elimination",playerId:"p2"});reject(f,{type:"resolve-choice",playerId:"p1",choiceId:f.s.pendingChoice!.id,optionId:"prevent"});reject(f,{type:"roll-delete",playerId:"p1",pawnId:"drone-turret",cardId:"move-1"});const response=availableActions(f.s,f.gd,"p2")[0]!.responses!.find(a=>a.optionId==="prevent")!;accept(f,response);expect(f.s.cybernet.pawnById(f.target)).toBeDefined();expect(f.s.currentPlayer).toBe(1);expect(f.s.phase).toBe("action");expect(f.s.pendingAttack).toBeUndefined();
});
test("Drone Turret: a Module free Delete is independent of paid Delete and resets only at its current controller beginning",()=>{
 const f=fixture();prepare(f);accept(f,{type:"attach-pawn",targetId:"drone-turret",cardId:"servocanon"});approach(f);accept(f,{type:"roll-delete",playerId:"p1",pawnId:"drone-turret"});accept(f,{type:"assign-delete",playerId:"p1",targetIds:["",""]});reject(f,{type:"roll-delete",playerId:"p1",pawnId:"drone-turret"});roll(f);accept(f,{type:"assign-delete",playerId:"p1",targetIds:["",""]});expect(useMarkerAllocations(f.s).filter(m=>m.pawnId==="drone-turret" && m.ability==="delete")).toHaveLength(1);turn(f);expect(useMarkerAllocations(f.s).filter(m=>m.pawnId==="drone-turret")).toEqual([]);expect(f.s.players[0]!.bonusCounters).toBe(0);
});
test("Military Development: hand-space benefit follows stopped pawns, and the immobile Turret can only be relocated by an explicit effect",()=>{
 const f=fixture();prepare(f);const p=f.gd.pawns.find(p=>p.id==="drone-turret")!;expect(effectiveMovementOptions(f.gd,p,[])).toEqual([]);reject(f,{type:"play-move",pawnId:p.id,cardId:"move-1",path:[]});expect(handSizeProfile(f.s,f.gd,"p1").spaces).toBe(0);accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-1",path:[{coord:{q:1,r:0},spaceId:"hand"}]});expect(handSizeProfile(f.s,f.gd,"p1").spaces).toBe(1);expect(handSizeProfile(f.s,f.gd,"p2").spaces).toBe(0);f.s.cybernet.pawnById(f.actor)!.spaceId="drone-turret";f.s.cybernet.pawnById(p.id)!.spaceId="hand";expect(handSizeProfile(f.s,f.gd,"p1").spaces).toBe(1);reject(f,{type:"move-steps",pawnId:p.id,path:[{coord:{q:1,r:0},spaceId:"drone-turret"}]});
});
test("Drone Turret: permission follows pawn control, elimination releases it, and clone/view ownership is detached",()=>{
 const f=fixture();prepare(f);approach(f);gainPawnControl(f.s,f.gd,"drone-turret","p2");expect(availableActions(f.s,f.gd,"p1")).toEqual([]);reject(f,{type:"roll-delete",playerId:"p1",pawnId:"drone-turret",cardId:"move-1"});accept(f,{type:"roll-delete",pawnId:"drone-turret",cardId:"move-1"});accept(f,{type:"assign-delete",targetIds:[""]});const copy=cloneGameState(f.s);copy.playedCardOwners![0]="changed";const view=playerView(f.s,f.gd,"p2");view.playedCardOwners![0]="changed";expect(f.s.playedCardOwners![0]).toBe("p2");const cards=inventory(f);expect(eliminatePawn(f.s,"drone-turret",f.gd)).toBe(true);expect(f.s.reserve).toContain("drone-turret");expect(f.s.controlCards!.find(c=>c.subject.id==="drone-turret")).toMatchObject({zone:"common",ownerId:""});expect(inventory(f)).toEqual(cards);
});
test("Drone Turret: unsupported permission, finished games and corrupt played ownership reject without state/RNG changes",()=>{
 const f=fixture();const p=f.gd.pawns.find(p=>p.id==="drone-turret")!;(p as any).abilityTurn="all-actions";expect(()=>newGame({data:f.gd,allowProvisional:true,playerNames:["A","B"],seed:42})).toThrow(/permission/);
 const g=fixture();prepare(g);approach(g);g.s.winnerId="p2";reject(g,{type:"roll-delete",playerId:"p1",pawnId:"drone-turret",cardId:"move-1"});expect(availableActions(g.s,g.gd,"p1")).toEqual([]);
 const h=fixture();prepare(h);approach(h);h.s.playedCardOwners=[];reject(h,{type:"roll-delete",playerId:"p1",pawnId:"drone-turret",cardId:"move-1"});
});

test("Military Development: malformed deployment rolls back payment and victory stops before placing the Turret",()=>{
 const f=fixture();accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});expect(availableActions(f.s,f.gd)[0]!.responses!.filter(a=>a.optionId?.startsWith("place:0:")).map(a=>a.optionId)).toEqual(["place:0:1","place:0:2","place:0:3","place:0:5"]);accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:5"});accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-2",path:[{coord:{q:1,r:0},spaceId:"hand"},{coord:{q:1,r:0},spaceId:"drone-turret"}]});f.s.controlCards=f.s.controlCards!.filter(c=>c.subject.id!=="drone-turret");f.s.rng=newRng(5);reject(f,{type:"play-icebreak-block",pawnId:f.actor,cardId:"worm",coord:{q:1,r:0}});
 const g=fixture();g.s.players[0]!.controlMarkersTotal=1;prepare(g);expect(g.s.winnerId).toBe("p1");expect(g.s.cybernet.pawnById("drone-turret")).toBeUndefined();expect(g.s.reserve).toContain("drone-turret");expect(g.s.controlCards!.find(c=>c.subject.id==="drone-turret")).toMatchObject({zone:"common",ownerId:""});
});

test("Military Development: the right-hand discs are entered through E1 and E3 and touch right and the Turret home, not the hand space",()=>{
 for(const [rotation,entry] of [[3,"upper-right"],[1,"lower-right"]] as const){
  const f=fixture(),coord={q:1,r:0};accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:`place:0:${rotation}`});
  const move=(spaceId:string):Action=>({type:"play-move",pawnId:f.actor,cardId:"move-2",path:[{coord,spaceId:entry},{coord,spaceId}]});
  reject(f,move("hand"));for(const spaceId of ["right","drone-turret"])expect(applyActionWithEvents(cloneGameState(f.s),f.gd,move(spaceId)).accepted).toBe(true);
 }
});
