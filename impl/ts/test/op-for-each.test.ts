// Effect op `for-each` and `when` predicates (ADR-0027, T-DATA-013).
// Mirrors impl/go/internal/engine/op_for_each_test.go.
import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import type {BlockEffect,CardEffectEntry,EffectNode,GameData,GameState} from "../src/domain/types.ts";
import {applyBlockEffect,applyBlockEffectForTrigger,applyCardEffectsForTrigger,effectLeaves,type EffectResolution} from "../src/engine/effects.ts";
import {bonusCounterPool,controlledPawnCount,newGame,placeBlock,snapshot,validPlacements,type EngineEvent} from "../src/engine/index.ts";
import {forEachActors} from "../src/engine/op-for-each.ts";
import {registeredOp,registeredPredicate} from "../src/engine/ops-registry.ts";
import {runOpVectors} from "./ops-vectors.ts";

const NODE_BLOCK="server-farm",NODE_CARD="move-1";
// Each controlled pawn's controller places Cracker on the source block: the first iteration places it,
// the rest find it on the board (undefined), so the block owner no longer gates the effect.
const blockForEach:EffectNode={op:"for-each",target:"each-controlled-pawn",params:{steps:[{op:"place-pawn",params:{target:"cracker"}}]}};
// Every player takes 2 counters, then 1 more if they control at least 2 pawns.
const cardForEach:CardEffectEntry={op:"for-each",trigger:"on-play",target:"each-player",params:{steps:[{op:"gain-bonus",params:{amount:2}},{op:"gain-bonus",when:{test:"actor-controls-pawns",params:{minimum:2}}}]}};
// A top-level card node guarded by a predicate the playing player fails: it resolves to nothing.
const cardGuarded:CardEffectEntry={op:"gain-bonus",trigger:"on-play",when:{test:"actor-controls-pawns",params:{minimum:3}}};

/** Canonical data with one block slot and the card effects of one card authored as nodes (both mirrors build the same copy). */
function nodeData(inCybernet:BlockEffect=blockForEach,cardEffects:CardEffectEntry[]=[cardForEach,cardGuarded]):GameData{
  const gd=loadDefault("speedrunners");
  return {...gd,
    blocks:gd.blocks.map(b=>b.id===NODE_BLOCK?{...b,effects:{inCybernet}}:b),
    cards:gd.cards.map(c=>c.id===NODE_CARD?{...c,effects:cardEffects}:c)};
}
const construct=(gd:GameData)=>newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});
const constructionError=(gd:GameData):string=>{try{construct(gd);return "ok";}catch(error){return (error as Error).message;}};
/** Places the node block next to the Central Core. */
function placeNodeBlock(s:GameState,gd:GameData){
  const origin={q:0,r:0},placement=validPlacements(s.cybernet,gd,origin,NODE_BLOCK)[0]!;
  return placeBlock(s,origin,placement.dir,gd,NODE_BLOCK,placement.rotation);
}
const leafKinds=(r:EffectResolution|undefined):string[]=>effectLeaves(r).map(leaf=>leaf.kind);
const reserve=(s:GameState):number=>bonusCounterPool(s)!.reserve;

test("op for-each: catalog vectors",()=>{expect(runOpVectors("for-each")).toEqual([]);});

/**
 * Resolves the node block's each-controlled-pawn for-each, then the node card's on-play effects (the each-player
 * for-each and the guarded top-level node), then the same card again with the reserve one counter short of the
 * for-each demand, which gives what the reserve holds (ADR-0042).
 */
