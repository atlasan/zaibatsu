import {test,expect} from "bun:test";
import {readFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import {newGame,applyActionWithEvents,advancePhase,availableActions,snapshot,cloneGameState,playerView,eventsForPlayer,gainPawnControl,grantBonusCounters,eliminatePawn,stepTargets,discardPawnAttachment,pawnTheftResponses,resolvePhaseChoice,type Action} from "../src/engine/index.ts";
import {boundOp,choiceOp} from "../src/engine/ops-registry.ts";
import {resolvePawnTheft} from "../src/engine/pawn-phase-effects.ts";

function fixture(){
 const gd=loadDefault("speedrunners"),s=newGame({data:gd,allowProvisional:true,playerNames:["A","B","C"],seed:42});s.phase="action";s.deck.push(...s.players.flatMap(p=>p.hand));for(const p of s.players)p.hand=[];
 const take=(i:number,id:string)=>{const at=s.deck.indexOf(id);if(at<0)throw new Error(id);s.deck.splice(at,1);s.players[i]!.hand.push(id);};for(const id of ["dj","move-2","worm","move-1"])take(0,id);for(const id of ["move-1","move-1","move-2"])take(1,id);
 s.blockPile=s.blockPile.filter(id=>id!=="pink-district");s.blockPile.push("pink-district");const actor=s.players[0]!.pawnId,target=s.players[1]!.pawnId,command=(a:Action)=>applyActionWithEvents(s,gd,a);return {gd,s,actor,target,command,take};
}
function accept(f:ReturnType<typeof fixture>,a:Action){const r=f.command(a);if(!r.accepted)throw new Error(r.error);return r;}
function reject(f:ReturnType<typeof fixture>,a:Action){const before=snapshot(f.s),rng=f.s.rng.clone(),r=f.command(a);expect(r.accepted).toBe(false);expect(snapshot(f.s)).toBe(before);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));return r;}
function place(f:ReturnType<typeof fixture>){const reveal=accept(f,{type:"play-search",pawnId:f.actor,cardId:"dj"});const placed=accept(f,{type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:"place:0:0"});accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-2",path:[{coord:{q:1,r:0},spaceId:"gynoid"}]});return {reveal,placed};}
function capture(f:ReturnType<typeof fixture>){f.s.rng=newRng(1);return accept(f,{type:"play-icebreak-block",pawnId:f.actor,cardId:"worm",coord:{q:1,r:0}});}
function ready(){const f=fixture();place(f);capture(f);return f;}
function begin(f:ReturnType<typeof fixture>){f.s.phase="beginning";f.s.rng=newRng(11);const r=advancePhase(f.s,f.gd);if(!r.accepted)throw new Error(r.error);return r;}
function response(f:ReturnType<typeof fixture>,targetId?:string):Action{return {type:"resolve-choice",choiceId:f.s.pendingChoice!.id,optionId:targetId?"steal":"skip",...(targetId?{targetId}:{})};}
function inventory(f:ReturnType<typeof fixture>){return [...f.s.deck,...f.s.discard,...f.s.playedCards??[],...f.s.players.flatMap(p=>p.hand),...f.s.cybernet.pawns.flatMap(p=>(p.attachments??[]).map(a=>a.cardId))].sort();}
function evidence(){const f=fixture(),initial=snapshot(f.s),p=place(f),placed=snapshot(f.s),c=capture(f),controlled=snapshot(f.s),start=begin(f),pending=snapshot(f.s),options=availableActions(f.s,f.gd),observer=playerView(f.s,f.gd,"p2"),r=accept(f,response(f,f.target));return {initial,placed,controlled,pending,options,observer,finished:snapshot(f.s),events:[p.reveal.events,p.placed.events,c.events,start.events,r.events],history:{thief:eventsForPlayer(f.s,r.events,"p1"),victim:eventsForPlayer(f.s,r.events,"p2"),other:eventsForPlayer(f.s,r.events,"p3"),spectator:eventsForPlayer(f.s,r.events)}};}

test("Pink District and Gynoid: bilingual records, physical placement and native phase choices share byte evidence",()=>{
 const f=fixture(),b=f.gd.blocks.find(b=>b.id==="pink-district")!,g=f.gd.pawns.find(p=>p.id==="gynoid")!;expect(b.iceFaces).toEqual([2,6]);expect(b.bonusCorners).toEqual([true,false,false,false,true,false]);expect(b.nonPlayableZoneIds).toEqual(["h1"]);expect(b.spaces!.map(s=>s.capacity)).toEqual([2,2,"unlimited"]);expect(b.spaceArrows).toEqual([{from:"gynoid",to:"left"}]);expect(g.class).toEqual(["lovedoll"]);expect(g.iceFaces).toEqual([2,3,4,5]);expect(g.defense).toEqual(Array.from({length:6},(_,i)=>({value:i+1,shielded:i===0})));expect(g.movement.activation).toBe("card");expect(g.abilities).toEqual([]);expect(g.slots).toEqual(["add-on","armor"]);expect(f.s.controlCards!.find(c=>c.subject.id==="gynoid")!.zone).toBe("common");expect(evidence()).toEqual(JSON.parse(readFileSync(new URL("../../../golden/gynoid.json",import.meta.url),"utf8")));
});
test("Gynoid: target previews are pure, count-only and authorize only the beginning controller",()=>{
 const f=ready();begin(f);const before=snapshot(f.s),rng=f.s.rng.clone(),options=availableActions(f.s,f.gd);expect(options[0]!.responses!.map(a=>a.targetId??"skip")).toEqual(["skip",f.actor,f.target]);expect(availableActions(f.s,f.gd,"p2")).toEqual([]);expect(JSON.stringify(options)).not.toContain("move-1");expect(snapshot(f.s)).toBe(before);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));const clone=cloneGameState(f.s);clone.pendingEffects![0]!.scope=undefined;expect(f.s.pendingEffects![0]!.scope).toBe("cybernet");reject(f,{...response(f,f.target),playerId:"p2"});reject(f,response(f,"gynoid"));reject(f,response(f,f.s.players[2]!.pawnId));reject(f,{...response(f),targetId:f.target});reject(f,{...response(f,f.target),cardIds:["move-1"]});reject(f,{...response(f,f.target),choiceId:"stale"});reject(f,{type:"pass"});const phaseBefore=snapshot(f.s);expect(advancePhase(f.s,f.gd).accepted).toBe(false);expect(snapshot(f.s)).toBe(phaseBefore);
});
test("Gynoid: accepted theft transfers one physical duplicate-weighted card and hides its identity from others",()=>{
 const f=ready(),cards=inventory(f);begin(f);const from=[...f.s.players[1]!.hand],rng=f.s.rng.clone(),at=rng.intn(from.length),expected=from[at];const r=accept(f,response(f,f.target));expect(f.s.players[0]!.hand.at(-1)).toBe(expected);from.splice(at,1);expect(f.s.players[1]!.hand).toEqual(from);expect(inventory(f)).toEqual(cards);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));expect(r.events.map(e=>e.type)).toEqual(["choice-resolved","card-stolen","phase-advanced"]);for(const id of ["p1","p2"])expect(eventsForPlayer(f.s,r.events,id).find(e=>e.type==="card-stolen")!.cardId).toBe(expected);for(const id of ["p3",""])expect(eventsForPlayer(f.s,r.events,id).find(e=>e.type==="card-stolen")!.cardId).toBeUndefined();expect(playerView(f.s,f.gd,"p3").players[0]!.hand.cards).toEqual([]);reject(f,response({...f,s:{...f.s,pendingChoice:{id:"old"}}} as any,f.target));
});
test("Gynoid: decline and empty hands consume no randomness; another friendly pawn is a literal legal target",()=>{
 const f=ready();begin(f);const before=[...f.s.players[0]!.hand],rng=f.s.rng.clone(),at=rng.intn(before.length),card=before.splice(at,1)[0]!;before.push(card);const r=accept(f,response(f,f.actor));expect(f.s.players[0]!.hand).toEqual(before);expect(r.events.filter(e=>e.type==="card-stolen")).toHaveLength(1);expect(r.events.some(e=>e.type==="draw")).toBe(false);expect(f.s.rng.clone().intn(100000)).toBe(rng.intn(100000));
 const empty=ready();for(const p of empty.s.players){empty.s.deck.push(...p.hand);p.hand=[];}begin(empty);expect(availableActions(empty.s,empty.gd)[0]!.responses!.map(a=>a.optionId)).toEqual(["skip"]);const noRoll=empty.s.rng.clone();accept(empty,response(empty));expect(empty.s.phase).toBe("action");expect(empty.s.pendingChoice).toBeUndefined();expect(empty.s.rng.clone().intn(100000)).toBe(noRoll.intn(100000));
});
test("Pink District: capture relocates the existing pawn, releases attachments and refunds the old controller",()=>{
 const f=fixture();place(f);f.s.reserve=f.s.reserve!.filter(id=>id!=="gynoid");f.s.cybernet.placePawn({pawnId:"gynoid",ownerId:"",coord:{q:0,r:0},spaceId:"core"});gainPawnControl(f.s,f.gd,"gynoid","p2");grantBonusCounters(f.s,"p2",2);f.take(1,"weapon-gunhed");f.s.currentPlayer=1;accept(f,{type:"attach-pawn",cardId:"weapon-gunhed",targetId:"gynoid",slotRef:"pawn:add-on"});f.s.currentPlayer=0;const cards=inventory(f),r=capture(f),g=f.s.cybernet.pawnById("gynoid")!;expect(g.ownerId).toBe("p1");expect(g.coord).toEqual({q:1,r:0});expect(g.spaceId).toBe("gynoid");expect(g.attachments).toEqual([]);expect(f.s.players[1]!.bonusCounters).toBe(2);expect(f.s.cybernet.pawns.filter(p=>p.pawnId==="gynoid")).toHaveLength(1);expect(inventory(f)).toEqual(cards);const sequence=r.events.filter(e=>["card-discarded","pawn-relocated","control-changed"].includes(e.type) && e.elementId!=="markers").map(e=>e.type);expect(sequence).toEqual(["control-changed","card-discarded","pawn-relocated","control-changed"]);
});
test("Pink District: same-owner placement keeps attachments; invalid physical pools reject with unchanged RNG and final victory stops effects",()=>{
 const f=fixture();place(f);f.s.reserve=f.s.reserve!.filter(id=>id!=="gynoid");f.s.cybernet.placePawn({pawnId:"gynoid",ownerId:"",coord:{q:0,r:0},spaceId:"core"});gainPawnControl(f.s,f.gd,"gynoid","p1");grantBonusCounters(f.s,"p1",2);f.take(0,"weapon-gunhed");accept(f,{type:"attach-pawn",cardId:"weapon-gunhed",targetId:"gynoid",slotRef:"pawn:add-on"});capture(f);expect(f.s.cybernet.pawnById("gynoid")!.attachments![0]!.cardId).toBe("weapon-gunhed");
 const bad=fixture();place(bad);bad.s.controlCards!.find(c=>c.subject.id==="gynoid")!.ownerId="p2";bad.s.rng=newRng(1);reject(bad,{type:"play-icebreak-block",pawnId:bad.actor,cardId:"worm",coord:{q:1,r:0}});
 const win=fixture();place(win);win.s.players[0]!.controlMarkersTotal=1;const r=capture(win);expect(win.s.winnerId).toBe("p1");expect(win.s.reserve).toContain("gynoid");expect(win.s.cybernet.pawnById("gynoid")).toBeUndefined();expect(r.events.some(e=>e.type==="pawn-placed")).toBe(false);
});
test("Gynoid: elimination removes the native trigger, marker cleanup waits for a decision, and simultaneous ordering stays explicit",()=>{
 const f=ready();f.s.players[0]!.oncePerTurnUsed["fixture-spent"]=true;begin(f);expect(f.s.players[0]!.oncePerTurnUsed["fixture-spent"]).toBe(true);accept(f,response(f));expect(f.s.players[0]!.oncePerTurnUsed).toEqual({});eliminatePawn(f.s,"gynoid",f.gd);expect(f.s.reserve).toContain("gynoid");expect(f.s.controlCards!.find(c=>c.subject.id==="gynoid")!.zone).toBe("common");f.s.phase="beginning";expect(advancePhase(f.s,f.gd).accepted).toBe(true);expect(f.s.pendingChoice).toBeUndefined();
 const combined=ready();combined.take(0,"electric-sheep");grantBonusCounters(combined.s,"p1",2);accept(combined,{type:"attach-pawn",cardId:"electric-sheep",targetId:combined.actor,slotRef:"pawn:add-on"});combined.s.phase="beginning";const rng=combined.s.rng.clone(),r=advancePhase(combined.s,combined.gd);
 // The native theft and Electric Sheep are due together: the active player orders them (ADR-0029).
 expect(r.accepted).toBe(true);expect(combined.s.pendingChoice?.kind).toBe("phase-order");expect(combined.s.pendingEffects).toHaveLength(2);expect(combined.s.rng.clone().intn(100000)).toBe(rng.intn(100000));
});
test("Pink District: arrows and normal double capacity stay distinct from the unlimited pawn home",()=>{
 const f=ready();expect(stepTargets(f.gd,f.s.cybernet,{q:1,r:0},"gynoid","gynoid").some(t=>t.spaceId==="left")).toBe(true);expect(stepTargets(f.gd,f.s.cybernet,{q:1,r:0},"left","gynoid").some(t=>t.spaceId==="gynoid")).toBe(false);expect(f.s.cybernet.spaceOccupants({q:1,r:0},"gynoid")).toHaveLength(2);expect(availableActions(f.s,f.gd).some(o=>o.action.pawnId==="gynoid" && o.action.type.includes("search"))).toBe(false);
});

