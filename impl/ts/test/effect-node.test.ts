// Effect vocabulary node decoding (T-DATA-011). Mirrors impl/go/internal/domain/effect_node_test.go and
// TestTypedDecodeDropsNothing in impl/go/internal/data/typed_decode_test.go.
import {expect,test} from "bun:test";
import {existsSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {expandBehaviourEntry,expandBehaviourRefs,loadBehaviours} from "../src/data/behaviours.ts";
import {findSpecDir,loadDefault} from "../src/data/index.ts";
import {checkEffectEntry,decodeEffectNode,isEffectNode,UNEXPANDED_BEHAVIOUR} from "../src/domain/effect-node.ts";
import {repoRoot} from "./ops-catalog-reader.ts";

test("decodeEffectNode rejects malformed nodes",()=>{
  // Mirrors TestDecodeEffectNodeRejectsMalformedNodes.
  const node=decodeEffectNode({op:"sequence",text:"Both.",params:{steps:[{op:"area-attack"}]},when:{test:"has-pawn"}});
  expect(node).toEqual({op:"sequence",text:"Both.",params:{steps:[{op:"area-attack"}]},when:{test:"has-pawn"}});
  const cases:Array<[unknown,string]>=[
    [[1],"effect node: must be an object"],
    [{op:"x",kind:"area-attack"},`effect node: unknown field "kind"`],
    [{op:"x",when:{test:"t",x:1}},`effect node: unknown field "when.x"`],
    [{op:3},`effect node: field "op" has the wrong type`],
    [{op:"x",params:[1]},`effect node: field "params" has the wrong type`],
    [{op:"x",when:{test:2}},`effect node: field "when.test" has the wrong type`],
    [{op:"x",trigger:null},`effect node: field "trigger" has the wrong type`],
    [{op:""},"effect node: op is required"],
    [{op:"x",when:{}},"effect node: when.test is required"],
    [{use:"controlled-pawn-arrives"},UNEXPANDED_BEHAVIOUR],
    [{op:"x",use:"y"},UNEXPANDED_BEHAVIOUR],
    [{op:"x",trigger:""},`effect node: field "trigger" must not be empty`],
    [{op:"x",target:""},`effect node: field "target" must not be empty`],
    // Several defects: the first in the shared fixed order wins (mirrored in effect_node_test.go).
    [{op:3,text:null},`effect node: field "op" has the wrong type`],
    [{op:"x",params:null,when:{bad:1}},`effect node: unknown field "when.bad"`],
    [{op:"x",trigger:null,when:{test:"t",x:1}},`effect node: unknown field "when.x"`],
    [{text:5,op:""},`effect node: field "text" has the wrong type`],
    [{op:"x",when:{test:5,params:null}},`effect node: field "when.params" has the wrong type`],
    [{op:"",trigger:""},"effect node: op is required"],
    [{op:"x",target:"",trigger:""},`effect node: field "trigger" must not be empty`],
    [{op:"x",target:"",when:{}},`effect node: field "target" must not be empty`],
  ];
  const message=(raw:unknown):string=>{try{decodeEffectNode(raw);return "";}catch(error){return (error as Error).message;}};
  for(const [raw,want] of cases)expect([raw,message(raw)]).toEqual([raw,want]);
});

test("effect node slots keep their form and reject behaviour references",()=>{
  // Mirrors TestEffectNodeSlotsRoundTripAndRejectBehaviourReferences: the TS loader keeps raw JSON, so a node
  // stays a node, a legacy descriptor or string id stays as authored, and a {use} reference is rejected.
  expect(isEffectNode({op:"sequence",params:{steps:[]}})).toBe(true);
  expect(isEffectNode({kind:"area-attack",amount:2})).toBe(false);
  expect(isEffectNode("sp-hacktivism")).toBe(false);
  expect(()=>checkEffectEntry({kind:"gain-bonus",amount:1})).not.toThrow();
  expect(()=>checkEffectEntry("sp-hacktivism")).not.toThrow();
  expect(()=>checkEffectEntry({op:"gain-bonus",trigger:"end-turn",params:{amount:2}})).not.toThrow();
  expect(()=>checkEffectEntry({use:"controlled-pawn-arrives",with:{pawn:"cleaner-b"}})).toThrow(UNEXPANDED_BEHAVIOUR);
  expect(()=>checkEffectEntry({op:"sequence",params:{},extra:true})).toThrow(`effect node: unknown field "extra"`);
});

test("typed decode drops nothing",()=>{
  // Mirrors TestTypedDecodeDropsNothing: every authored block and action card field of both canonical
  // expansions, after behaviour expansion (T-DATA-012), survives loading (the TS loader may only add derived
  // fields such as boundarySpaces), and every behaviour example expansion passes the loader's effect checks intact.
  const behaviours=loadBehaviours(findSpecDir());
  const leafPaths=(value:unknown,path:string,out:Set<string>):Set<string>=>{
    if(Array.isArray(value))value.forEach((item,index)=>leafPaths(item,`${path}[${index}]`,out));
    else if(typeof value==="object" && value!==null)for(const [key,item] of Object.entries(value))leafPaths(item,`${path}.${key}`,out);
    else if(value!==0 && value!==false && value!=="" && value!==null && value!==undefined)out.add(path);
    return out;
  };
  for(const expansion of ["speedrunners","shadowraiders"]){
    const dir=join(repoRoot,"spec/data",expansion);
    if(!existsSync(join(dir,"blocks.json")))continue; // an expansion bundle still being authored
    const gd=loadDefault(expansion);
    for(const [file,key,loaded] of [["blocks.json","blocks",gd.blocks],["action-cards.json","cards",gd.cards]] as const){
      const raw=expandBehaviourRefs(JSON.parse(readFileSync(join(dir,file),"utf8")) as Record<string,unknown[]>,behaviours)[key]!;
      raw.forEach((record,index)=>{
        const got=leafPaths(loaded[index],"$",new Set());
        const lost=[...leafPaths(record,"$",new Set())].filter(path=>!got.has(path));
        expect(`${expansion}/${file} record ${index}: ${lost.join(", ")}`).toBe(`${expansion}/${file} record ${index}: `);
      });
    }
  }
  for(const behaviour of behaviours.values())behaviour.examples.forEach((example,index)=>{
    for(const surface of behaviour.surfaces){
      const effect=expandBehaviourEntry({use:behaviour.id,with:example.with},behaviours,surface,"example");
      expect(()=>checkEffectEntry(effect)).not.toThrow();
      expect([behaviour.id,index,surface,effect]).toEqual([behaviour.id,index,surface,example.expands]);
    }
  });
});
