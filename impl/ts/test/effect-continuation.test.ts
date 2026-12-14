// Effect continuation stack (ADR-0027, T-DATA-024).
// Mirrors impl/go/internal/engine/effect_continuation_test.go.
import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import type {BlockEffect,CardEffectEntry,EffectContinuation,EffectNode,GameData,GameState} from "../src/domain/types.ts";
import {applyBlockEffectForTrigger,applyCardEffectsForTrigger} from "../src/engine/effects.ts";
import {applyActionWithEvents,availableActions,cloneGameState,newGame,placeBlock,snapshot,validPlacements,type Action,type TransitionResult} from "../src/engine/index.ts";
import {deferIcebreakCardEffects,effectSuspended} from "../src/engine/effect-continuation.ts";

const NODE_BLOCK="server-farm",NODE_CARD="move-1";
const pawn:EffectNode={op:"place-pawn",params:{target:"cracker"}};
const choiceBlockNode:EffectNode={op:"choice",params:{options:[pawn,{op:"area-attack",when:{test:"actor-controls-pawns",params:{minimum:3}}},{op:"area-attack"}]}};
// The playing player gains 1, then every player in turn order picks 2 or 1 counters, then the playing player gains 1
// more: sequence → for-each → choice.
const nestedCardNode:CardEffectEntry={op:"sequence",params:{steps:[{op:"gain-bonus"},{op:"for-each",target:"each-player",params:{steps:[{op:"choice",params:{options:[{op:"gain-bonus",params:{amount:2}},{op:"gain-bonus"}]}}]}},{op:"gain-bonus"}]}};
// A later on-play effect of the same card, deferred behind the nested node.
const trailingCardEffect:CardEffectEntry={kind:"gain-bonus",amount:1};
// The controller may place Cracker, then Cracker is placed if it is still in reserve.
const icebreakBlockNode:EffectNode={op:"sequence",params:{steps:[{op:"optional",params:{options:[pawn]}},pawn]}};
// The Icebreak card's on-icebreak effects: an optional counter, then one counter.
const icebreakCardChoice:CardEffectEntry={op:"optional",trigger:"on-icebreak",params:{options:[{op:"gain-bonus"}]}};
const icebreakCardGain:CardEffectEntry={kind:"gain-bonus",amount:1,trigger:"on-icebreak"};

/** Canonical data with the node block's underControl slot and the node card's effects (both mirrors build the same copy). */
function nodeData(underControl:BlockEffect,cardEffects:CardEffectEntry[]):GameData{
  const gd=loadDefault("speedrunners");
  return {...gd,
    blocks:gd.blocks.map(b=>b.id===NODE_BLOCK?{...b,effects:{underControl}}:b),
    cards:gd.cards.map(c=>c.id===NODE_CARD?{...c,effects:cardEffects}:c)};
}
const construct=(gd:GameData)=>newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});
const constructionError=(gd:GameData):string=>{try{construct(gd);return "ok";}catch(error){return (error as Error).message;}};
function placeNodeBlock(s:GameState,gd:GameData){
  const origin={q:0,r:0},placement=validPlacements(s.cybernet,gd,origin,NODE_BLOCK)[0]!;
  return placeBlock(s,origin,placement.dir,gd,NODE_BLOCK,placement.rotation);
}
const resolveChoiceAs=(s:GameState,gd:GameData,playerId:string,optionId:string):TransitionResult=>applyActionWithEvents(s,gd,{type:"resolve-choice",playerId,choiceId:s.pendingChoice!.id,optionId:optionId as Action["optionId"]});
const bonusOf=(s:GameState):number[]=>s.players.map(p=>p.bonusCounters);

/**
 * Plays the nested card node and answers both players' choices, then opens the Icebreak block's underControl sequence
 * with deferred on-icebreak card effects and answers both choices.
 */
