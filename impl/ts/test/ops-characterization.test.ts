import {newRng} from "../src/domain/rng.ts";
import {expect,test} from "bun:test";
import {loadDefault} from "../src/data/index.ts";
import type {BlockEffect,CardEffect,GameData} from "../src/domain/types.ts";
import {applyBlockEffect,applyBlockEffectForTrigger,applyCardEffectsForTrigger,newGame,snapshot,type BlockEffectTrigger,type EffectResolution} from "../src/engine/index.ts";
import {validateDeclaredOps} from "../src/engine/ops-registry.ts";
import {readOpCatalog} from "./ops-catalog-reader.ts";

// Characterization of block and card effect dispatch (T-DATA-004, ADR-0027). The table is
// shared literally with impl/go/internal/engine/ops_characterization_test.go and was recorded on
// the pre-registry switch dispatchers; the registry move left every row unchanged. T-DATA-009 then
// deliberately flipped the reserved-kind rows from inert to "unsupported <surface> effect" errors.
//
// Fixture: canonical speedrunners data (experimental profile, two players, seed 42), a fresh
// game per row, and the origin block marked as controlled by p1. Block rows author the effect
// into the origin block's slot and call applyBlockEffectForTrigger; trigger "" calls
// applyBlockEffect directly with the origin block unchanged. Card rows author one synthetic
// on-icebreak card and call applyCardEffectsForTrigger. A row expects the resolution kind
// ("" for none), the error substring ("" for success; Go also returns the resolution with that
// error where a resolution is listed, while TS throws), and whether the canonical snapshot changed.
type Row=readonly [surface:"block"|"card",kind:string,trigger:string,coord:boolean,player:string,resolution:string,error:string,mutates:boolean];

type Descriptor={amount?:number;target?:string;text?:string;scope?:"adjacent-blocks"|"cybernet";optional?:true;markerThreshold?:number;minimumControlledPawns?:number};
const EFFECTS:Record<string,Descriptor>={
  "all-players":{},
  "area-attack":{amount:1},
  "attack-pawn":{amount:1,scope:"adjacent-blocks",optional:true},
  "collect-block-bonus":{},
  "controller-core":{target:"broadcast"},
  "custom":{text:"characterization"},
  "discard-hands-above-markers":{markerThreshold:5},
  "discard-pawn-attachments":{scope:"cybernet"},
  "discard-per-controlled-pawn":{},
  "draw-cards":{amount:1},
  "gain-bonus":{amount:1},
  "gain-bonus-all-players":{amount:1},
  "gain-control-card":{},
  "gain-target-control":{},
  "modify-ice":{},
  "place-block-bonus":{amount:1},
  "place-controlled-pawn":{target:"gynoid"},
  "place-neutral-pawn":{target:"idoru"},
  "place-pawn":{target:"idoru"},
  "return-control-marker":{amount:1},
  "sacrifice-pawn":{},
  "sacrifice-per-player":{amount:1,minimumControlledPawns:2},
};

