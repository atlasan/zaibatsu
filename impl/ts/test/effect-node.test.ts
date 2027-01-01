// Effect vocabulary node decoding (T-DATA-011). Mirrors impl/go/internal/domain/effect_node_test.go and
// TestTypedDecodeDropsNothing in impl/go/internal/data/typed_decode_test.go.
import {afterEach,expect,test} from "bun:test";
import {readdirSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {behaviourLibrary,expandBehaviourEntry,expandRecordRefs,loadBehaviours,parseBehaviours} from "../src/data/behaviours.ts";
import {findSpecDir,loadGameData} from "../src/data/index.ts";
import {composePacks,decodePack,PACK_COLLECTIONS,PACK_PLAY_COLLECTIONS,packLoadOrder,type Pack,type PackPlayCollection,type PackRecords} from "../src/data/packs.ts";
import type {GameData} from "../src/domain/types.ts";
import {copyCanonical,removeTempRepos,specData,writeManifestV2} from "./pack-repo.ts";
import {checkEffectEntry,decodeEffectNode,isEffectNode,UNEXPANDED_BEHAVIOUR} from "../src/domain/effect-node.ts";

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

afterEach(removeTempRepos);

/** The composed records of one mode of `root`, read afresh from the declared files of its closure (independently of
 *  the loader's pack source) and with behaviour references expanded against the closure library. */
function composedRecords(dir:string,root:string,mode:string):Record<PackPlayCollection,unknown[]>{
  const order=packLoadOrder<Pack>(root,id=>decodePack(id,readFileSync(join(dir,id,"pack.json"),"utf8")));
  const records=new Map<string,PackRecords>();
  const libraries=[];
  for(const pack of order){
    const own:PackRecords={};
    for(const collection of PACK_COLLECTIONS){
      const file=pack.files[collection];
      if(!file)continue;
      const tree=JSON.parse(readFileSync(join(dir,pack.id,file.path),"utf8")) as Record<string,unknown[]>;
      if(collection==="behaviours")libraries.push(parseBehaviours(tree));
      own[collection]=collection==="mode"?[tree]:tree[collection]??[];
    }
    records.set(pack.id,own);
  }
  const composition=composePacks(order,records,mode);
  // A pack that lends the mode only some records plays none of the others (Outbreak).
  for(const [pack,parts] of Object.entries((composition.mode as {components?:Record<string,Record<string,string[]>>}).components??{}))for(const collection of PACK_PLAY_COLLECTIONS){
    const kept=new Set(parts[collection]??[]),own=new Set(records.get(pack)![collection]??[]);
    composition.collections[collection]=composition.collections[collection].filter(record=>!own.has(record) || kept.has((record as {id:string}).id));
  }
  const library=behaviourLibrary(libraries);
  return Object.fromEntries(PACK_PLAY_COLLECTIONS.map(collection=>[collection,composition.collections[collection].map(record=>expandRecordRefs(collection,structuredClone(record),library,"record"))])) as Record<PackPlayCollection,unknown[]>;
}

test("typed decode drops nothing",()=>{
  // Mirrors TestTypedDecodeDropsNothing: every composed record of every collection of every materialized mode (each
  // mode of each pack under the pack loader, extend results included, after behaviour expansion, T-DATA-012 and
  // T-DATA-035) keeps every authored leaf in the loaded GameData (the TS loader may only add derived fields such as
  // boundarySpaces); each mode loads or fails with the play-set diagnostic; and every behaviour example expansion
  // passes the loader's effect checks intact.
  const behaviours=loadBehaviours(findSpecDir());
  const leafPaths=(value:unknown,path:string,out:Set<string>):Set<string>=>{
    if(Array.isArray(value))value.forEach((item,index)=>leafPaths(item,`${path}[${index}]`,out));
    else if(typeof value==="object" && value!==null)for(const [key,item] of Object.entries(value))leafPaths(item,`${path}.${key}`,out);
    else if(value!==0 && value!==false && value!=="" && value!==null && value!==undefined)out.add(path);
    return out;
  };
  const root=copyCanonical();
  writeManifestV2(root);
  const dir=specData(root);
  let modes=0;
  for(const pack of readdirSync(dir,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>entry.name).sort()){
    const declared=decodePack(pack,readFileSync(join(dir,pack,"pack.json"),"utf8"));
    if(declared.kind==="library")continue;
    const own=(collection:"mode"|"modes"):unknown[]=>{
      const file=declared.files[collection];
      if(!file)return [];
      const tree=JSON.parse(readFileSync(join(dir,pack,file.path),"utf8")) as {modes?:unknown[]};
      return collection==="mode"?[tree]:tree.modes??[];
    };
    for(const mode of [...own("mode"),...own("modes")].map(tree=>(tree as {id:string}).id)){
      modes++;
      let data:GameData;
      try{data=loadGameData(dir,pack,mode);}
      catch(error){expect([pack,mode,(error as Error).message.includes(`" plays packs `)]).toEqual([pack,mode,true]);continue;}
      // The composed records, read afresh and expanded as the loader expands them.
      const fresh=composedRecords(dir,pack,mode),cores=data.mode.centralCores;
      if(cores)fresh.blocks=(fresh.blocks as any[]).filter(block=>!block.isCentralCore || cores.includes(block.id));
      for(const collection of PACK_PLAY_COLLECTIONS){
        const loaded=(data[collection]??[]) as unknown[];
        expect([pack,mode,collection,loaded.length]).toEqual([pack,mode,collection,fresh[collection].length]);
        fresh[collection].forEach((record,index)=>{
          const got=leafPaths(loaded[index],"$",new Set());
          const lost=[...leafPaths(record,"$",new Set())].filter(path=>!got.has(path));
          expect(`${pack}/${mode} ${collection} record ${index}: ${lost.join(", ")}`).toBe(`${pack}/${mode} ${collection} record ${index}: `);
        });
      }
    }
  }
  expect(modes).toBeGreaterThan(0);
  for(const behaviour of behaviours.values())behaviour.examples.forEach((example,index)=>{
    for(const surface of behaviour.surfaces){
      const effect=expandBehaviourEntry({use:behaviour.id,with:example.with},behaviours,surface,"example");
      expect(()=>checkEffectEntry(effect)).not.toThrow();
      expect([behaviour.id,index,surface,effect]).toEqual([behaviour.id,index,surface,example.expands]);
    }
  });
});