function evidence():unknown{
  const gd=nodeData(),s=construct(gd),initial=snapshot(s);
  const pb=placeNodeBlock(s,gd);
  const blockEvents:EngineEvent[]=[];
  const block=applyBlockEffectForTrigger(s,gd,pb.coord,"inCybernet",blockEvents);
  const card=applyCardEffectsForTrigger(s,gd,s.players[0]!.id,NODE_CARD,"on-play");
  const afterCard=snapshot(s);
  // The card's for-each demands 5 (2 + 1 for p1, who now controls two pawns, and 2 for p2): leave 4.
  s.players[1]!.bonusCounters+=reserve(s)-4;
  // ADR-0042: the short reserve gives what it holds, in iteration order.
  const short=applyCardEffectsForTrigger(s,gd,s.players[0]!.id,NODE_CARD,"on-play");
  const amounts=short.flatMap(r=>effectLeaves(r).map(leaf=>(leaf as {amount?:number}).amount??0));
  return {initial,placed:{coord:pb.coord,rotation:pb.rotation},block,blockEvents,blockLeaves:leafKinds(block),
    card,cardLeaves:card.flatMap(leafKinds),afterCard,shortfall:{amounts,reserve:reserve(s)}};
}
test("op for-each: shared golden evidence",()=>{
  const url=new URL("../../../golden/op-for-each.json",import.meta.url),value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});

test("op for-each: iterates the selected actors in order",()=>{
  // Mirrors TestOpForEachIteratesSelectedActorsInOrder.
  const gd=nodeData(),s=construct(gd),pb=placeNodeBlock(s,gd);
  const block=applyBlockEffectForTrigger(s,gd,pb.coord,"inCybernet");
  expect(block?.kind).toBe("for-each");
  const steps=block?.kind==="for-each"?block.steps:[];
  expect(steps).toHaveLength(1);
  // The first controlled pawn's controller (p1) places Cracker.
  expect(steps[0]?.kind==="place-pawn"?[steps[0].pawn.pawnId,steps[0].pawn.ownerId]:[]).toEqual(["cracker","p1"]);
  expect(controlledPawnCount(s,"p1")).toBe(2);
  // The guarded node resolves to nothing; s.players order whoever plays the card.
  const card=applyCardEffectsForTrigger(s,gd,s.players[1]!.id,NODE_CARD,"on-play");
  expect(card.map(r=>r.kind)).toEqual(["for-each"]);
  expect(effectLeaves(card[0])).toEqual([{kind:"gain-bonus",playerId:"p1",amount:2},{kind:"gain-bonus",playerId:"p1",amount:1},{kind:"gain-bonus",playerId:"p2",amount:2}]);
  expect(JSON.stringify({kind:"for-each",steps:[]} satisfies EffectResolution)).toBe(`{"kind":"for-each","steps":[]}`);
  expect(forEachActors(s,"each-controlled-pawn").join(",")).toBe("p1,p1,p2");
});

test("op for-each: a short reserve gives what it holds",()=>{
  // Mirrors TestOpForEachShortReserveGivesWhatItHolds: the iterations pay in order while counters last; the one the
  // reserve cannot cover gives what is left and later ones give nothing (ADR-0042).
  const gd=nodeData(),s=construct(gd);
  // Demand 4 (2 per player; no player controls two pawns): a reserve of 3 pays p1 2 and p2 1.
  s.players[1]!.bonusCounters+=reserve(s)-3;
  const [p1,p2]=s.players.map(p=>p.bonusCounters);
  const card=applyCardEffectsForTrigger(s,gd,s.players[0]!.id,NODE_CARD,"on-play");
  expect(card).toHaveLength(1);
  expect(card[0]?.kind==="for-each"?card[0].steps.length:-1).toBe(2);
  expect(s.players.map(p=>p.bonusCounters)).toEqual([p1!+2,p2!+1]);
  expect(reserve(s)).toBe(0);
});

