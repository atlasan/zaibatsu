// Effect op `sequence` and the effect vocabulary node (ADR-0027, T-DATA-011).
// Mirrors impl/go/internal/engine/op_sequence_test.go.
import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import {newRng} from "../src/domain/rng.ts";
import type {BlockEffect,CardEffectEntry,CardEffectNode,EffectNode,GameData} from "../src/domain/types.ts";
import {applyBlockEffect,applyBlockEffectForTrigger,applyCardEffectsForTrigger,effectLeaves,nodeEffect,type EffectResolution} from "../src/engine/effects.ts";
import {newGame,placeBlock,snapshot,validPlacements,type EngineEvent} from "../src/engine/index.ts";
import {runOpVectors} from "./ops-vectors.ts";

const SEQUENCE_BLOCK="server-farm",SEQUENCE_CARD="move-1";
const blockSequence:EffectNode={op:"sequence",params:{steps:[{op:"area-attack"},{op:"place-pawn",params:{target:"cracker"}},{op:"area-attack",params:{amount:2}}]}};
const cardSequence:CardEffectNode={op:"sequence",trigger:"on-play",params:{steps:[{op:"gain-bonus",params:{amount:2}},{op:"place-pawn",params:{target:"cracker"}}]}};

/** Canonical data with one block slot and one card effect authored as nodes (both mirrors build the same copy). */
function nodeData(inCybernet:BlockEffect=blockSequence,cardEffects:CardEffectEntry[]=[cardSequence]):GameData{
  const gd=loadDefault("speedrunners");
  return {...gd,
    blocks:gd.blocks.map(b=>b.id===SEQUENCE_BLOCK?{...b,effects:{inCybernet}}:b),
    cards:gd.cards.map(c=>c.id===SEQUENCE_CARD?{...c,effects:cardEffects}:c)};
}
const construct=(gd:GameData)=>newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});
const constructionError=(gd:GameData):string=>{try{construct(gd);return "ok";}catch(error){return (error as Error).message;}};

test("op sequence: catalog vectors",()=>{expect(runOpVectors("sequence")).toEqual([]);});

function evidence():unknown{
  const gd=nodeData(),s=construct(gd),initial=snapshot(s);
  const origin={q:0,r:0},placement=validPlacements(s.cybernet,gd,origin,SEQUENCE_BLOCK)[0]!;
  const pb=placeBlock(s,origin,placement.dir,gd,SEQUENCE_BLOCK,placement.rotation);
  // Both players' pawns stand on the placed block's single space so each area attack has targets.
  // Seed 8: the one-skull roll spares both pawns and the two-skull roll eliminates both, so each step reports targets.
  for(const player of s.players){const pawn=s.cybernet.pawnById(player.pawnId)!;pawn.coord={...pb.coord};pawn.spaceId="a";}
  s.rng=newRng(8);
  const blockEvents:EngineEvent[]=[];
  const block=applyBlockEffectForTrigger(s,gd,pb.coord,"inCybernet",blockEvents);
  const card=applyCardEffectsForTrigger(s,gd,s.players[0]!.id,SEQUENCE_CARD,"on-play");
  return {initial,placed:{coord:pb.coord,rotation:pb.rotation},block,blockEvents,blockLeaves:effectLeaves(block).map(r=>r.kind),card,finished:snapshot(s)};
}
test("op sequence: shared golden evidence",()=>{
  const url=new URL("../../../golden/op-sequence.json",import.meta.url),value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});

test("op sequence: steps resolve in order and undefined steps are left out",()=>{
  // Mirrors TestOpSequenceResolvesStepsInOrder.
  const value=evidence() as {block:EffectResolution;card:EffectResolution[];blockLeaves:string[]};
  expect(value.block.kind).toBe("sequence");
  expect(value.blockLeaves).toEqual(["area-attack","area-attack"]);
  expect(value.card).toHaveLength(1);
  expect(value.card[0]!.kind).toBe("sequence");
  expect(effectLeaves(value.card[0])).toEqual([{kind:"gain-bonus",playerId:"p1",amount:2}]);
});