function evidence():unknown{
  const gd=nodeData(icebreakBlockNode,[nestedCardNode,trailingCardEffect,icebreakCardChoice,icebreakCardGain]),s=construct(gd);
  const opened=applyCardEffectsForTrigger(s,gd,"p1",NODE_CARD,"on-play");
  const nestedOpen=snapshot(s),nestedOptions=availableActions(s,gd);
  const wrongPlayer=resolveChoiceAs(s,gd,"p2","option:0");
  const first=resolveChoiceAs(s,gd,"p1","option:0");
  const afterFirst=snapshot(s),secondOptions=availableActions(s,gd);
  const second=resolveChoiceAs(s,gd,"p2","option:1");
  const afterNested=snapshot(s);
  const pb=placeNodeBlock(s,gd);
  pb.ownerId="p1";s.players[0]!.controlMarkersPlaced++;
  const base=s.effectContinuations?.length??0;
  const underControl=applyBlockEffectForTrigger(s,gd,pb.coord,"underControl");
  const deferred=deferIcebreakCardEffects(s,gd,base,"p1",NODE_CARD,pb.coord);
  const icebreakOpen=snapshot(s);
  const skipped=resolveChoiceAs(s,gd,"p1","skip");
  const afterUnderControl=snapshot(s);
  const cardChosen=resolveChoiceAs(s,gd,"p1","option:0");
  return {opened,nestedOpen,nestedOptions,wrongPlayer,first,afterFirst,secondOptions,second,afterNested,
    placed:{coord:pb.coord,rotation:pb.rotation},underControl,deferred,icebreakOpen,skipped,afterUnderControl,cardChosen,
    afterIcebreak:snapshot(s)};
}
test("effect continuation: shared golden evidence",()=>{
  const url=new URL("../../../golden/effect-continuation.json",import.meta.url),value=JSON.parse(JSON.stringify(evidence()));
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});

test("effect continuation: resumes nested suspension",()=>{
  // Mirrors TestEffectContinuationResumesNestedSuspension: a choice under a for-each under a sequence suspends the
  // card's whole on-play resolution; the stack holds, innermost last, the card's remaining effects, the sequence's
  // remaining step and the for-each's remaining iteration, and each answer resumes them in order.
  const gd=nodeData(choiceBlockNode,[nestedCardNode,trailingCardEffect]),s=construct(gd),before=bonusOf(s);
  const resolutions=applyCardEffectsForTrigger(s,gd,"p1",NODE_CARD,"on-play");
  expect(resolutions.length).toBe(1);
  expect(effectSuspended(resolutions[0])).toBe(true);
  const address="card:move-1:on-play#/effects/0";
  expect(s.effectContinuations).toEqual([
    {kind:"card-effects",address:"card:move-1:on-play#/effects",actor:"p1",next:1},
    {kind:"sequence",address,actor:"p1",next:2},
    {kind:"for-each",address:`${address}/params/steps/1`,actor:"p1",next:1,iterations:[{actor:"p1",step:0},{actor:"p2",step:0}]},
  ] as EffectContinuation[]);
  expect(s.pendingChoice?.playerId).toBe("p1");
  expect(s.pendingChoice?.effectId).toBe(`${address}/params/steps/1/params/steps/0`);
  expect(bonusOf(s)).toEqual([before[0]!+1,before[1]!]);
  expect(resolveChoiceAs(s,gd,"p1","option:0").accepted).toBe(true);
  expect(s.pendingChoice?.playerId).toBe("p2");
  expect(s.effectContinuations?.length).toBe(2);
  expect(resolveChoiceAs(s,gd,"p2","option:1").accepted).toBe(true);
  expect(s.pendingChoice).toBeUndefined();
  expect(s.effectContinuations).toBeUndefined();
  expect(bonusOf(s)).toEqual([before[0]!+1+2+1+1,before[1]!+1]);
});

test("effect continuation: is serializable state",()=>{
  // Mirrors TestEffectContinuationIsSerializableState: the stack is part of the state, so a snapshot shows it, a clone
  // resumes identically and a rejected answer leaves it unchanged.
  const gd=nodeData(choiceBlockNode,[nestedCardNode,trailingCardEffect]),s=construct(gd);
  applyCardEffectsForTrigger(s,gd,"p1",NODE_CARD,"on-play");
  expect(JSON.parse(snapshot(s)).effectContinuations).toBeDefined();
  const before=snapshot(s);
  expect(resolveChoiceAs(s,gd,"p1","option:7").accepted).toBe(false);
  expect(snapshot(s)).toBe(before);
  const clone=cloneGameState(s);
  for(const state of [s,clone]){
    expect(resolveChoiceAs(state,gd,"p1","option:1").accepted).toBe(true);
    expect(resolveChoiceAs(state,gd,"p2","option:0").accepted).toBe(true);
  }
  expect(snapshot(clone)).toBe(snapshot(s));
  expect("effectContinuations" in JSON.parse(snapshot(s))).toBe(false);
});