test("predicate actor-controls-pawns: counts the actor's controlled pawns",()=>{
  // Mirrors TestPredicateActorControlsPawns: an empty actor controls none, and a `when` guards a top-level node
  // and a sequence step at resolution time.
  const gd=nodeData(),s=construct(gd),p=registeredPredicate("actor-controls-pawns");
  expect(p).toBeDefined();
  const cases:Array<[string,number,boolean]>=[["p1",1,true],["p1",2,false],["",1,false],["nobody",1,false]];
  for(const [actor,minimum,want] of cases){
    expect([actor,minimum,p!.test({state:s,data:gd,surface:"block",trigger:"",sourceId:"",actor,events:[]},{minimum})]).toEqual([actor,minimum,want]);
  }
  const placed=construct(gd),pb=placeNodeBlock(placed,gd);
  // The placed block is uncontrolled (actor ""), so its guard fails and place-pawn never runs.
  const r=applyBlockEffect(placed,gd,pb.coord,{op:"place-pawn",when:{test:"actor-controls-pawns",params:{minimum:1}},params:{target:"cracker"}});
  expect(r).toBeUndefined();
  expect(placed.cybernet.pawnById("cracker")).toBeUndefined();
  // A sequence step's guard reads the state the earlier steps left: p1 controls two pawns once
  // place-pawn resolves, so minimum 2 passes and minimum 3 drops the guarded step.
  for(const [minimum,want] of [[2,"place-pawn,gain-bonus"],[3,"place-pawn"]] as const){
    const card:CardEffectEntry={op:"sequence",params:{steps:[{op:"place-pawn",params:{target:"cracker"}},{op:"gain-bonus",when:{test:"actor-controls-pawns",params:{minimum}}}]}};
    const sgd=nodeData(blockForEach,[card]),ss=construct(sgd),spb=placeNodeBlock(ss,sgd);
    const resolved=applyCardEffectsForTrigger(ss,sgd,ss.players[0]!.id,NODE_CARD,"on-play",spb.coord);
    expect([minimum,resolved.length,leafKinds(resolved[0]).join(",")]).toEqual([minimum,1,want]);
  }
});

test("op for-each: reads every guard before resolving",()=>{
  // Mirrors TestOpForEachReadsGuardsBeforeResolving: one for-each reads every step's guard before any step resolves,
  // while a sequence resolves each step (here, each for-each) on the state the earlier left.
  const steps=[{op:"place-pawn",params:{target:"cracker"}},{op:"gain-bonus",when:{test:"actor-controls-pawns",params:{minimum:2}}}];
  const oneForEach:CardEffectEntry={op:"for-each",target:"each-player",params:{steps}};
  const split:CardEffectEntry={op:"sequence",params:{steps:[{op:"for-each",target:"each-player",params:{steps:[steps[0]]}},{op:"for-each",target:"each-player",params:{steps:[steps[1]]}}]}};
  for(const [card,want] of [[oneForEach,"place-pawn"],[split,"place-pawn,gain-bonus"]] as const){
    const gd=nodeData(blockForEach,[card]);
    expect(constructionError(gd)).toBe("ok");
    const s=construct(gd),pb=placeNodeBlock(s,gd);
    const resolved=applyCardEffectsForTrigger(s,gd,s.players[0]!.id,NODE_CARD,"on-play",pb.coord);
    expect([JSON.stringify(card),resolved.length,leafKinds(resolved[0]).join(",")]).toEqual([JSON.stringify(card),1,want]);
  }
});