test("op sequence: an area attack with no targets lists empty targets",()=>{
  // Mirrors TestAreaAttackWithNoTargetsListsEmptyTargets.
  const gd=nodeData(),s=construct(gd);
  const origin={q:0,r:0},placement=validPlacements(s.cybernet,gd,origin,SEQUENCE_BLOCK)[0]!;
  const pb=placeBlock(s,origin,placement.dir,gd,SEQUENCE_BLOCK,placement.rotation);
  const r=applyBlockEffect(s,gd,pb.coord,{kind:"area-attack"});
  expect(r?.kind).toBe("area-attack");
  expect(JSON.stringify(r?.kind==="area-attack"?r.result.targets:undefined)).toBe("[]");
  const withEmptyTrigger={...gd,cards:gd.cards.map(c=>c.id===SEQUENCE_CARD?{...c,effects:[{op:"gain-bonus",trigger:"",params:{amount:1}} as unknown as CardEffectEntry]}:c)};
  const card=applyCardEffectsForTrigger(s,withEmptyTrigger,s.players[0]!.id,SEQUENCE_CARD,"on-play");
  expect(card.map(entry=>entry.kind)).toEqual(["gain-bonus"]);
});

test("op sequence: effect leaves flatten nested sequences",()=>{
  // Mirrors TestEffectLeavesFlattensSequences.
  const award:EffectResolution={kind:"gain-bonus",playerId:"p1",amount:1};
  expect(effectLeaves(undefined)).toEqual([]);
  expect(effectLeaves(award)).toEqual([award]);
  expect(effectLeaves({kind:"sequence",steps:[award,{kind:"sequence",steps:[{kind:"controller-core"},award]}]})).toEqual([award,{kind:"controller-core"},award]);
});

test("op sequence: a sequence with no resolved step lists no steps",()=>{
  // Mirrors TestOpSequenceWithNoResolvedStepListsNoSteps.
  const gd=nodeData(),s=construct(gd);
  const r=applyBlockEffect(s,gd,{q:9,r:9},{op:"sequence",params:{steps:[{op:"place-pawn",params:{target:"cracker"}}]}});
  expect(JSON.stringify(r)).toBe(`{"kind":"sequence","steps":[]}`);
});

