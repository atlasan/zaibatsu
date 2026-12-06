// Effect ops `choice` and `optional` (ADR-0027, T-DATA-014).
// Mirrors impl/go/internal/engine/op_choice_test.go.
import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {loadDefault} from "../src/data/index.ts";
import type {BlockEffect,CardEffectEntry,EffectNode,GameData,GameState} from "../src/domain/types.ts";
import {applyBlockEffect,applyBlockEffectForTrigger,applyCardEffectsForTrigger} from "../src/engine/effects.ts";
import {applyActionWithEvents,availableActions,bonusCounterPool,effectChoiceResponses,newGame,placeBlock,snapshot,validPlacements,type Action,type EngineEvent,type TransitionResult} from "../src/engine/index.ts";
import {blockSlotAddress,cardEffectAddress,childNodeAddress,effectNodeAt} from "../src/engine/effect-choice.ts";
import {registeredOp} from "../src/engine/ops-registry.ts";
import {runOpVectors} from "./ops-vectors.ts";

const NODE_BLOCK="server-farm",NODE_CARD="move-1";
const pawn:EffectNode={op:"place-pawn",params:{target:"cracker"}};
// The block's controller must place Cracker or make an area attack; the guarded area attack is not offered while
// the controller controls fewer than three pawns.
const choiceBlockNode:EffectNode={op:"choice",params:{options:[pawn,{op:"area-attack",when:{test:"actor-controls-pawns",params:{minimum:3}}},{op:"area-attack"}]}};
// The playing player may take 2 counters, or 1 counter and Cracker, or decline.
const optionalCardNode:CardEffectEntry={op:"optional",trigger:"on-play",params:{options:[{op:"gain-bonus",params:{amount:2}},{op:"sequence",params:{steps:[{op:"gain-bonus"},pawn]}}]}};
const gain:CardEffectEntry={kind:"gain-bonus",amount:1};

/** Canonical data with the node block's underControl slot and the node card's effects (both mirrors build the same copy). */
function choiceData(underControl:BlockEffect=choiceBlockNode,cardEffects:CardEffectEntry[]=[optionalCardNode],inCybernet=false):GameData{
  const gd=loadDefault("speedrunners");
  return {...gd,
    blocks:gd.blocks.map(b=>b.id===NODE_BLOCK?{...b,effects:inCybernet?{inCybernet:underControl}:{underControl}}:b),
    cards:gd.cards.map(c=>c.id===NODE_CARD?{...c,effects:cardEffects}:c)};
}
const construct=(gd:GameData)=>newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});
const constructionError=(gd:GameData):string=>{try{construct(gd);return "ok";}catch(error){return (error as Error).message;}};
const thrown=(f:()=>unknown):string=>{try{f();return "ok";}catch(error){return (error as Error).message;}};
/** Places the node block next to the Central Core. */
function placeNodeBlock(s:GameState,gd:GameData){
  const origin={q:0,r:0},placement=validPlacements(s.cybernet,gd,origin,NODE_BLOCK)[0]!;
  return placeBlock(s,origin,placement.dir,gd,NODE_BLOCK,placement.rotation);
}
/** Constructs gd, places the node block next to the Central Core and gives its control to p1. */
function choicePlaced(gd:GameData){
  const s=construct(gd),pb=placeNodeBlock(s,gd);
  pb.ownerId=s.players[0]!.id;s.players[0]!.controlMarkersPlaced++;
  return {s,pb};
}
const resolveChoice=(s:GameState,gd:GameData,optionId:string,extra:Partial<Action>={}):TransitionResult=>applyActionWithEvents(s,gd,{type:"resolve-choice",choiceId:s.pendingChoice!.id,optionId:optionId as Action["optionId"],...extra});
const responseOptions=(actions:readonly Action[]|undefined):string=>(actions??[]).map(a=>a.optionId).join(",");