test("op for-each: construction rejects unexecutable nodes",()=>{
  // Mirrors TestOpForEachConstructionRejectsUnexecutableNodes.
  expect(constructionError(nodeData())).toBe("ok");
  const each=(target:string,node:object):BlockEffect=>({op:"for-each",target,params:{steps:[node]}} as BlockEffect);
  const pawn={op:"place-pawn",params:{target:"cracker"}};
  const guarded=(when:object)=>({op:"place-pawn",when,params:{target:"cracker"}});
  const cases:Array<[BlockEffect,string]>=[
    [{op:"for-each",params:{steps:[pawn]}},`effect node op "for-each" needs a target selector (each-controlled-pawn, each-player)`],
    [each("cybernet",pawn),`effect node op "for-each" target "cybernet" is not one of its selectors (each-controlled-pawn, each-player)`],
    [each("each-player",{op:"area-attack"}),`composer "for-each" step op "area-attack" is not actor-scoped; its steps run once per selected actor`],
    [each("each-player",{op:"sacrifice-per-player",params:{amount:1,minimumControlledPawns:1}}),`composer "for-each" step op "sacrifice-per-player" suspends (batch); a composer step may suspend only through an effect choice`],
    [each("each-player",{op:"sequence",params:{steps:[pawn]}}),`composer "for-each" step op "sequence" is not actor-scoped`],
    [each("each-player",{op:"place-pawn",trigger:"inCybernet",params:{target:"cracker"}}),`composer "for-each" step op "place-pawn" must not carry a trigger`],
    [{op:"for-each",target:"each-player"},`composer "for-each" needs a non-empty steps list of effect nodes`],
    [{op:"sequence",target:"each-player",params:{steps:[pawn]}},`effect node op "sequence" takes no target selector`],
    [{op:"area-attack",target:"cybernet"},`effect node op "area-attack" takes no target selector`],
    [{op:"area-attack",when:{test:"always"}},`effect node op "area-attack" has a when condition "always", but no such predicate is registered`],
    [each("each-player",guarded({test:"actor-controls-pawns"})),`effect node op "place-pawn" when "actor-controls-pawns" needs param "minimum"`],
    [each("each-player",guarded({test:"actor-controls-pawns",params:{minimum:0}})),`effect node op "place-pawn" when "actor-controls-pawns" param "minimum" must be a positive integer`],
    [each("each-player",guarded({test:"actor-controls-pawns",params:{minimum:1.5}})),`param "minimum" must be a positive integer`],
    [each("each-player",guarded({test:"actor-controls-pawns",params:{minimum:"2"}})),`param "minimum" must be a positive integer`],
    [{op:"for-each",target:"each-player",when:{test:"actor-controls-pawns",params:{minimum:1,zone:"board"}},params:{steps:[pawn]}},`effect node op "for-each" when "actor-controls-pawns" takes no param "zone"`],
  ];
  for(const [effect,want] of cases)expect(constructionError(nodeData(effect))).toContain(want);
  // An integral JSON number is an integer however it is written (Go decodes 1.0 and 1e0 as 1 too).
  for(const minimum of ["1.0","1e0","3"]){
    const effect=JSON.parse(`{"op":"for-each","target":"each-controlled-pawn","params":{"steps":[{"op":"place-pawn","when":{"test":"actor-controls-pawns","params":{"minimum":${minimum}}},"params":{"target":"cracker"}}]}}`) as BlockEffect;
    expect([minimum,constructionError(nodeData(effect))]).toEqual([minimum,"ok"]);
  }
  expect(constructionError(nodeData(blockForEach,[{op:"for-each",target:"each-player",params:{steps:[{op:"area-attack"}]}}]))).toContain(`card ${NODE_CARD}: composer "for-each" step op "area-attack" is not actor-scoped`);
});

test("op for-each: direct dispatch fails closed",()=>{
  // Mirrors TestOpForEachDirectDispatchFailsClosed: the runtime rejects what construction would.
  const gd=nodeData(),s=construct(gd);
  const cases:Array<[BlockEffect,string]>=[
    [{op:"for-each",target:"each-player",params:{steps:[{op:"area-attack"}]}},`composer "for-each" step op "area-attack" is not actor-scoped; its steps run once per selected actor`],
    [{op:"for-each",target:"source-block",params:{steps:[{op:"place-pawn",params:{target:"cracker"}}]}},`effect node op "for-each" target "source-block" is not one of its selectors (each-controlled-pawn, each-player)`],
    [{op:"sequence",params:{steps:[{op:"area-attack",when:{test:"actor-controls-pawns",params:{minimum:-1}}}]}},`effect node op "area-attack" when "actor-controls-pawns" param "minimum" must be a positive integer`],
    [{op:"for-each",target:"each-player",params:{steps:[{op:"place-pawn",when:{test:"nope"},params:{target:"x"}}]}},`effect node op "place-pawn" has a when condition "nope", but no such predicate is registered`],
  ];
  // Exact messages, as Go compares err.Error() (toThrow(string) would only match a substring).
  const thrown=(fn:()=>unknown):string=>{try{fn();return "no error";}catch(error){return (error as Error).message;}};
  for(const [effect,want] of cases)expect(thrown(()=>applyBlockEffect(s,gd,{q:0,r:0},effect))).toBe(want);
  expect(thrown(()=>forEachActors(s,"cybernet"))).toBe(`composer "for-each" cannot iterate selector "cybernet"`);
  expect(thrown(()=>registeredOp("for-each")!.resolve({state:s,data:gd,surface:"card",trigger:"",sourceId:"",actor:"",events:[]},{card:{kind:"gain-bonus"}}))).toBe(`composer "for-each" resolves only an effect node`);
});