test("op sequence: construction rejects unexecutable nodes",()=>{
  // Mirrors TestOpSequenceConstructionRejectsUnexecutableNodes.
  expect(constructionError(nodeData())).toBe("ok");
  const step=(node:object):EffectNode=>({op:"sequence",params:{steps:[node]}});
  const cases:Array<[BlockEffect,string]>=[
    [{op:"no-such-op"},`block ${SEQUENCE_BLOCK} inCybernet: unsupported effect op "no-such-op"`],
    [{op:"area-attack",trigger:"on-play"},`block slot effect node op "area-attack" must not carry a trigger`],
    [{op:"area-attack",target:"cybernet"},`effect node op "area-attack" takes no target selector`],
    [{op:"area-attack",when:{test:"always"}},`effect node op "area-attack" has a when condition "always", but no such predicate is registered`],
    [{op:"area-attack",params:{amount:0}},`effect node op "area-attack" param "amount" is 0, false or ""`],
    [{op:"area-attack",params:{amount:"2"}},`effect node op "area-attack" param "amount" must be an integer`],
    [{op:"area-attack",params:{skulls:2}},`effect node op "area-attack" takes no param "skulls"`],
    // Descriptor fields the op does not take: a legacy slot's whole-block validators reject them, so a node must too.
    [{op:"area-attack",params:{scope:"adjacent-blocks",optional:true}},`effect node op "area-attack" takes no param "optional"`],
    [{op:"area-attack",params:{markerThreshold:2}},`effect node op "area-attack" takes no param "markerThreshold"`],
    [{op:"area-attack",params:{minimumControlledPawns:1}},`effect node op "area-attack" takes no param "minimumControlledPawns"`],
    [step({op:"area-attack",params:{scope:"adjacent-blocks"}}),`effect node op "area-attack" takes no param "scope"`],
    [step({op:"place-pawn",params:{target:"cracker",markerThreshold:2}}),`effect node op "place-pawn" takes no param "markerThreshold"`],
    [{op:"gain-bonus"},`op "gain-bonus" is not bound on the block surface`],
    [{op:"controller-core"},`unsupported block effect op "controller-core" on inCybernet`],
    [{op:"gain-bonus-all-players",params:{amount:1}},`op "gain-bonus-all-players" is policed by the whole-block validator`],
    [{op:"sequence"},`composer "sequence" needs a non-empty steps list of effect nodes`],
    [{op:"sequence",params:{steps:[]}},`composer "sequence" needs a non-empty steps list of effect nodes`],
    [{op:"sequence",params:{steps:[{op:"area-attack"}],extra:1}},`composer "sequence" has no param "extra"`],
    [step({op:"discard-per-controlled-pawn"}),`composer "sequence" step op "discard-per-controlled-pawn" suspends (batch); a composer step may suspend only through an effect choice`],
    [step({op:"area-attack",trigger:"inCybernet"}),`composer "sequence" step op "area-attack" must not carry a trigger`],
    [step({kind:"area-attack"}),`composer "sequence" steps: effect node: unknown field "kind"`],
    [step(step({op:"gain-bonus-all-players",params:{amount:1}})),`op "gain-bonus-all-players" is policed by the whole-block validator`],
  ];
  for(const [effect,want] of cases)expect(constructionError(nodeData(effect))).toContain(want);
  expect(constructionError(nodeData(blockSequence,[{op:"area-attack"}]))).toBe(`card ${SEQUENCE_CARD}: op "area-attack" is not bound on the card surface`);
  expect(constructionError(nodeData(blockSequence,[{op:"gain-bonus",params:{trigger:"on-play"}}]))).toContain(`effect node op "gain-bonus" takes no param "trigger"`);
  // An integral JSON number is an integer however it is written (Go decodes 1.0 and 1e0 as 1 too).
  for(const amount of ["1.0","1e0","2"])expect(constructionError(nodeData(JSON.parse(`{"op":"area-attack","params":{"amount":${amount}}}`)))).toBe("ok");
  expect(constructionError(nodeData({op:"area-attack",params:{amount:1.5}}))).toContain(`param "amount" must be an integer`);
  // An empty trigger or target built in code is absent, as Go's zero value is; the decoders reject it in data.
  expect(constructionError(nodeData({op:"area-attack",trigger:"",target:""} as unknown as BlockEffect))).toBe("ok");
});

test("op sequence: direct dispatch fails closed on an unexecutable node",()=>{
  // Mirrors TestOpSequenceDirectDispatchFailsClosed: the runtime adapter rejects what construction would.
  const gd=nodeData(),s=construct(gd);
  expect(()=>applyBlockEffect(s,gd,{q:0,r:0},{op:"no-such-op"})).toThrow(`unsupported effect op "no-such-op"`);
  expect(()=>applyBlockEffect(s,gd,{q:0,r:0},{op:"sequence",params:{steps:[{op:"attack-pawn",params:{amount:1,scope:"adjacent-blocks",optional:true}}]}})).toThrow(`composer "sequence" step op "attack-pawn" suspends (pending-choice); a composer step may suspend only through an effect choice`);
  expect(()=>nodeEffect("block",{op:"sequence",params:{steps:[{op:"area-attack"}]}})).not.toThrow();
  expect(nodeEffect("block",{op:"area-attack",params:{amount:2,text:"two skulls"}}).effect).toEqual({block:{kind:"area-attack",amount:2,text:"two skulls"},node:{op:"area-attack",params:{amount:2,text:"two skulls"}}});
  expect(nodeEffect("card",{op:"gain-bonus",trigger:"end-turn",params:{amount:3}}).effect).toEqual({card:{kind:"gain-bonus",amount:3,trigger:"end-turn"},node:{op:"gain-bonus",trigger:"end-turn",params:{amount:3}}});
});