test("Gynoid: malformed native/placement data rejects, and strict construction accepts the ordered native phase effect",()=>{
 for(const field of ["scope","trigger","amount","target","optional"]) {const gd=loadDefault("speedrunners"),e:any=gd.pawns.find(p=>p.id==="gynoid")!.phaseEffects![0];e[field]=field==="amount"?2:field==="optional"?false:"unsupported";expect(()=>newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42})).toThrow(/native pawn phase effect/);}
 const missing=loadDefault("speedrunners");missing.controlCards=missing.controlCards!.filter(c=>c.subject.id!=="gynoid");expect(()=>newGame({data:missing,allowProvisional:true,playerNames:["A","B"],seed:42})).toThrow(/physical control card/);
 const bad=loadDefault("speedrunners");bad.blocks.find(b=>b.id==="pink-district")!.effects={inCybernet:{kind:"place-controlled-pawn",target:"gynoid"}};expect(()=>newGame({data:bad,allowProvisional:true,playerNames:["A","B"],seed:42})).toThrow(/under-control timing/);
 const strict=loadDefault("speedrunners");strict.blocks=strict.blocks.filter(b=>b.isCentralCore);strict.pawns=strict.pawns.filter(p=>p.isStarter || p.id==="gynoid");strict.controlCards=strict.controlCards!.filter(c=>c.isStarter || c.subject.id==="gynoid");for(const p of strict.pawns)p.provisional=false;for(const c of strict.controlCards)c.provisional=false;strict.cards=[];expect(()=>newGame({data:strict,playerNames:["A","B"],seed:42})).not.toThrow(); // ADR-0029 orders native and attached phase effects
});