const ROWS:readonly Row[]=[
  ["block","","inCybernet",true,"","","",false],
  ["block","","underControl",true,"","","",false],
  ["block","","",true,"","","",false],
  ["block","all-players","inCybernet",true,"","","unsupported block effect \"all-players\"",false],
  ["block","all-players","underControl",true,"","","unsupported block effect \"all-players\"",false],
  ["block","all-players","",true,"","","unsupported block effect \"all-players\"",false],
  ["block","area-attack","inCybernet",true,"","area-attack","",true],
  ["block","area-attack","underControl",true,"","area-attack","",true],
  ["block","area-attack","",true,"","area-attack","",true],
  ["block","attack-pawn","inCybernet",true,"","pending-block-attack","targeted block attack requires under-control timing, adjacent scope, optional choice and positive skulls",false],
  ["block","attack-pawn","underControl",true,"","pending-block-attack","",true],
  ["block","attack-pawn","",true,"","pending-block-attack","",true],
  ["block","collect-block-bonus","inCybernet",true,"","block-bonus","block bonus requires placement of one counter and collection on control",false],
  ["block","collect-block-bonus","underControl",true,"","block-bonus","block bonus requires placement of one counter and collection on control",false],
  ["block","collect-block-bonus","",true,"","block-bonus","the placed physical block counter is missing",false],
  ["block","controller-core","inCybernet",true,"","controller-core","",false],
  ["block","controller-core","underControl",true,"","controller-core","",false],
  ["block","controller-core","",true,"","controller-core","",false],
  ["block","custom","inCybernet",true,"","","unsupported block effect \"custom\"",false],
  ["block","custom","underControl",true,"","","unsupported block effect \"custom\"",false],
  ["block","custom","",true,"","","unsupported block effect \"custom\"",false],
  ["block","discard-hands-above-markers","inCybernet",true,"","marker-hand-discard","marker hand discard requires under-control timing and a positive exclusive threshold without other costs/targets",false],
  ["block","discard-hands-above-markers","underControl",true,"","marker-hand-discard","",false],
  ["block","discard-hands-above-markers","",true,"","marker-hand-discard","marker hand discard requires the source descriptor",false],
  ["block","discard-pawn-attachments","inCybernet",true,"","pending-block-detach","pawn detachment requires mandatory under-control timing and Cybernet scope without extra costs or targets",false],
  ["block","discard-pawn-attachments","underControl",true,"","pending-block-detach","",true],
  ["block","discard-pawn-attachments","",true,"","pending-block-detach","pawn detachment source is unavailable",false],
  ["block","discard-per-controlled-pawn","inCybernet",true,"","pending-discard","",true],
  ["block","discard-per-controlled-pawn","underControl",true,"","pending-discard","",true],
  ["block","discard-per-controlled-pawn","",true,"","pending-discard","",true],
  ["block","gain-bonus-all-players","inCybernet",true,"","gain-bonus-all-players","",true],
  ["block","gain-bonus-all-players","underControl",true,"","gain-bonus-all-players","",true],
  ["block","gain-bonus-all-players","",true,"","gain-bonus-all-players","",true],
  ["block","gain-control-card","inCybernet",true,"","","a block control card requires exactly one physical card for the block",false],
  ["block","gain-control-card","underControl",true,"","","a block control card requires exactly one physical card for the block",false],
  ["block","gain-control-card","",true,"","","a block control card requires exactly one physical card for the block",false],
  ["block","modify-ice","inCybernet",true,"","","unsupported block effect \"modify-ice\"",false],
  ["block","modify-ice","underControl",true,"","","unsupported block effect \"modify-ice\"",false],
  ["block","modify-ice","",true,"","","unsupported block effect \"modify-ice\"",false],
  ["block","place-block-bonus","inCybernet",true,"","block-bonus","block bonus requires placement of one counter and collection on control",false],
  ["block","place-block-bonus","underControl",true,"","block-bonus","block bonus requires placement of one counter and collection on control",false],
  ["block","place-block-bonus","",true,"","block-bonus","no block counter placement effect",false],
  // Guard messages are shared (T-DATA-016): both mirrors end "matching physical pawn/card".
  ["block","place-controlled-pawn","inCybernet",true,"","place-pawn","matching physical pawn/card",false],
  ["block","place-controlled-pawn","underControl",true,"","place-pawn","matching physical pawn/card",false],
  ["block","place-controlled-pawn","",true,"","place-pawn","matching physical pawn/card",false],
  ["block","place-neutral-pawn","inCybernet",true,"","","neutral placement requires one matching printed pawn space and a known pawn",false],
  ["block","place-neutral-pawn","underControl",true,"","","neutral placement requires one matching printed pawn space and a known pawn",false],
  ["block","place-neutral-pawn","",true,"","","neutral placement requires one matching printed pawn space and a known pawn",false],
  ["block","place-pawn","inCybernet",true,"","place-pawn","",true],
  ["block","place-pawn","underControl",true,"","place-pawn","",true],
  ["block","place-pawn","",true,"","place-pawn","",true],
  ["block","return-control-marker","inCybernet",true,"","","Cybernet marker removal is unresolved; Hacktivism remains provisional",false],
  ["block","return-control-marker","underControl",true,"","","Cybernet marker removal is unresolved; Hacktivism remains provisional",false],
  ["block","return-control-marker","",true,"","","Cybernet marker removal is unresolved; Hacktivism remains provisional",false],
  ["block","sacrifice-per-player","inCybernet",true,"","pending-sacrifice","",false],
  ["block","sacrifice-per-player","underControl",true,"","","unsupported per-player sacrifice descriptor",false],
  ["block","sacrifice-per-player","",true,"","pending-sacrifice","",false],
  ["card","all-players","on-icebreak",false,"p1","","unsupported card effect \"all-players\"",false],
  ["card","all-players","on-icebreak",true,"p1","","unsupported card effect \"all-players\"",false],
  ["card","area-attack","on-icebreak",false,"p1","","unsupported card effect \"area-attack\"",false],
  ["card","area-attack","on-icebreak",true,"p1","","unsupported card effect \"area-attack\"",false],
  ["card","custom","on-icebreak",false,"p1","","unsupported card effect \"custom\"",false],
  ["card","custom","on-icebreak",true,"p1","","unsupported card effect \"custom\"",false],
  ["card","draw-cards","on-icebreak",false,"p1","","unsupported card effect \"draw-cards\"",false],
  ["card","draw-cards","on-icebreak",true,"p1","","unsupported card effect \"draw-cards\"",false],
  ["card","gain-bonus","on-icebreak",false,"p1","gain-bonus","",true],
  ["card","gain-bonus","on-icebreak",true,"p1","gain-bonus","",true],
  ["card","gain-control-card","on-icebreak",false,"p1","","unsupported card effect \"gain-control-card\"",false],
  ["card","gain-control-card","on-icebreak",true,"p1","","unsupported card effect \"gain-control-card\"",false],
  ["card","gain-target-control","on-icebreak",false,"p1","","",false],
  ["card","gain-target-control","on-icebreak",true,"p1","","",false],
  ["card","modify-ice","on-icebreak",false,"p1","","unsupported card effect \"modify-ice\"",false],
  ["card","modify-ice","on-icebreak",true,"p1","","unsupported card effect \"modify-ice\"",false],
  ["card","place-pawn","on-icebreak",false,"p1","","",false],
  ["card","place-pawn","on-icebreak",true,"p1","place-pawn","",true],
  ["card","sacrifice-pawn","on-icebreak",false,"p1","","unsupported card effect \"sacrifice-pawn\"",false],
  ["card","sacrifice-pawn","on-icebreak",true,"p1","","unsupported card effect \"sacrifice-pawn\"",false],
  ["card","gain-bonus","on-icebreak",true,"","","",false],
  ["card","place-pawn","on-icebreak",true,"","","",false],
];