test("op choice: catalog vectors",()=>{expect(runOpVectors("choice")).toEqual([]);});
test("op optional: catalog vectors",()=>{expect(runOpVectors("optional")).toEqual([]);});

/**
 * Opens the node block's underControl choice, rejects a decline and the guarded option, resolves option 0; then opens
 * the node card's optional twice, declining it once and resolving its sequence option once.
 */
function evidence():unknown{
  const gd=choiceData(),s=construct(gd),initial=snapshot(s);
  const pb=placeNodeBlock(s,gd);
  pb.ownerId=s.players[0]!.id;s.players[0]!.controlMarkersPlaced++;
  const openEvents:EngineEvent[]=[];
  const opened=applyBlockEffectForTrigger(s,gd,pb.coord,"underControl",openEvents);
  const blockOpen=snapshot(s),blockOptions=availableActions(s,gd);
  const declined=resolveChoice(s,gd,"skip"),guarded=resolveChoice(s,gd,"option:1"),chosen=resolveChoice(s,gd,"option:0");
  const afterBlock=snapshot(s);
  const card=applyCardEffectsForTrigger(s,gd,s.players[0]!.id,NODE_CARD,"on-play");
  const cardOpen=snapshot(s),cardOptions=availableActions(s,gd);
  const skipped=resolveChoice(s,gd,"skip"),afterSkip=snapshot(s);
  applyCardEffectsForTrigger(s,gd,s.players[0]!.id,NODE_CARD,"on-play");
  const sequenced=resolveChoice(s,gd,"option:1");
  return {initial,placed:{coord:pb.coord,rotation:pb.rotation},opened,openEvents,blockOpen,blockOptions,
    declined,guarded,chosen,afterBlock,card,cardOpen,cardOptions,skipped,afterSkip,sequenced,afterCard:snapshot(s)};
}
test("op choice: shared golden evidence",()=>{
  const url=new URL("../../../golden/op-choice.json",import.meta.url),value=JSON.parse(JSON.stringify(evidence()));
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});

test("op choice: responds and resolves by node address",()=>{
  // Mirrors TestOpChoiceRespondsAndResolvesByNodeAddress.
  let gd=choiceData(),{s,pb}=choicePlaced(gd);
  expect(applyBlockEffectForTrigger(s,gd,pb.coord,"underControl")).toEqual({kind:"pending-effect-choice"});
  const c=s.pendingChoice!;
  expect(c.id.startsWith("effect-choice-")).toBe(true);
  expect(c).toEqual({id:c.id,playerId:"p1",kind:"effect-choice",effectId:"block:server-farm:underControl#/effects/underControl",pawnId:"",cardId:"",blockId:NODE_BLOCK,reference:pb.coord});
  // A choice cannot be declined and the guarded option is not offered.
  expect(responseOptions(effectChoiceResponses(s,gd))).toBe("option:0,option:2");
  const options=availableActions(s,gd);
  expect(options.length).toBe(1);
  expect([options[0]!.action.choiceId,responseOptions(options[0]!.responses)]).toEqual([c.id,"option:0,option:2"]);
  const rejections:Array<[Action,string]>=[
    [{type:"resolve-choice",choiceId:c.id,optionId:"skip"},"choose one of the current effect options"],
    [{type:"resolve-choice",choiceId:c.id,optionId:"option:1"},"choose one of the current effect options"],
    [{type:"resolve-choice",choiceId:c.id,optionId:"option:00" as Action["optionId"]},"choose one of the current effect options"],
    [{type:"resolve-choice",choiceId:c.id,optionId:"option:0",targetId:"cracker"},"choose a current effect option without another action, target or cost"],
    [{type:"resolve-choice",choiceId:"other",optionId:"option:0"},"choose a current effect option without another action, target or cost"],
  ];
  for(const [action,want] of rejections){
    const before=snapshot(s),result=applyActionWithEvents(s,gd,action);
    expect([result.accepted,result.error,snapshot(s)===before]).toEqual([false,want,true]);
  }
  // The response re-resolves the node from GameData: content without the node offers nothing.
  const changed=choiceData(pawn);
  expect(effectChoiceResponses(s,changed)).toEqual([]);
  const stale=resolveChoice(s,changed,"option:0");
  expect([stale.accepted,stale.error]).toEqual([false,"choose one of the current effect options"]);
  const result=resolveChoice(s,gd,"option:0");
  expect([result.accepted,s.pendingChoice]).toEqual([true,undefined]);
  // Option 0 places Cracker under the chooser on the source block.
  const cracker=s.cybernet.pawnById("cracker");
  expect([cracker?.ownerId,cracker?.coord]).toEqual(["p1",pb.coord]);
  // An open choice blocks another; a choice with no offered option resolves to nothing without opening.
  gd=choiceData({op:"choice",params:{options:[{op:"area-attack",when:{test:"actor-controls-pawns",params:{minimum:3}}}]}});
  ({s,pb}=choicePlaced(gd));
  expect(applyBlockEffectForTrigger(s,gd,pb.coord,"underControl")).toBeUndefined();
  expect(s.pendingChoice).toBeUndefined();
  applyCardEffectsForTrigger(s,gd,"p1",NODE_CARD,"on-play");
  expect(s.pendingChoice).toBeDefined();
  expect(thrown(()=>applyCardEffectsForTrigger(s,gd,"p1",NODE_CARD,"on-play"))).toBe("finish pending resolution before opening an effect choice");
});