test("Gynoid: an already face-up hand records public theft identity without using future reveal state",()=>{
 const f=ready();accept(f,{type:"play-move",pawnId:f.actor,cardId:"move-1",path:[{coord:{q:0,r:0},spaceId:"core"}]});f.take(0,"trojan");accept(f,{type:"attach-enemy",cardId:"trojan",pawnId:f.actor,targetId:f.target,slotRef:"pawn:add-on"});begin(f);const r=accept(f,response(f,f.target)),event=r.events.find(e=>e.type==="card-stolen")!;expect(event.cardRevealed).toBe(true);expect(eventsForPlayer(f.s,r.events,"").find(e=>e.type==="card-stolen")!.cardId).toBe(event.cardId);discardPawnAttachment(f.s,f.gd,f.s.cybernet.pawnById(f.target)!,0,[]);expect(playerView(f.s,f.gd,"p3").players[1]!.hand.visibility).toBe("hidden");expect(eventsForPlayer(f.s,r.events,"p3").find(e=>e.type==="card-stolen")!.cardId).toBe(event.cardId);
});

test("Gynoid: ordinary turn handoffs and pawn takeover move the next beginning decision to the new controller",()=>{
 const f=ready(),next=()=>{for(let i=0;i<4;i++){const r=advancePhase(f.s,f.gd);expect(r.accepted).toBe(true);}};
 expect(f.s.pendingChoice).toBeUndefined();next();expect(f.s.currentPlayer).toBe(1);expect(f.s.phase).toBe("action");expect(f.s.pendingChoice).toBeUndefined();
 accept(f,{type:"play-move",pawnId:f.target,cardId:"move-2",path:[{coord:{q:1,r:0},spaceId:"gynoid"}]});f.s.rng=newRng(1);accept(f,{type:"play-icebreak-pawn",pawnId:f.target,cardId:"move-1",targetId:"gynoid"});expect(f.s.cybernet.pawnById("gynoid")!.ownerId).toBe("p2");expect(f.s.pendingChoice).toBeUndefined();
 next();expect(f.s.currentPlayer).toBe(2);expect(f.s.pendingChoice).toBeUndefined();next();expect(f.s.currentPlayer).toBe(0);expect(f.s.pendingChoice).toBeUndefined();next();expect(f.s.currentPlayer).toBe(1);expect(f.s.pendingChoice).toMatchObject({kind:"steal-card",playerId:"p2"});reject(f,{...response(f,f.actor),playerId:"p1"});const r=accept(f,response(f,f.actor));expect(r.events.find(e=>e.type==="card-stolen")).toMatchObject({fromOwnerId:"p1",toOwnerId:"p2"});
});