let canonical:GameData|undefined;
function game(){
  canonical??=loadDefault("speedrunners");
  const s=newGame({data:canonical,allowProvisional:true,playerNames:["A","B"],seed:42}),origin={q:0,r:0},placed=s.cybernet.at(origin);
  if(!placed)throw new Error("characterization fixture needs a block at the origin");
  placed.ownerId="p1";
  // Reseed after setup so the dice rows do not depend on how many draws the canonical setup used (mirrors Go).
  s.rng=newRng(3);
  return {s,gd:{...canonical,blocks:[...canonical.blocks],cards:[...canonical.cards]} as GameData,origin};
}

function run(row:Row):{resolution:string;error:string;mutates:boolean}{
  const [surface,kind,trigger,coord,player]=row,{s,gd,origin}=game(),before=snapshot(s);
  let res:EffectResolution|undefined,error="";
  try{
    if(surface==="block"){
      const effect:BlockEffect=kind===""?"sp-characterization":{...EFFECTS[kind],kind} as BlockEffect;
      if(trigger===""){res=applyBlockEffect(s,gd,origin,effect);}
      else{
        const at=gd.blocks.findIndex(block=>block.id===s.cybernet.at(origin)!.blockId);
        gd.blocks[at]={...gd.blocks[at]!,effects:trigger==="inCybernet"?{inCybernet:effect}:{underControl:effect}};
        res=applyBlockEffectForTrigger(s,gd,origin,trigger as BlockEffectTrigger);
      }
    }else{
      const {amount,target,text}=EFFECTS[kind]!;
      const effect={kind,trigger,...(amount!==undefined?{amount}:{}),...(target!==undefined?{target}:{}),...(text!==undefined?{text}:{})} as CardEffect;
      gd.cards.push({id:"characterization",name:"characterization",effects:[effect]});
      res=applyCardEffectsForTrigger(s,gd,player,"characterization","on-icebreak",coord?origin:undefined)[0];
    }
  }catch(caught){error=(caught as Error).message;res=undefined;}
  return {resolution:res?.kind??"",error,mutates:snapshot(s)!==before};
}

