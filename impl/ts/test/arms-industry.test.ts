import {test,expect} from "bun:test";
import {readFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import {newGame,applyActionWithEvents,advancePhase,availableActions,snapshot,cloneGameState,playerView,bonusCounterPool,grantBonusCounters,stepTargets,handSizeProfile,applyBlockEffectForTrigger,type Action} from "../src/engine/index.ts";

function fixture(formation=false){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 const take=(i:number,id:string)=>{const at=s.deck.indexOf(id);if(at<0)throw new Error(id);s.deck.splice(at,1);s.players[i]!.hand.push(id);};for(const id of ["dj","move-1","move-1","move-2","worm","dummy"])take(0,id);for(const id of ["move-2","move-1"])take(1,id);
 if(formation){for(const [id,coord] of [["fixture-arms-peer-a",{q:2,r:0}],["fixture-arms-peer-b",{q:2,r:-1}]] as const){gd.blocks.push({...structuredClone(gd.blocks.find(b=>b.isCentralCore)!),id,name:"Synthetic Arms bonus peer",isCentralCore:false,bonusCorners:Array(6).fill(true),provisional:true});s.cybernet.blocks.push({blockId:id,coord:{...coord},rotation:0,ownerId:"p1"});}s.players[0]!.controlMarkersPlaced=2;}
 s.blockPile=s.blockPile.filter(id=>id!=="arms-industry");s.blockPile.push("arms-industry");return {gd,s,take,actor:s.players[0]!.pawnId,target:s.players[1]!.pawnId};
}
function accept(f:ReturnType<typeof fixture>,a:Action){const r=applyActionWithEvents(f.s,f.gd,a);if(!r.accepted)throw new Error(r.error);return r;}
function reject(f:ReturnType<typeof fixture>,a:Action){const before=snapshot(f.s),rng=f.s.rng.clone(),r=applyActionWithEvents(f.s,f.gd,a);expect(r.accepted).toBe(false);expect(snapshot(f.s)).toBe(before);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));return r;}
function reveal(f:ReturnType<typeof fixture>){return accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});}
function place(f:ReturnType<typeof fixture>){return accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:0"});}
function enter(f:ReturnType<typeof fixture>){return accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-1",path:[{coord:{q:1,r:0},spaceId:"hand"}]});}
function capture(f:ReturnType<typeof fixture>,pawnId=f.actor,cardId="worm"){f.s.rng=newRng(5);return accept(f,{type:"play-icebreak-block",pawnId,cardId,coord:{q:1,r:0}});}
function turn(f:ReturnType<typeof fixture>){for(const c of [()=>advancePhase(f.s,f.gd),()=>applyActionWithEvents(f.s,f.gd,{type:"recycle"}),()=>advancePhase(f.s,f.gd),()=>advancePhase(f.s,f.gd)]){const r=c();if(!r.accepted)throw new Error(r.error);}}
function tile(f:ReturnType<typeof fixture>){return f.s.cybernet.at({q:1,r:0})!;}
function inventory(f:ReturnType<typeof fixture>){return [...f.s.deck,...f.s.discard,...f.s.playedCards??[],...f.s.players.flatMap(p=>p.hand),...f.s.cybernet.pawns.flatMap(p=>(p.attachments??[]).map(a=>a.cardId))].sort();}
function evidence(){const f=fixture(true);grantBonusCounters(f.s,"p1",22);const initial=snapshot(f.s),drawn=reveal(f),pending=snapshot(f.s),options=availableActions(f.s,f.gd),placed=place(f),held=snapshot(f.s),view=playerView(f.s,f.gd,"p2"),allocated=bonusCounterPool(f.s),moved=enter(f),captured=capture(f);return {initial,pending,options,held,view,allocated,finished:snapshot(f.s),pool:bonusCounterPool(f.s),events:[drawn.events,placed.events,moved.events,captured.events]};}

test("Arms Industry: bilingual geometry, funded placement, icon-before-block collection and shared physical byte evidence",()=>{
 const f=fixture(),b=f.gd.blocks.find(b=>b.id==="arms-industry")!;expect(b.edges).toEqual([true,false,false,true,true,true]);expect(b.boundarySpaces).toEqual([["upper-right"],[],[],["hand"],["left"],["upper-left"]]);expect(b.iceFaces).toEqual([6]);expect(b.blackIce).toBe(true);expect(b.bonusCorners).toEqual([false,true,true,true,false,true]);expect(b.nonPlayableZoneIds).toEqual(["h1","h4","h5"]);expect(b.spaces!.map(s=>[s.id,s.capacity])).toEqual([["upper-left",1],["upper-right",1],["left",1],["hand",1]]);expect(b.effects).toEqual({inCybernet:{kind:"place-block-bonus",amount:1},underControl:{kind:"collect-block-bonus"}});expect(b.provisional).toBeUndefined();expect(evidence()).toEqual(JSON.parse(readFileSync(new URL("../../../golden/arms-industry.json",import.meta.url),"utf8")));
});
test("Arms Industry: reveal allocates nothing, funded placement holds one public counter and previews are detached and pure",()=>{
 const f=fixture();reveal(f);expect(bonusCounterPool(f.s)!.onBoard).toBe(0);const before=snapshot(f.s),rng=f.s.rng.clone(),options=availableActions(f.s,f.gd);expect(options[0]!.responses!.filter(a=>a.optionId?.startsWith("place:0:")).map(a=>a.optionId)).toEqual(["place:0:0","place:0:3","place:0:4","place:0:5"]);expect(snapshot(f.s)).toBe(before);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));place(f);expect(tile(f).bonusCounter).toEqual({});expect(bonusCounterPool(f.s)).toEqual({supply:24,reserve:23,free:0,invested:0,onBoard:1});const copy=cloneGameState(f.s),view=playerView(f.s,f.gd,"p2");copy.cybernet.at({q:1,r:0})!.bonusCounter!.collectedBy="p1";view.blocks.find(b=>b.blockId==="arms-industry")!.bonusCounter!.collectedBy="p2";expect(tile(f).bonusCounter).toEqual({});expect(view.piles.blockPile).toBe(f.s.blockPile.length);
});
// ADR-0042: with the reserve empty there is no counter to place, so the tile is placed holding none.
test("Arms Industry: an empty reserve places the tile without a counter",()=>{
 const f=fixture();grantBonusCounters(f.s,"p1",24);reveal(f);expect((availableActions(f.s,f.gd)[0]!.responses??[]).length).toBeGreaterThan(0);place(f);expect(tile(f)).toBeDefined();expect(tile(f).bonusCounter).toBeUndefined();
});
test("Arms Industry: simultaneous icon and block allocation requires their combined funding and collects at empty reserve",()=>{
 // ADR-0042: the new icon takes the last counter first, so the block's own counter is not placed.
 const short=fixture(true);grantBonusCounters(short.s,"p1",23);reveal(short);place(short);expect(short.s.cybernet.bonusIcons.length).toBe(1);expect(short.s.cybernet.bonusIcons[0]!.counterPlaced).toBe(true);expect(tile(short).bonusCounter).toBeUndefined();
 const f=fixture(true);grantBonusCounters(f.s,"p1",22);reveal(f);const placed=place(f);expect(placed.events.filter(e=>e.type==="bonus-counter-placed").map(e=>e.element)).toEqual(["bonus-icon","block"]);expect(bonusCounterPool(f.s)).toEqual({supply:24,reserve:0,free:22,invested:0,onBoard:2});enter(f);const r=capture(f);expect(bonusCounterPool(f.s)).toEqual({supply:24,reserve:0,free:24,invested:0,onBoard:0});expect(r.events.filter(e=>e.type==="bonus-collected").map(e=>e.element)).toEqual(["bonus-icon","block"]);expect(tile(f).bonusCounter).toEqual({collectedBy:"p1"});
});
test("Arms Industry: capturing and taking over never mint a second counter or change its first-collector receipt",()=>{
 const f=fixture();reveal(f);place(f);enter(f);capture(f);const cards=inventory(f);expect(f.s.players[0]!.bonusCounters).toBe(1);turn(f);accept(f,{type:"play-move",pawnId:f.target,cardId:"move-2",path:[{coord:{q:1,r:0},spaceId:"hand"},{coord:{q:1,r:0},spaceId:"left"}]});const r=capture(f,f.target,"move-1");expect(r.events.filter(e=>e.type==="bonus-collected")).toEqual([]);expect(tile(f).ownerId).toBe("p2");expect(tile(f).bonusCounter).toEqual({collectedBy:"p1"});expect(f.s.players.map(p=>p.bonusCounters)).toEqual([1,0]);expect(inventory(f)).toEqual(cards);expect(()=>applyBlockEffectForTrigger(f.s,f.gd,{q:1,r:0},"inCybernet")).toThrow(/already been placed/);
});
test("Arms Industry: Black ICE failure retains the block counter and paid card while returning the eliminated starter correctly",()=>{
 const f=fixture();reveal(f);place(f);enter(f);const cards=inventory(f);f.s.rng=newRng(1);const r=accept(f,{type:"play-icebreak-block",pawnId:f.actor,cardId:"worm",coord:{q:1,r:0}});expect(r.events.some(e=>e.type==="elimination")).toBe(true);expect(f.s.eliminated).toContain(f.actor);expect(tile(f).ownerId).toBeUndefined();expect(tile(f).bonusCounter).toEqual({});expect(f.s.playedCards).toContain("worm");expect(inventory(f)).toEqual(cards);expect(bonusCounterPool(f.s)!.onBoard).toBe(1);
});
test("Arms Industry: permitted Dummy response does not collect, reroll or lose the held counter",()=>{
 const f=fixture();grantBonusCounters(f.s,"p1",1);accept(f,{type:"attach-pawn",cardId:"dummy",targetId:f.actor});reveal(f);place(f);enter(f);f.s.rng=newRng(1);accept(f,{type:"play-icebreak-block",pawnId:f.actor,cardId:"worm",coord:{q:1,r:0}});expect(f.s.pendingChoice!.kind).toBe("prevent-elimination");const rng=f.s.rng.clone();reject(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"prevent",playerId:"p2"});accept(f,availableActions(f.s,f.gd)[0]!.responses!.find(a=>a.optionId==="prevent")!);expect(f.s.cybernet.pawnById(f.actor)).toBeDefined();expect(tile(f).bonusCounter).toEqual({});expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));expect(f.s.players[0]!.bonusCounters).toBe(1);
});
test("Arms Industry: missing/corrupt counter rejects a capture atomically after payment/roll would otherwise succeed",()=>{
 const f=fixture();reveal(f);place(f);enter(f);delete tile(f).bonusCounter;f.s.rng=newRng(5);reject(f,{type:"play-icebreak-block",pawnId:f.actor,cardId:"worm",coord:{q:1,r:0}});expect(tile(f).ownerId).toBeUndefined();tile(f).bonusCounter={collectedBy:"unknown"};reject(f,{type:"play-icebreak-block",pawnId:f.actor,cardId:"worm",coord:{q:1,r:0}});
});
test("Arms Industry: immediate marker victory suppresses collection without losing its physical counter",()=>{
 const f=fixture();reveal(f);place(f);enter(f);f.s.players[0]!.controlMarkersTotal=1;const r=capture(f);expect(f.s.winnerId).toBe("p1");expect(tile(f).bonusCounter).toEqual({});expect(f.s.players[0]!.bonusCounters).toBe(0);expect(r.events.some(e=>e.type==="bonus-collected" && e.element==="block")).toBe(false);expect(bonusCounterPool(f.s)!.onBoard).toBe(1);reject(f,{type:"pass"});
});
test("Arms Industry: storage/effect zones are not movement spaces and its negative hand limit follows stopped control",()=>{
 const f=fixture();reveal(f);place(f);enter(f);expect(handSizeProfile(f.s,f.gd,"p1").spaces).toBe(-1);expect(stepTargets(f.gd,f.s.cybernet,{q:1,r:0},"hand",f.actor).map(s=>s.spaceId)).toContain("left");for(const spaceId of ["h1","counter","core","h4","h5"])reject(f,{type:"play-move",pawnId:f.actor,cardId:"move-2",path:[{coord:{q:1,r:0},spaceId}]});accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-1",path:[{coord:{q:1,r:0},spaceId:"left"}]});expect(handSizeProfile(f.s,f.gd,"p1").spaces).toBe(0);
});
test("Arms Industry: malformed effect pairs and disguised official content reject instead of silently ignoring the mechanic",()=>{
 for(const kind of ["missing-collect","wrong-timing","amount","target","optional"]){const f=fixture(),b=f.gd.blocks.find(b=>b.id==="arms-industry")!;if(kind==="missing-collect")delete b.effects!.underControl;if(kind==="wrong-timing")[b.effects!.inCybernet,b.effects!.underControl]=[b.effects!.underControl,b.effects!.inCybernet];if(kind==="amount")(b.effects!.inCybernet as any).amount=2;if(kind==="target")(b.effects!.underControl as any).target="p1";if(kind==="optional")(b.effects!.underControl as any).optional=true;expect(()=>newGame({data:f.gd,allowProvisional:true,playerNames:["A","B"],seed:42})).toThrow();}
 const f=fixture();f.gd.blocks=f.gd.blocks.filter(b=>b.isCentralCore || b.id==="arms-industry");for(const b of f.gd.blocks)delete b.provisional;f.gd.cards=[];f.gd.pawns=f.gd.pawns.filter(p=>p.isStarter);f.gd.controlCards=f.gd.controlCards!.filter(c=>c.isStarter);// ADR-0042 settles reserve shortage, so strict official construction accepts the tile.
 expect(()=>newGame({data:f.gd,playerNames:["A","B"],seed:42})).not.toThrow();
});