test("Gynoid: pawn-phase effect and choice dispatch through the op registry",()=>{
 // Mirrors TestPawnPhaseEffectsDispatchThroughStealRandomCardOp (T-DATA-018): the native beginning effect opens its
 // choice through the op bound on pawn-phase, availableActions offers that op choice's responses, and the
 // pending-choice reducer answers it through the registry ahead of its legacy chain. Construction accepts only a bound
 // kind, the pawn-phase shell rejects a stale or mismatched effect, and the attach-phase shell does not answer steal-card.
 const gd=loadDefault("speedrunners");
 gd.pawns.find(p=>p.id==="gynoid")!.phaseEffects![0]!.kind="unbound" as "steal-random-card";
 expect(()=>newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42})).toThrow(/^unsupported native pawn phase effect$/);

 const f=ready();begin(f);
 const effect=f.s.pendingEffects![0]!;
 expect(f.s.pendingChoice).toEqual({id:effect.id,playerId:effect.playerId,kind:"steal-card",effectId:effect.id,pawnId:effect.pawnId,cardId:"",amount:1});
 const answered=choiceOp("steal-card");
 expect(answered?.op).toBe(boundOp("pawn-phase","steal-random-card")!);
 expect(answered?.choice.responses).toBeDefined();expect(answered?.choice.targets).toBeUndefined();
 const options=availableActions(f.s,f.gd);
 expect(options.length).toBe(1);expect(options[0]!.responses).toEqual(pawnTheftResponses(f.s,f.gd));expect(options[0]!.responses!.length).toBeGreaterThanOrEqual(2);

 const before=snapshot(f.s);
 expect(()=>resolvePhaseChoice(f.s,f.gd,f.s.pendingChoice!.id,"steal")).toThrow("unsupported pending phase choice");
 expect(()=>resolvePawnTheft(f.s,f.gd,{type:"resolve-choice",choiceId:"stale",optionId:"skip"},[])).toThrow("unknown or stale pawn theft choice");
 f.s.pendingChoice!.kind="discard-cards"; // answered by an attach-phase op, not the one bound to the effect
 expect(()=>resolvePawnTheft(f.s,f.gd,response(f),[])).toThrow("unknown or stale pawn theft choice");
 f.s.pendingChoice!.kind="steal-card";
 expect(snapshot(f.s)).toBe(before);

 const r=accept(f,response(f,f.target));
 expect(r.events.filter(e=>e.type==="card-stolen").length).toBe(1);
 expect(f.s.pendingChoice).toBeUndefined();expect(f.s.pendingEffects).toBeUndefined();expect(f.s.phase).toBe("action");
});