test("op choice: construction rejects unexecutable nodes",()=>{
  // Mirrors TestOpChoiceConstructionRejectsUnexecutableNodes.
  expect(constructionError(choiceData())).toBe("ok");
  const choice=(...options:EffectNode[]):EffectNode=>({op:"choice",params:{options}});
  const cases:Array<[EffectNode,string]>=[
    [choice({op:"optional",params:{options:[pawn]}}),`block server-farm underControl: composer "choice" step op "optional" suspends (pending-choice); composer steps must never suspend`],
    [choice({op:"attack-pawn",params:{amount:1,scope:"adjacent-blocks",optional:true}}),`composer "choice" step op "attack-pawn" suspends (pending-choice); composer steps must never suspend`],
    [{op:"sequence",params:{steps:[choice(pawn)]}},`composer "sequence" step op "choice" suspends (pending-choice); composer steps must never suspend`],
    [{op:"for-each",target:"each-player",params:{steps:[choice(pawn)]}},`composer "for-each" step op "choice" suspends (pending-choice); composer steps must never suspend`],
    [{op:"choice"},`composer "choice" needs a non-empty options list of effect nodes`],
    [{op:"optional",params:{options:[]}},`composer "optional" needs a non-empty options list of effect nodes`],
    [{op:"choice",params:{options:[pawn],steps:[pawn]}},`composer "choice" has no param "steps"`],
    [{op:"choice",target:"source-controller",params:{options:[pawn]}},`effect node op "choice" takes no target selector`],
    [choice({op:"gain-bonus"}),`op "gain-bonus" is not bound on the block surface`],
    [choice({op:"place-pawn",trigger:"underControl",params:{target:"cracker"}}),`composer "choice" step op "place-pawn" must not carry a trigger`],
  ];
  for(const [effect,want] of cases)expect(constructionError(choiceData(effect))).toContain(want);
  // An effect choice asks the block's controller, so it belongs in the underControl slot.
  expect(constructionError(choiceData(choice(pawn),[optionalCardNode],true))).toBe(`block server-farm inCybernet: composer "choice" asks the source block's controller, so it belongs in the underControl slot`);
  // A suspending card effect must be its trigger's last effect.
  expect(constructionError(choiceData(choiceBlockNode,[optionalCardNode,gain]))).toBe(`card move-1: effect op "optional" suspends (pending-choice), so it must be the last effect for trigger "on-play" (no continuation stack yet, T-DATA-024)`);
  for(const effects of [[gain,optionalCardNode],[optionalCardNode,{kind:"gain-bonus",amount:1,trigger:"end-turn"}]] as CardEffectEntry[][])expect(constructionError(choiceData(choiceBlockNode,effects))).toBe("ok");
  // A successful Icebreak resolves the block's underControl effect before the card's on-icebreak effects.
  const icebreak:CardEffectEntry={op:"gain-bonus",trigger:"on-icebreak"};
  expect(constructionError(choiceData(choiceBlockNode,[icebreak]))).toBe(`block server-farm underControl: effect op "choice" suspends (pending-choice), so no card may have an on-icebreak effect (card move-1 resolves one after it; no continuation stack yet, T-DATA-024)`);
  expect(constructionError(choiceData(pawn,[icebreak]))).toBe("ok");
  // An absent card trigger is on-play.
  expect(constructionError(choiceData(choiceBlockNode,[{op:"choice",params:{options:[{op:"gain-bonus"}]}},gain]))).toBe(`card move-1: effect op "choice" suspends (pending-choice), so it must be the last effect for trigger "on-play" (no continuation stack yet, T-DATA-024)`);
});

