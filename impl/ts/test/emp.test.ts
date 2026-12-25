import {test,expect} from "bun:test";
import {readFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import {newGame,applyActionWithEvents,advancePhase,availableActions,snapshot,gainPawnControl,cloneGameState,eliminatePawn,controlledPawnCount,type Action} from "../src/engine/index.ts";
import {playerView} from "../src/engine/player-view.ts";
import {setPawnControl} from "../src/engine/control.ts";

function fixture(prevention=false,playerNames=["A","B"]) {
 const gd=loadDefault("speedrunners"),worker={...structuredClone(gd.pawns.find(p=>p.isStarter)!),id:"fixture-worker",name:"Synthetic non-Reboot worker",isStarter:false,abilities:[],provisional:true};gd.pawns.push(worker);gd.controlCards!.push({id:"fixture-worker-control",name:worker.name,expansion:"speedrunners",subject:{kind:"pawn",id:worker.id},provisional:true});
 const s=newGame({data:gd,allowProvisional:true,playerNames,seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 const actor=s.players[0]!.pawnId,target=s.players[1]!.pawnId,take=(i:number,id:string)=>{const at=s.deck.indexOf(id);if(at<0)throw new Error(id);s.deck.splice(at,1);s.players[i]!.hand.push(id);},command=(a:Action)=>applyActionWithEvents(s,gd,a);
 for(const id of ["dj","weapon-gunhed","ak-12km","phase-loop"])take(0,id);take(1,prevention?"dummy":"jetpack");s.players[0]!.bonusCounters=6;s.players[1]!.bonusCounters=2;
 for(const [pawnId,ownerId] of [["idoru","p1"],[worker.id,"p2"]]) {s.reserve=s.reserve!.filter(id=>id!==pawnId);s.cybernet.placePawn({pawnId:pawnId!,ownerId:"",coord:{q:0,r:0},spaceId:"core"});gainPawnControl(s,gd,pawnId!,ownerId!);}
 for(const cardId of ["weapon-gunhed","ak-12km","phase-loop"]) {const r=command({type:"attach-pawn",cardId,targetId:actor});if(!r.accepted)throw new Error(r.error);}s.currentPlayer=1;const attached=command({type:"attach-pawn",cardId:prevention?"dummy":"jetpack",targetId:worker.id});if(!attached.accepted)throw new Error(attached.error);s.currentPlayer=0;
 s.blockPile=s.blockPile.filter(id=>id!=="electromagnetic-pulse");s.blockPile.push("electromagnetic-pulse");return {gd,s,actor,target,command};
}
function start(f:ReturnType<typeof fixture>) {const drawn=f.command({type:"play-search",pawnId:f.actor,cardId:"dj"});if(!drawn.accepted)throw new Error(drawn.error);const revealed=JSON.parse(snapshot(f.s)),placed=f.command({type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:0"});if(!placed.accepted)throw new Error(placed.error);return {drawn,revealed,placed};}
function response(f:ReturnType<typeof fixture>,playerId:string,targetId:string):Action {const d=f.s.pendingBlockSacrifices!.decisions.find(d=>d.playerId===playerId)!;return {type:"resolve-choice",playerId,choiceId:d.id,optionId:"sacrifice",targetId};}
function reject(f:ReturnType<typeof fixture>,a:Action) {const before=snapshot(f.s),rng=f.s.rng.clone(),r=f.command(a);expect(r.accepted).toBe(false);expect(snapshot(f.s)).toBe(before);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));return r;}
function cards(f:ReturnType<typeof fixture>) {return [...f.s.deck,...f.s.discard,...f.s.playedCards??[],...f.s.players.flatMap(p=>p.hand),...f.s.cybernet.pawns.flatMap(p=>(p.attachments??[]).map(a=>a.cardId))].sort();}
function pieces(f:ReturnType<typeof fixture>) {return [...f.s.reserve??[],...f.s.outOfGame??[],...f.s.eliminated,...f.s.cybernet.pawns.map(p=>p.pawnId)].sort();}
function evidence() {const f=fixture(),initial=JSON.parse(snapshot(f.s)),started=start(f),pending=JSON.parse(snapshot(f.s)),options=f.s.players.map(p=>availableActions(f.s,f.gd,p.id));const first=f.command(response(f,"p2","fixture-worker"));if(!first.accepted)throw new Error(first.error);const committed=JSON.parse(snapshot(f.s)),observer=playerView(f.s,f.gd,"p1"),spectator=playerView(f.s,f.gd,"");const last=f.command(response(f,"p1",f.actor));if(!last.accepted)throw new Error(last.error);return {initial,revealed:started.revealed,pending,options,committed,observer,spectator,finished:JSON.parse(snapshot(f.s)),events:[started.drawn.events,started.placed.events,first.events,last.events]};}

test("EMP: bilingual geometry and owner-selected sacrifice share intermediate evidence",()=>{
 const f=fixture(),b=f.gd.blocks.find(b=>b.id==="electromagnetic-pulse")!;expect(b.iceFaces).toEqual([4,5,6]);expect(b.bonusCorners).toEqual([true,true,true,true,false,true]);expect(b.boundarySpaces).toEqual([["danger"],["atom"],["defense"],["globe"],["circuit"],["mask"]]);expect(b.spaces!.map(s=>s.capacity)).toEqual([1,1,1,1,1,1]);expect(b.spaces!.find(s=>s.id==="defense")!.modifier).toEqual({kind:"defense",dice:[{value:2,shielded:false}]});expect(b.spaceArrows).toEqual([{from:"danger",to:"mask"}]);expect(b.effects!.inCybernet).toEqual({kind:"sacrifice-per-player",amount:1,minimumControlledPawns:2});expect(evidence()).toEqual(JSON.parse(readFileSync(new URL("../../../golden/emp.json",import.meta.url),"utf8")));
});
test("EMP: either owner can commit; all removals, refunds and zone changes wait and use stable order",()=>{
 const a=fixture(),b=fixture(),inventory=cards(a),physical=pieces(a);start(a);start(b);const before=snapshot(a.s),rng=a.s.rng.clone();expect(availableActions(a.s,a.gd,"p2")[0]!.responses).toHaveLength(2);expect(playerView(a.s,a.gd,"p2").pendingChoice!.playerId).toBe("p2");expect(snapshot(a.s)).toBe(before);
 const first=a.command(response(a,"p2","fixture-worker"));expect(first.accepted).toBe(true);expect(first.events.some(e=>e.type==="elimination")).toBe(false);expect(a.s.cybernet.pawnById("fixture-worker")).toBeDefined();expect(a.s.players[1]!.bonusCounters).toBe(1);expect(playerView(a.s,a.gd,"").blockSacrifices!.decisions[1]!.pawnId).toBe("fixture-worker");expect(availableActions(a.s,a.gd,"p2")).toEqual([]);
 const clone=cloneGameState(a.s);clone.pendingBlockSacrifices!.decisions[0]!.candidatePawnIds[0]="changed";expect(snapshot(a.s)).not.toBe(snapshot(clone));expect(a.command(response(a,"p1",a.actor)).accepted).toBe(true);expect(b.command(response(b,"p1",b.actor)).accepted).toBe(true);expect(b.command(response(b,"p2","fixture-worker")).accepted).toBe(true);expect(snapshot(a.s)).toBe(snapshot(b.s));expect(a.s.eliminated).toContain(a.actor);expect(a.s.reserve).toContain("fixture-worker");expect(a.s.controlCards!.find(c=>c.subject.id===a.actor)!.zone).toBe("control");expect(a.s.controlCards!.find(c=>c.subject.id==="fixture-worker")!.zone).toBe("common");expect(a.s.players.map(p=>p.bonusCounters)).toEqual([6,2]);expect(a.s.pendingBlockSacrifices).toBeUndefined();expect(cards(a)).toEqual(inventory);expect(pieces(a)).toEqual(physical);expect(a.s.rng.clone().intn(100000)).toBe(rng.intn(100000));
});
test("EMP: ownership, decline, costs, stale responses and interleaving reject without side effects",()=>{
 const f=fixture();start(f);const a=response(f,"p2","fixture-worker");for(const bad of [{...a,playerId:"p1"},{...a,choiceId:"old"},{...a,targetId:f.actor},{...a,targetId:"unknown"},{...a,optionId:"skip"},{...a,cardId:"dj"},{...a,attachmentId:"attachment-1"},{...a,targetIds:[f.target]},{type:"pass"}] as Action[])reject(f,bad);const before=snapshot(f.s);expect(advancePhase(f.s,f.gd).accepted).toBe(false);expect(snapshot(f.s)).toBe(before);expect(f.command(a).accepted).toBe(true);reject(f,a);
 setPawnControl(f.s,"fixture-worker","p1");expect(reject(f,response(f,"p1",f.actor)).error).toContain("committed sacrifice pawn");expect(f.s.cybernet.pawnById(f.actor)).toBeDefined();expect(f.s.players[0]!.bonusCounters).toBe(2);
});
test("EMP: threshold counts retained control, while no affected players need no decision",()=>{
 const f=fixture();eliminatePawn(f.s,f.target,f.gd);expect(controlledPawnCount(f.s,"p2")).toBe(2);start(f);expect(f.s.pendingBlockSacrifices!.decisions[1]!.candidatePawnIds).toEqual(["fixture-worker"]);reject(f,response(f,"p2",f.target));
 const g=fixture();g.gd.blocks.find(b=>b.id==="electromagnetic-pulse")!.effects!.inCybernet= {kind:"sacrifice-per-player",amount:1,minimumControlledPawns:3};start(g);expect(g.s.pendingChoice).toBeUndefined();expect(g.s.pendingBlockSacrifices).toBeUndefined();expect(g.s.cybernet.pawns).toHaveLength(4);
});
test("EMP: a retained-only controller is skipped and protected pawns are ordinary sacrifice candidates",()=>{
 const f=fixture();f.gd.pawns.find(p=>p.id==="fixture-worker")!.abilities=[{ability:"reboot",activation:"card"}];eliminatePawn(f.s,f.target,f.gd);eliminatePawn(f.s,"fixture-worker",f.gd);expect(f.command({type:"play-search",pawnId:f.actor,cardId:"dj"}).accepted).toBe(true);expect(f.command({type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:0"}).accepted).toBe(true);
 // ADR-0040: p2 controls only retained pawns, which are already out of the Cybernet, so p2 has nothing to sacrifice.
 expect(f.s.pendingBlockSacrifices?.decisions.some(d=>d.playerId==="p2")??false).toBe(false);
 const g=fixture(true);start(g);const options=availableActions(g.s,g.gd,"p2")[0]!;expect(options.responses!.map(a=>a.targetId!).sort()).toEqual(["fixture-worker",g.target].sort());expect(options.unresolvedTargets??[]).toEqual([]); /* a sacrifice is not prevented (ADR-0034) */expect(g.command(response(g,"p2",g.target)).accepted).toBe(true);expect(g.command(response(g,"p1","idoru")).accepted).toBe(true);expect(g.s.cybernet.pawnById("fixture-worker")!.attachments![0]!.cardId).toBe("dummy");
});

test("EMP: malformed effect data rejects and strict official construction accepts the settled effect",()=>{
 for(const effect of [{kind:"sacrifice-per-player",amount:2,minimumControlledPawns:2},{kind:"sacrifice-per-player",amount:1,minimumControlledPawns:0},{kind:"sacrifice-per-player",amount:1,minimumControlledPawns:2,target:"p1"}]) {const gd=loadDefault("speedrunners");gd.blocks.find(b=>b.id==="electromagnetic-pulse")!.effects!.inCybernet=effect as any;expect(()=>newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42})).toThrow(/sacrifice descriptor/);}
 const gd=loadDefault("speedrunners");gd.blocks=gd.blocks.filter(b=>b.id==="central-core" || b.id==="electromagnetic-pulse");for(const b of gd.blocks)b.provisional=false;gd.pawns=gd.pawns.filter(p=>p.isStarter);gd.cards=[];gd.controlCards=gd.controlCards!.filter(c=>c.isStarter);
 // ADR-0040 settles the batch order and retained pawns, so strict official construction accepts the effect.
 expect(()=>newGame({data:gd,playerNames:["A","B"],seed:42})).not.toThrow();
});

test("EMP: four-player placement requires only qualifying owners and leaves single-pawn controllers untouched",()=>{
 const f=fixture(false,["A","B","C","D"]),unaffected=f.s.cybernet.pawns.filter(p=>["p3","p4"].includes(p.ownerId)).map(p=>structuredClone(p));start(f);expect(f.s.pendingBlockSacrifices!.decisions.map(d=>d.playerId)).toEqual(["p1","p2"]);for(const id of ["p3","p4"]) {expect(availableActions(f.s,f.gd,id)).toEqual([]);expect(playerView(f.s,f.gd,id).pendingChoice).toBeUndefined();}expect(f.command(response(f,"p1",f.actor)).accepted).toBe(true);expect(f.command(response(f,"p2","fixture-worker")).accepted).toBe(true);expect(f.s.cybernet.pawns.filter(p=>["p3","p4"].includes(p.ownerId))).toEqual(unaffected);
});