test("effect dispatch characterization matches the shared table",()=>{
  const problems:string[]=[];
  for(const row of ROWS){
    const [surface,kind,trigger,coord,player,resolution,error,mutates]=row,got=run(row),name=`${surface}/${kind}@${trigger} coord=${coord} player="${player}"`;
    if(error===""?got.error!=="":!got.error.includes(error))problems.push(`${name}: error "${got.error}", want "${error}"`);
    // TS throws where Go returns a resolution together with its error.
    if(got.resolution!==(error===""?resolution:""))problems.push(`${name}: resolution "${got.resolution}", want "${error===""?resolution:""}"`);
    if(got.mutates!==mutates)problems.push(`${name}: snapshot changed ${got.mutates}, want ${mutates}`);
  }
  expect(problems).toEqual([]);
});

/** Canonical data with fresh block and card arrays, plus the index of the Central Core (which authors no effects). */
function failClosedData():{gd:GameData;core:number}{
  canonical??=loadDefault("speedrunners");
  const gd={...canonical,blocks:[...canonical.blocks],cards:[...canonical.cards]} as GameData,core=gd.blocks.findIndex(block=>block.isCentralCore);
  if(core<0)throw new Error("fail-closed fixture needs a Central Core");
  if(gd.blocks[core]!.effects?.inCybernet!==undefined || gd.blocks[core]!.effects?.underControl!==undefined)throw new Error("fail-closed fixture expects a Central Core without effects");
  return {gd,core};
}
const setBlockSlot=(gd:GameData,at:number,trigger:string,effect:BlockEffect)=>{gd.blocks[at]={...gd.blocks[at]!,effects:trigger==="inCybernet"?{inCybernet:effect}:{underControl:effect}};};
const constructionError=(gd:GameData):string=>{try{newGame({data:gd,allowProvisional:true,playerNames:["A","B"],seed:42});return "";}catch(caught){return (caught as Error).message;}};
const declaredOpsError=(gd:GameData):string=>{try{validateDeclaredOps(gd);return "";}catch(caught){return (caught as Error).message;}};

// T-DATA-009 for every reserved catalog binding: dispatch throws "unsupported <surface> effect" without
// changing state, and newGame rejects content declaring the kind in any binding trigger, even with
// allowProvisional. Twin: TestReservedOpKindsFailClosed in impl/go/internal/engine/ops_characterization_test.go.
test("reserved effect kinds fail closed",()=>{
  const reserved=readOpCatalog().bindings.filter(binding=>binding.disposition==="reserved");
  expect(reserved.length).toBeGreaterThan(0);
  for(const binding of reserved)for(const trigger of binding.triggers){
    const name=`${binding.surface}/${binding.kind}@${trigger}`,row:Row=[binding.surface as "block"|"card",binding.kind,binding.surface==="block"?trigger:"on-icebreak",true,"p1","","",false];
    expect({name,...run(row)}).toEqual({name,resolution:"",error:`unsupported ${binding.surface} effect "${binding.kind}"`,mutates:false});
    const {gd,core}=failClosedData();
    let want=`unsupported card effect "${binding.kind}"`;
    if(binding.surface==="block"){setBlockSlot(gd,core,trigger,{...EFFECTS[binding.kind],kind:binding.kind} as BlockEffect);want=`unsupported block effect "${binding.kind}" on ${trigger}`;}
    else gd.cards.push({id:"fail-closed",name:"fail-closed",effects:[{kind:binding.kind,trigger} as CardEffect]});
    expect({name,error:constructionError(gd)}).toEqual({name,error:want});
  }
});