test("op choice: offers only resolvable options",()=>{
  // Mirrors TestOpChoiceOffersOnlyResolvableOptions: an option is offered only if answering with it resolves (a dry
  // run on a cloned state), so a `choice`, which has no `skip`, never strands its chooser on a response the reducer
  // rejects; a composer option whose steps outrun the reserve is not offered, and with no option left the node
  // resolves to nothing. The dry run leaves the real state, its RNG and its events untouched.
  const outrun:EffectNode={op:"sequence",params:{steps:[{op:"gain-bonus"},{op:"gain-bonus"}]}};
  const gd=choiceData(choiceBlockNode,[{op:"choice",trigger:"on-play",params:{options:[outrun,{op:"gain-bonus"}]}}]);
  let s=construct(gd);
  const reserve=bonusCounterPool(s)!.reserve;
  s.players[0]!.bonusCounters+=reserve-1;
  expect(applyCardEffectsForTrigger(s,gd,"p2",NODE_CARD,"on-play")).toEqual([{kind:"pending-effect-choice"}]);
  const before=JSON.stringify(snapshot(s)),rng=s.rng.clone().intn(1_000_000_007),counters=s.players[1]!.bonusCounters;
  expect(responseOptions(effectChoiceResponses(s,gd))).toBe("option:1");
  expect([JSON.stringify(snapshot(s)),s.rng.clone().intn(1_000_000_007)]).toEqual([before,rng]);
  const unresolvable=applyActionWithEvents(s,gd,{type:"resolve-choice",playerId:"p2",choiceId:s.pendingChoice!.id,optionId:"option:0"});
  expect([unresolvable.accepted,unresolvable.error]).toEqual([false,"choose one of the current effect options"]);
  const chosen=applyActionWithEvents(s,gd,{type:"resolve-choice",playerId:"p2",choiceId:s.pendingChoice!.id,optionId:"option:1"});
  expect([chosen.accepted,s.pendingChoice,s.players[1]!.bonusCounters]).toEqual([true,undefined,counters+1]);
  // The reviewed deadlock: the only option outruns the reserve, so the choice does not open.
  const only=choiceData(choiceBlockNode,[{op:"choice",params:{options:[outrun]}}]);
  s=construct(only);
  s.players[0]!.bonusCounters+=reserve-1;
  expect([applyCardEffectsForTrigger(s,only,"p2",NODE_CARD,"on-play"),s.pendingChoice]).toEqual([[],undefined]);
});