test("effect continuation: nests effect choices",()=>{
  // Mirrors TestEffectContinuationNestsEffectChoices: an option that is itself an effect choice opens it when chosen,
  // and the enclosing sequence resumes once the inner choice is answered.
  const inner:EffectNode={op:"optional",params:{options:[{op:"gain-bonus",params:{amount:2}}]}};
  const node:CardEffectEntry={op:"sequence",params:{steps:[{op:"choice",params:{options:[inner,{op:"gain-bonus"}]}},{op:"gain-bonus"}]}};
  const gd=nodeData(choiceBlockNode,[node]),s=construct(gd),before=bonusOf(s)[0]!;
  applyCardEffectsForTrigger(s,gd,"p1",NODE_CARD,"on-play");
  expect(resolveChoiceAs(s,gd,"p1","option:0").accepted).toBe(true);
  expect(s.pendingChoice?.effectId).toBe("card:move-1:on-play#/effects/0/params/steps/0/params/options/0");
  expect(s.effectContinuations?.length).toBe(1);
  expect(resolveChoiceAs(s,gd,"p1","option:0").accepted).toBe(true);
  expect(bonusOf(s)[0]).toBe(before+3);
  expect(s.effectContinuations).toBeUndefined();
});

test("effect continuation: defers Icebreak card effects",()=>{
  // Mirrors TestEffectContinuationDefersIcebreakCardEffects: when a successful Icebreak's underControl effect opens an
  // effect choice, the card's on-icebreak effects wait below the underControl remainder and resolve after it.
  const gd=nodeData(icebreakBlockNode,[icebreakCardChoice,icebreakCardGain]);
  expect(constructionError(gd)).toBe("ok");
  const s=construct(gd),pb=placeNodeBlock(s,gd);
  pb.ownerId="p1";s.players[0]!.controlMarkersPlaced++;
  expect(deferIcebreakCardEffects(s,gd,0,"p1",NODE_CARD,pb.coord)).toBe(false);
  applyBlockEffectForTrigger(s,gd,pb.coord,"underControl");
  expect(deferIcebreakCardEffects(s,gd,0,"p1",NODE_CARD,pb.coord)).toBe(true);
  expect(s.effectContinuations).toEqual([
    {kind:"card-effects",address:"card:move-1:on-icebreak#/effects",actor:"p1",coord:pb.coord,next:0},
    {kind:"sequence",address:"block:server-farm:underControl#/effects/underControl",actor:"p1",coord:pb.coord,next:1},
  ] as EffectContinuation[]);
  const before=bonusOf(s)[0]!;
  expect(resolveChoiceAs(s,gd,"p1","skip").accepted).toBe(true);
  expect(s.cybernet.pawnById("cracker")?.ownerId).toBe("p1");
  expect(s.pendingChoice?.effectId).toBe("card:move-1:on-icebreak#/effects/0");
  expect(bonusOf(s)[0]).toBe(before);
  expect(resolveChoiceAs(s,gd,"p1","option:0").accepted).toBe(true);
  expect(bonusOf(s)[0]).toBe(before+2);
  expect(s.effectContinuations).toBeUndefined();
});

test("effect continuation: rejects a block effect choice under for-each",()=>{
  // Mirrors TestEffectContinuationRejectsBlockEffectChoiceUnderForEach.
  const node:EffectNode={op:"for-each",target:"each-player",params:{steps:[{op:"optional",params:{options:[pawn]}}]}};
  expect(constructionError(nodeData(node,[]))).toBe(`block server-farm underControl: composer "optional" under "for-each" would ask each selected actor, but a block effect choice asks the source block's controller`);
});