// The remaining fail-closed cases (T-DATA-009); a card node naming the attachment-only op gain-target-control is
// rejected on any trigger and as a composer step (T-DATA-023). Twin: TestValidateDeclaredOps.
test("validateDeclaredOps fails closed",()=>{
  const base=failClosedData(),coreId=base.gd.blocks[base.core]!.id;
  expect(declaredOpsError(base.gd)).toBe("");
  const attachOnlyNode=`card fail-closed: op "gain-target-control" resolves only when its card is attached and cannot be authored as an effect node`;
  const cases:readonly [name:string,edit:(gd:GameData,core:number)=>void,want:string][]=[
    ["string-form id",(gd,core)=>setBlockSlot(gd,core,"underControl","sp-hacktivism"),`legacy block effect id "sp-hacktivism" on ${coreId} is supported only by the provisional-v1 fixture`],
    ["unknown block kind",(gd,core)=>setBlockSlot(gd,core,"inCybernet",{kind:"no-such-kind"} as unknown as BlockEffect),`unsupported block effect "no-such-kind" on inCybernet`],
    ["bound kind outside its triggers",(gd,core)=>setBlockSlot(gd,core,"underControl",{kind:"gain-bonus-all-players",amount:1} as BlockEffect),`unsupported block effect "gain-bonus-all-players" on underControl`],
    ["bound kind inside its triggers",(gd,core)=>setBlockSlot(gd,core,"inCybernet",{kind:"gain-bonus-all-players",amount:1} as BlockEffect),""],
    ["attachment-time card kind",gd=>{gd.cards.push({id:"fail-closed",name:"fail-closed",effects:[{kind:"gain-target-control",trigger:"on-attach"} as CardEffect]});},""],
    ["card node gain-target-control on-play",gd=>{gd.cards.push({id:"fail-closed",name:"fail-closed",effects:[{op:"gain-target-control",trigger:"on-play"}]});},attachOnlyNode],
    ["card node gain-target-control on-attach",gd=>{gd.cards.push({id:"fail-closed",name:"fail-closed",effects:[{op:"gain-target-control",trigger:"on-attach"}]});},attachOnlyNode],
    ["card node gain-target-control as a composer step",gd=>{gd.cards.push({id:"fail-closed",name:"fail-closed",effects:[{op:"sequence",trigger:"on-play",params:{steps:[{op:"gain-target-control"}]}}]});},attachOnlyNode],
    ["unknown card kind",gd=>{gd.cards.push({id:"fail-closed",name:"fail-closed",effects:[{kind:"no-such-kind"} as unknown as CardEffect]});},`unsupported card effect "no-such-kind"`],
    ["null block slot",(gd,core)=>setBlockSlot(gd,core,"inCybernet",null as unknown as BlockEffect),""],
    ["kind-less card effect",gd=>{gd.cards.push({id:"fail-closed",name:"fail-closed",effects:[{trigger:"on-play"} as unknown as CardEffect]});},`unsupported card effect ""`],
  ];
  for(const [name,edit,want] of cases){
    const {gd,core}=failClosedData();edit(gd,core);
    expect({name,error:declaredOpsError(gd)}).toEqual({name,error:want});
  }
  const fixture=failClosedData();
  setBlockSlot(fixture.gd,fixture.core,"underControl",{kind:"custom"} as BlockEffect);
  expect(constructionError({...fixture.gd,regressionFixture:"provisional-v1"})).toBe("");
});