test("op choice: direct dispatch fails closed",()=>{
  // Mirrors TestOpChoiceDirectDispatchFailsClosed: the runtime rejects what construction would, and what only the
  // runtime can see (no choosing player, no node address).
  const gd=choiceData(),{s,pb}=choicePlaced(gd);
  expect(thrown(()=>applyBlockEffect(s,gd,pb.coord,choiceBlockNode))).toBe(`composer "choice" asks the source block's controller, so it belongs in the underControl slot`);
  expect(thrown(()=>applyCardEffectsForTrigger(s,gd,"nobody",NODE_CARD,"on-play"))).toBe(`composer "optional" needs a choosing player`);
  const op=registeredOp("optional")!;
  expect(thrown(()=>op.resolve({state:s,data:gd,surface:"card",trigger:"",sourceId:"",actor:"p1",events:[]},{node:optionalCardNode as EffectNode}))).toBe(`composer "optional" needs an addressable effect node (a block slot or card effect)`);
  expect(thrown(()=>op.resolve({state:s,data:gd,surface:"card",trigger:"",sourceId:"",actor:"",events:[]},{card:{kind:"gain-bonus"}}))).toBe(`composer "optional" resolves only an effect node`);
  expect(effectChoiceResponses(s,gd)).toEqual([]);
  // Unvalidated content (no construction) whose optional precedes another on-play effect: the callers' rollback
  // undoes the opened choice.
  const unordered=choiceData(choiceBlockNode,[optionalCardNode,gain]);
  expect(thrown(()=>applyCardEffectsForTrigger(s,unordered,"p1",NODE_CARD,"on-play"))).toBe(`card move-1: effect op "optional" suspends (pending-choice), so it must be the last effect for trigger "on-play" (no continuation stack yet, T-DATA-024)`);
});

test("effect node address: resolves from game data",()=>{
  // Mirrors TestEffectNodeAddressResolvesFromGameData.
  const gd=choiceData(choiceBlockNode,[gain,optionalCardNode]);
  for(const [address,want] of [
    ["block:server-farm:underControl#/effects/underControl","choice"],
    ["block:server-farm:underControl#/effects/underControl/params/options/2","area-attack"],
    ["card:move-1:on-play#/effects/1","optional"],
    ["card:move-1:on-play#/effects/1/params/options/1/params/steps/1","place-pawn"],
  ] as const)expect([address,effectNodeAt(gd,address).node.op]).toEqual([address,want]);
  const ref=effectNodeAt(gd,"card:move-1:on-play#/effects/1");
  expect([ref.surface,ref.recordId,ref.trigger]).toEqual(["card","move-1","on-play"]);
  for(const address of [
    "","block:server-farm:underControl","block:server-farm#/effects/underControl",
    "block:server-farm:inCybernet#/effects/inCybernet","block:server-farm:underControl#/effects/inCybernet",
    "block:no-block:underControl#/effects/underControl","card:move-1:on-play#/effects/0","card:move-1:on-play#/effects/01",
    "card:move-1:end-turn#/effects/1","card:move-1:on-play#/effects/9","card:move-1:on-play#/effects/1/params/options/9",
    "card:move-1:on-play#/effects/1/params/steps/0","card:move-1:on-play#/effects/1/options/0/x","card:move-1:on-play#/effects/1/params/options",
    "zone:move-1:on-play#/effects/1","card:move-1:on-play#effects/1",
  ])expect([address,thrown(()=>effectNodeAt(gd,address))]).toEqual([address,`effect node address "${address}" does not name an effect node`]);
  expect([blockSlotAddress("yakuza","underControl"),cardEffectAddress("move-1","on-play",2)]).toEqual(["block:yakuza:underControl#/effects/underControl","card:move-1:on-play#/effects/2"]);
  expect([childNodeAddress("","steps",0),childNodeAddress(undefined,"steps",0),childNodeAddress("card:a:on-play#/effects/0","steps",3)]).toEqual(["","","card:a:on-play#/effects/0/params/steps/3"]);
});
