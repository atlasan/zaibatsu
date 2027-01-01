// Content-pack descriptor, load-order, composition and loader tests (ADR-0028, T-DATA-031, T-DATA-033, T-DATA-035,
// T-DATA-036). Mirrors impl/go/internal/data/packs_test.go.
import {afterEach,describe,expect,test} from "bun:test";
import {existsSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import type {GameData,Threat} from "../domain/types.ts";
import {canonicalRoot,copyCanonical,removePackDescriptors,removeTempRepos,specData,tempRepo,unlist,writeFile,writeManifestV1,writeManifestV2} from "../../test/pack-repo.ts";
import {newGame} from "../engine/index.ts";
import {findSpecDir,loadDefault,loadGameData,loadMode,loadRegression,loadThreats,loadThreatsFrom,resolvePacks} from "./index.ts";
import {composePacks,decodePack,mergePatch,PACK_COLLECTIONS,PACK_PLAY_COLLECTIONS,packLoadOrder,type Composition,type Pack,type PackRecords} from "./packs.ts";

const repo=new URL("../../../../",import.meta.url);
const readRepo=(path:string)=>readFileSync(new URL(path,repo),"utf8");

/** The schema each collection's file validates against (pack.schema.json consts). */
const COLLECTION_SCHEMAS:Record<string,string>={
  behaviours:"spec/schema/behaviour.schema.json",
  blocks:"spec/schema/block.schema.json",
  pawns:"spec/schema/pawn.schema.json",
  cards:"spec/schema/action-card.schema.json",
  mode:"spec/schema/mode.schema.json",
  controlCards:"spec/schema/control-card.schema.json",
  threats:"spec/schema/threat.schema.json",
  missions:"spec/schema/mission-card.schema.json",
  modes:"spec/schema/mode.schema.json",
};

interface ComposedExpect{order:string[];playPacks?:string[];mode:string;ids?:Record<string,string[]>;records?:Record<string,Record<string,unknown>>;modes?:string[];behaviours?:string[]}
interface CompositionCase{
  name:string;packs:{id:string}[];legacy?:boolean;records?:Record<string,PackRecords>;root:string;mode?:string;
  expect:{order:string[]}|ComposedExpect|{error:string};
}

const idOf=(tree:unknown):string=>{
  const id=(tree as {id?:unknown}|null)?.id;
  if(typeof id!=="string")throw new Error(`emitted record without an id: ${JSON.stringify(tree)}`);
  return id;
};

function checkComposition(composition:Composition,want:ComposedExpect):void{
  expect(composition.order).toEqual(want.order);
  expect(composition.playPacks).toEqual(want.playPacks??[]);
  expect(idOf(composition.mode)).toBe(want.mode);
  for(const collection of Object.keys(want.ids??{}))expect(PACK_PLAY_COLLECTIONS as readonly string[]).toContain(collection);
  expect(Object.keys(composition.collections)).toEqual([...PACK_PLAY_COLLECTIONS]);
  for(const collection of PACK_PLAY_COLLECTIONS)expect([collection,composition.collections[collection].map(idOf)]).toEqual([collection,want.ids?.[collection]??[]]);
  for(const [collection,byId] of Object.entries(want.records??{})){
    const emitted=new Map(composition.collections[collection as keyof Composition["collections"]].map(tree=>[idOf(tree),tree] as const));
    for(const [id,tree] of Object.entries(byId))expect([collection,id,emitted.get(id)]).toEqual([collection,id,tree]);
  }
  expect(composition.modes.map(idOf)).toEqual(want.modes??[]);
  expect(composition.behaviours.map(idOf)).toEqual(want.behaviours??[]);
}

describe("pack composition vectors",()=>{
  // Mirrors TestPackCompositionVectors. A case without records checks the load order only (T-DATA-031); a case with
  // records also composes them (T-DATA-033).
  const golden=JSON.parse(readRepo("golden/pack-composition.json")) as {$comment:string;cases:CompositionCase[]};
  test("golden has a comment and cases",()=>{
    expect(golden.$comment.length).toBeGreaterThan(0);
    expect(golden.cases.length).toBeGreaterThan(0);
  });
  for(const vector of golden.cases){
    test(vector.name,()=>{
      const packs=new Map(vector.packs.map(raw=>{
        const pack=decodePack(raw.id,JSON.stringify(raw));
        if(vector.legacy && pack.id===vector.root)pack.legacy=true;
        return [pack.id,pack] as const;
      }));
      const run=()=>{
        const order=packLoadOrder(vector.root,id=>packs.get(id));
        const composition=vector.records===undefined?undefined:composePacks(order,new Map(Object.entries(vector.records)),vector.mode);
        return {order:order.map(pack=>pack.id),composition};
      };
      if("error" in vector.expect){expect(run).toThrow(new Error(vector.expect.error));return;}
      const {order,composition}=run();
      expect(order).toEqual(vector.expect.order);
      if(composition)checkComposition(composition,vector.expect as ComposedExpect);
    });
  }
});

/** RFC 7396 Appendix A, shared verbatim with TestMergePatchFollowsRFC7396 (Go): target, patch, result. */
const MERGE_PATCH_CASES:[target:string,patch:string,result:string][]=[
  [`{"a":"b"}`,`{"a":"c"}`,`{"a":"c"}`],
  [`{"a":"b"}`,`{"b":"c"}`,`{"a":"b","b":"c"}`],
  [`{"a":"b"}`,`{"a":null}`,`{}`],
  [`{"a":"b","b":"c"}`,`{"a":null}`,`{"b":"c"}`],
  [`{"a":["b"]}`,`{"a":"c"}`,`{"a":"c"}`],
  [`{"a":"c"}`,`{"a":["b"]}`,`{"a":["b"]}`],
  [`{"a":{"b":"c"}}`,`{"a":{"b":"d","c":null}}`,`{"a":{"b":"d"}}`],
  [`{"a":[{"b":"c"}]}`,`{"a":[1]}`,`{"a":[1]}`],
  [`["a","b"]`,`["c","d"]`,`["c","d"]`],
  [`{"a":"b"}`,`["c"]`,`["c"]`],
  [`{"a":"foo"}`,`null`,`null`],
  [`{"a":"foo"}`,`"bar"`,`"bar"`],
  [`{"e":null}`,`{"a":1}`,`{"e":null,"a":1}`],
  [`[1,2]`,`{"a":"b","c":null}`,`{"a":"b"}`],
  [`{}`,`{"a":{"bb":{"ccc":null}}}`,`{"a":{"bb":{}}}`],
];

test("mergePatch follows RFC 7396",()=>{
  // Mirrors TestMergePatchFollowsRFC7396. Neither input is modified.
  for(const [target,patch,result] of MERGE_PATCH_CASES){
    const t=JSON.parse(target) as unknown,p=JSON.parse(patch) as unknown;
    expect([target,patch,mergePatch(t,p)]).toEqual([target,patch,JSON.parse(result)]);
    expect([t,p]).toEqual([JSON.parse(target),JSON.parse(patch)]);
  }
  // A "__proto__" key stays data rather than changing the prototype.
  const merged=mergePatch({},JSON.parse(`{"__proto__":{"polluted":true}}`)) as Record<string,unknown>;
  expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
  expect(Object.keys(merged)).toEqual(["__proto__"]);
});

test("composePacks leaves its inputs unchanged",()=>{
  // Mirrors TestComposePacksLeavesInputsUnchanged: an extend result is a fresh tree, so editing it touches neither the
  // target record nor the patch, and file records are emitted as given.
  const sr=decodePack("sr",`{"packVersion":1,"id":"sr","name":"SR","kind":"base","dependsOn":[],"defaultMode":"sr-main","files":{}}`);
  const hb=decodePack("hb",`{"packVersion":1,"id":"hb","name":"HB","kind":"homebrew","dependsOn":["sr"],"defaultMode":"hb-run","files":{},"patches":[{"op":"extend","collection":"blocks","target":"a","id":"hb-a","set":{"art":{"side":"s"},"tags":["z"]}}]}`);
  const recordsRaw=`{"sr":{"blocks":[{"id":"a","expansion":"sr","art":{"front":"f"},"tags":["x"]}],"mode":[{"id":"sr-main"}]},"hb":{"modes":[{"id":"hb-run","expansions":["sr","hb"]}]}}`;
  const records=JSON.parse(recordsRaw) as Record<string,PackRecords>;
  const setBefore=JSON.stringify(hb.patches![0]!.set);
  const composition=composePacks([sr,hb],new Map(Object.entries(records)),"");
  const blocks=composition.collections.blocks;
  expect(blocks.length).toBe(2);
  expect(blocks[0]).toBe(records.sr!.blocks![0]);
  const built=blocks[1] as {art:Record<string,unknown>;tags:unknown[]};
  built.art.front="changed";
  built.tags[0]="changed";
  expect(records).toEqual(JSON.parse(recordsRaw));
  expect(JSON.stringify(hb.patches![0]!.set)).toBe(setBefore);
  expect(()=>composePacks([],new Map())).toThrow(new Error("compose packs: empty load order"));
});

/** Shared verbatim with TestDecodePackRejectsUnknownFields (Go). */
const DECODE_CASES:[name:string,dir:string,raw:string,error:string][]=[
  ["unknown top-level field","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"patches2":[]}`,`pack x: unknown field "patches2"`],
  ["unknown collection","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{"layouts":{"path":"layouts.json","schema":"spec/schema/block-layout.schema.json"}}}`,`pack x: unknown field "layouts"`],
  ["unknown file-entry field","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{"blocks":{"path":"blocks.json","schema":"spec/schema/block.schema.json","sha256":"0"}}}`,`pack x: unknown field "sha256"`],
  ["unknown rules field","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"rules":{"prefix":"XX","transcripts":[],"landing":"DOCS/rules/x.md"}}`,`pack x: unknown field "landing"`],
  ["unknown patch field","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"patches":[{"op":"extend","collection":"blocks","target":"a","id":"x-a","set":{},"where":"here"}]}`,`pack x: unknown field "where"`],
  ["case-mismatched key","x",`{"packVersion":1,"ID":"x","id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`,`pack x: unknown field "ID"`],
  ["first unknown key in code-point order","x",`{"zeta":1,"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"alpha":2}`,`pack x: unknown field "alpha"`],
  ["wrong scalar type","x",`{"packVersion":1,"id":"x","name":3,"kind":"base","dependsOn":[],"files":{}}`,`pack x: field "name" has the wrong type`],
  ["wrong list item type","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":["a",2],"files":{}}`,`pack x: field "dependsOn[1]" has the wrong type`],
  ["wrong nested type","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{"blocks":{"path":7,"schema":"spec/schema/block.schema.json"}}}`,`pack x: field "files.blocks.path" has the wrong type`],
  ["wrong patch type","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"patches":["extend"]}`,`pack x: field "patches[0]" has the wrong type`],
  ["not an object","x",`[]`,`pack x: pack.json must be a JSON object`],
  ["id differs from directory","x",`{"packVersion":1,"id":"y","name":"Y","kind":"base","dependsOn":[],"files":{}}`,`pack.json in directory x declares id "y"`],
  ["missing id","x",`{"packVersion":1,"name":"X","kind":"base","dependsOn":[],"files":{}}`,`pack.json in directory x declares id ""`],
  ["unsupported packVersion","x",`{"packVersion":2,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`,`pack x: unsupported packVersion 2`],
  ["missing packVersion","x",`{"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`,`pack x: unsupported packVersion 0`],
  ["negative zero packVersion","x",`{"packVersion":-0,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`,`pack x: unsupported packVersion 0`],
  ["large packVersion","x",`{"packVersion":1e21,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`,`pack x: unsupported packVersion 1e+21`],
  ["small packVersion","x",`{"packVersion":1e-7,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`,`pack x: unsupported packVersion 1e-7`],
  ["overflowing packVersion","x",`{"packVersion":1e400,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{}}`,`pack x: unsupported packVersion Infinity`],
  ["unknown kind","x",`{"packVersion":1,"id":"x","name":"X","kind":"dlc","dependsOn":[],"files":{}}`,`pack x: unknown kind "dlc"`],
  ["pack.json as a data file","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{"blocks":{"path":"pack.json","schema":"spec/schema/block.schema.json"}}}`,`pack x: file path "pack.json" must be a file name inside the pack directory`],
  ["path outside the pack directory","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{"pawns":{"path":"../pawns.json","schema":"spec/schema/pawn.schema.json"}}}`,`pack x: file path "../pawns.json" must be a file name inside the pack directory`],
  ["unsupported patch op","x",`{"packVersion":1,"id":"x","name":"X","kind":"base","dependsOn":[],"files":{},"patches":[{"op":"override","collection":"blocks","target":"a","id":"x-a","set":{}}]}`,`pack x patch x-a: unsupported op "override"`],
];

describe("decodePack rejects unknown fields and bad values",()=>{
  // Mirrors TestDecodePackRejectsUnknownFields.
  for(const [name,dir,raw,error] of DECODE_CASES)test(name,()=>expect(()=>decodePack(dir,raw)).toThrow(new Error(error)));
  test("invalid JSON keeps the prefix",()=>{
    for(const raw of [`{"packVersion":1,`,`{} {}`])expect(()=>decodePack("x",raw)).toThrow(/^pack x: invalid JSON: /);
  });
});

test("decodePack reads every field",()=>{
  // Mirrors TestDecodePackReadsEveryField. Null values are absent, as in the Go mirror.
  const raw=`{"$schema":"../../schema/pack.schema.json","$comment":"c","packVersion":1,"id":"neon-heist","name":"Neon Heist","description":null,"kind":"homebrew","dependsOn":["speedrunners"],"defaultMode":"neon-heist-run","files":{"modes":{"path":"modes.json","schema":"spec/schema/mode.schema.json"},"blocks":null},"patches":[{"op":"extend","collection":"blocks","target":"data-haven","id":"neon-heist-data-vault","set":{"name":"Neon Heist Data Vault","assetRefs":null},"note":"n"}]}`;
  const pack=decodePack("neon-heist",raw);
  expect(pack).toEqual({
    $schema:"../../schema/pack.schema.json",$comment:"c",packVersion:1,id:"neon-heist",name:"Neon Heist",kind:"homebrew",dependsOn:["speedrunners"],defaultMode:"neon-heist-run",
    files:{modes:{path:"modes.json",schema:"spec/schema/mode.schema.json"}},
    patches:[{op:"extend",collection:"blocks",target:"data-haven",id:"neon-heist-data-vault",set:{name:"Neon Heist Data Vault",assetRefs:null},note:"n"}],
  });
});

test("pack collections match the pack schema",()=>{
  // Mirrors TestPackCollectionsMatchPackSchema.
  const schema=JSON.parse(readRepo("spec/schema/pack.schema.json")) as {properties:{files:{properties:Record<string,{$ref:string}>}};$defs:Record<string,{properties:{schema:{const:string}}}>};
  const properties=schema.properties.files.properties;
  expect(Object.keys(properties)).toEqual([...PACK_COLLECTIONS]);
  for(const collection of PACK_COLLECTIONS){
    const def=properties[collection]!.$ref.replace("#/$defs/","");
    expect(schema.$defs[def]!.properties.schema.const).toBe(COLLECTION_SCHEMAS[collection]!);
  }
});

test("canonical pack closures",()=>{
  // Mirrors TestCanonicalPackClosures. Reads spec/data/*/pack.json directly, without the manifest gate.
  const dirs=readdirSync(new URL("spec/data/",repo),{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>entry.name);
  const packs=new Map<string,Pack>(dirs.map(dir=>[dir,decodePack(dir,readRepo(`spec/data/${dir}/pack.json`))]));
  const want:Record<string,string[]>={shared:["shared"],speedrunners:["shared","speedrunners"],shadowraiders:["shared","speedrunners","shadowraiders"],"neon-heist":["shared","speedrunners","neon-heist"]};
  expect([...packs.keys()].sort()).toEqual(Object.keys(want).sort());
  for(const [root,ids] of Object.entries(want))expect(packLoadOrder(root,id=>packs.get(id)).map(pack=>pack.id)).toEqual(ids);
  expect(Object.fromEntries([...packs].map(([id,pack])=>[id,pack.kind]))).toEqual({shared:"library",speedrunners:"base",shadowraiders:"expansion","neon-heist":"homebrew"});
  for(const collection of PACK_COLLECTIONS)for(const pack of packs.values()){
    const file=pack.files[collection];
    if(file)expect(file.schema).toBe(COLLECTION_SCHEMAS[collection]!);
  }
  expect(()=>packLoadOrder("homebrew",id=>packs.get(id))).toThrow(new Error("unknown pack homebrew"));
});

test("expansion fields are open pack ids",()=>{
  // Mirrors TestExpansionFieldsArePackIDs: record expansion fields and mode expansions are strings constrained by
  // pack.schema.json's packId pattern, with no closed enum of games (T-DATA-032).
  type Node=Record<string,unknown>;
  const field=(value:Node,path:string[]):Node=>path.reduce<Node>((node,key)=>{
    const next=node[key];
    if(typeof next!=="object"||next===null||Array.isArray(next))throw new Error(`schema has no object at ${path.join(".")}`);
    return next as Node;
  },value);
  const read=(name:string)=>JSON.parse(readRepo(`spec/schema/${name}`)) as Node;
  const packId=field(read("pack.schema.json"),["$defs","packId"]).pattern;
  expect(typeof packId).toBe("string");
  const sites:Array<[string,string[]]>=[
    ["block.schema.json",["properties","expansion"]],
    ["pawn.schema.json",["properties","expansion"]],
    ["control-card.schema.json",["properties","expansion"]],
    ["mode.schema.json",["properties","expansions","items"]],
  ];
  for(const [schema,path] of sites){
    const got=field(read(schema),path);
    expect([schema,got.type,got.pattern]).toEqual([schema,"string",packId]);
    expect([schema,"enum" in got]).toEqual([schema,false]);
  }
});

// Pack loader tests (T-DATA-035): the one pack pipeline of loadGameData, loadThreatsFrom and resolvePacks, on
// temporary repositories whose manifests test/pack-repo.ts derives (v2: one closure entry per pack.json; v1: the
// legacy layout). Mirrors the loader half of impl/go/internal/data/packs_test.go.

interface LoaderPack{fixture?:string;pack?:Record<string,unknown>|null;files?:Record<string,unknown>}
interface LoaderCase{
  name:string;manifest:"v1"|"v2";packs:Record<string,LoaderPack>;mutate?:Partial<Record<"stale"|"unlisted"|"delete",string>>;
  call:{fn:"load"|"loadMode"|"loadThreats";pack:string;mode?:string};
  expect:{ids?:Record<string,string[]>;mode?:string;modes?:string[];threats?:string[];contains?:Record<string,Record<string,unknown>>;error?:string;errorContains?:string;newGame?:LoaderNewGame};
}
/** A case's constructor check: newGame on the loaded GameData fails with exactly `error` (addendum d10). */
interface LoaderNewGame{playerNames:string[];seed:number;allowProvisional:boolean;error:string}
interface LoaderGolden{$comment:string;fixtures:Record<string,{pack:Record<string,unknown>;files:Record<string,unknown>}>;cases:LoaderCase[]}

const loaderGolden=():LoaderGolden=>JSON.parse(readRepo("golden/pack-loader-cases.json")) as LoaderGolden;
afterEach(removeTempRepos);

/** Writes a case's temporary repository and manifest, applies its mutation and returns its spec/data directory. */
function buildLoaderRepo(golden:LoaderGolden,vector:LoaderCase):string{
  const root=tempRepo();
  const dirs=Object.keys(vector.packs).sort();
  for(const dir of dirs){
    const spec=vector.packs[dir]!;
    const fixture=spec.fixture===undefined?undefined:golden.fixtures[spec.fixture];
    if(spec.fixture!==undefined && !fixture)throw new Error(`unknown fixture ${spec.fixture}`);
    let pack:unknown=fixture?structuredClone(fixture.pack):undefined;
    const files=new Map<string,unknown>(Object.entries(fixture?.files??{}));
    if(spec.pack!==undefined)pack=spec.pack===null?undefined:mergePatch(pack,spec.pack);
    for(const [name,content] of Object.entries(spec.files??{})){
      if(content===null)files.delete(name);
      else files.set(name,content);
    }
    if(pack!==undefined)writeFile(join(root,"spec","data",dir,"pack.json"),JSON.stringify(pack,null,2));
    for(const [name,content] of files)writeFile(join(root,"spec","data",dir,name),JSON.stringify(content,null,2));
  }
  if(vector.manifest==="v1")writeManifestV1(root,...dirs);
  else writeManifestV2(root);
  for(const [kind,path] of Object.entries(vector.mutate??{})){
    const target=join(root,...path.split("/"));
    if(kind==="stale")writeFileSync(target,`${readFileSync(target,"utf8")}\n`);
    else if(kind==="unlisted")unlist(root,path);
    else if(kind==="delete")rmSync(target);
    else throw new Error(`unknown mutation ${kind}`);
  }
  return specData(root);
}

/**
 * Replaces the temporary spec/data directory in a loader error with <specData> and writes the paths under it with
 * forward slashes, so vectors pin which pack's file a message names on every platform. Mirrors loaderCaseMessage.
 */
function loaderCaseMessage(error:unknown,specDataDir:string):string{
  const parts=(error as Error).message.split(specDataDir);
  for(let i=1;i<parts.length;i++){
    const match=/[: ]/.exec(parts[i]!);
    const end=match?match.index:parts[i]!.length;
    parts[i]=parts[i]!.slice(0,end).replaceAll("\\","/")+parts[i]!.slice(end);
  }
  return parts.join("<specData>");
}

/** Whether `want` matches `got`: objects by every key of want, arrays element-wise with equal length, scalars by equality. */
function jsonSubset(want:unknown,got:unknown):boolean{
  if(Array.isArray(want))return Array.isArray(got) && got.length===want.length && want.every((item,index)=>jsonSubset(item,got[index]));
  if(typeof want==="object" && want!==null){
    if(typeof got!=="object" || got===null || Array.isArray(got))return false;
    return Object.entries(want).every(([key,value])=>jsonSubset(value,(got as Record<string,unknown>)[key]));
  }
  return want===got;
}

function runLoaderCase(golden:LoaderGolden,vector:LoaderCase):void{
  const dir=buildLoaderRepo(golden,vector);
  const call=()=>vector.call.fn==="loadThreats"?loadThreatsFrom(dir,vector.call.pack):loadGameData(dir,vector.call.pack,vector.call.fn==="loadMode"?vector.call.mode:undefined);
  if(vector.expect.error!==undefined || vector.expect.errorContains!==undefined){
    let message:string|undefined;
    try{call();}catch(error){message=loaderCaseMessage(error,dir);}
    if(vector.expect.error!==undefined)expect(message).toBe(vector.expect.error);
    else expect(message).toContain(vector.expect.errorContains!);
    return;
  }
  const result=call();
  if(vector.call.fn==="loadThreats"){expect((result as Threat[]).map(threat=>threat.id)).toEqual(vector.expect.threats??[]);return;}
  const data=result as GameData;
  for(const collection of Object.keys(vector.expect.ids??{}))expect(PACK_PLAY_COLLECTIONS as readonly string[]).toContain(collection);
  for(const collection of PACK_PLAY_COLLECTIONS){
    const records=(data[collection]??[]) as Array<{id:string}>;
    expect([collection,records.map(record=>record.id)]).toEqual([collection,vector.expect.ids?.[collection]??[]]);
  }
  expect(data.mode.id).toBe(vector.expect.mode!);
  expect((data.modes??[]).map(mode=>mode.id)).toEqual(vector.expect.modes??[]);
  for(const [collection,byId] of Object.entries(vector.expect.contains??{})){
    const records=(data[collection as keyof GameData]??[]) as Array<{id:string}>;
    for(const [id,want] of Object.entries(byId)){
      const got=records.find(record=>record.id===id);
      expect([collection,id,got!==undefined && jsonSubset(want,got)]).toEqual([collection,id,true]);
    }
  }
  const check=vector.expect.newGame;
  if(check)expect(()=>newGame({data,playerNames:check.playerNames,seed:check.seed,allowProvisional:check.allowProvisional})).toThrow(new Error(check.error));
}

describe("pack loader cases",()=>{
  // Mirrors TestPackLoaderCases.
  const golden=loaderGolden();
  test("golden has a comment and cases",()=>{
    expect(golden.$comment.length).toBeGreaterThan(0);
    expect(golden.cases.length).toBeGreaterThan(0);
  });
  for(const vector of golden.cases)test(vector.name,()=>runLoaderCase(golden,vector));
});

/** Runs one vector of golden/pack-loader-cases.json by name. */
function runNamedLoaderCase(name:string):void{
  const golden=loaderGolden();
  const vector=golden.cases.find(item=>item.name===name);
  if(!vector)throw new Error(`golden/pack-loader-cases.json has no case "${name}"`);
  runLoaderCase(golden,vector);
}

test("loadMode keeps homebrew out of official modes",()=>{
  // Mirrors TestLoadModeKeepsHomebrewOutOfOfficialModes: a loaded homebrew pack never alters a mode that does not
  // play it (D3), while its own mode plays its records.
  runNamedLoaderCase("homebrew stays out of official modes");
  runNamedLoaderCase("homebrew card expands homebrew and library behaviours");
});

/** The spec/data directory of a temporary copy of the canonical data under a v2 manifest. */
function canonicalPackRepo():string{
  const root=copyCanonical();
  writeManifestV2(root);
  return specData(root);
}

test("pack load matches the legacy load",()=>{
  // Mirrors TestPackLoadMatchesLegacyLoad: the canonical data loads identically through the pack path (v2 manifest,
  // dependency closure, play set) and through the legacy descriptor (v1 manifest, no pack.json).
  const v2=canonicalPackRepo();
  const legacyRoot=copyCanonical();
  removePackDescriptors(legacyRoot);
  writeManifestV1(legacyRoot,"speedrunners","shadowraiders");
  const v1=specData(legacyRoot);
  const packOrder=resolvePacks(v2,"speedrunners");
  expect(packOrder.map(pack=>pack.id)).toEqual(["shared","speedrunners"]);
  expect(packOrder[1]!.legacy).toBeUndefined();
  const legacyOrder=resolvePacks(v1,"speedrunners");
  expect(legacyOrder.map(pack=>pack.id)).toEqual(["speedrunners"]);
  expect(legacyOrder[0]!.legacy).toBe(true);
  for(const mode of [undefined,"speedrunners-quick-match"])expect(loadGameData(v2,"speedrunners",mode)).toEqual(loadGameData(v1,"speedrunners",mode));
  expect(loadThreatsFrom(v2,"shadowraiders")).toEqual(loadThreatsFrom(v1,"shadowraiders"));
});

test("loadMode recomposes the play set",()=>{
  // Mirrors TestLoadModeRecomposesPlaySet: Outbreak plays Speedrunners with the one block Shadowraiders
  // lends it (Central Core 02), and modes lists every modes record of the closure.
  const dir=canonicalPackRepo();
  const outbreak=loadGameData(dir,"shadowraiders","outbreak");
  const speedrunners=loadGameData(dir,"speedrunners");
  const shadowraiders=loadGameData(dir,"shadowraiders");
  expect(outbreak.blocks).toEqual([...speedrunners.blocks.filter(block=>!block.isCentralCore),...shadowraiders.blocks.filter(block=>block.isCentralCore)]);
  expect([outbreak.pawns,outbreak.cards]).toEqual([speedrunners.pawns,speedrunners.cards]);
  const war=loadGameData(dir,"shadowraiders","total-war");
  expect([war.blocks.length,war.pawns.length,war.cards.length]).toEqual([speedrunners.blocks.length+shadowraiders.blocks.length,speedrunners.pawns.length+shadowraiders.pawns.length,speedrunners.cards.length+shadowraiders.cards.length]);
  expect([outbreak.threats,war.threats]).toEqual([[],shadowraiders.threats]);
  expect(outbreak.mode.id).toBe("outbreak");
  const modes=(outbreak.modes??[]).map(mode=>mode.id);
  expect(modes[0]).toBe("speedrunners-quick-match");
  expect(modes).toContain("outbreak");
});

test("Shadowraiders plays only its own records",()=>{
  // Mirrors TestLoadShadowraidersPlaysOnlyItsOwnRecords (D12).
  const data=loadGameData(canonicalPackRepo(),"shadowraiders");
  expect([data.blocks.length,data.pawns.length,data.cards.length,data.controlCards!.length,data.threats!.length]).toEqual([24,16,54,18,13]);
  expect(data.blocks.filter(block=>block.isCentralCore).map(block=>block.id)).toEqual(["central-core-02"]);
});

test("canonical data loads through the pack path",()=>{
  // Mirrors TestCanonicalDataLoadsThroughThePackPath: the canonical manifest is v2 (T-DATA-036), so the loaders
  // resolve the canonical closures from the pack.json files, never the legacy descriptor.
  for(const [root,want] of [["speedrunners",["shared","speedrunners"]],["shadowraiders",["shared","speedrunners","shadowraiders"]]] as const){
    const order=resolvePacks(findSpecDir(),root);
    expect([root,order.map(pack=>pack.id),order.at(-1)!.legacy??false]).toEqual([root,[...want],false]);
  }
  const outbreak=loadMode("shadowraiders","outbreak");
  expect(outbreak.blocks.length).toBeGreaterThan(0);
  expect(outbreak.threats).toEqual([]);
  expect(loadDefault("shadowraiders").mode.id).toBe("shadowraiders");
});

test("a v1 manifest beside the canonical pack.json files is rejected",()=>{
  // Mirrors TestV1ManifestBesideCanonicalPackDescriptorsIsRejected: loader case 7 against a copy of the canonical
  // data. The guard is on in every loader entry point (T-DATA-036), so canonical data never silently falls back to
  // the legacy descriptor.
  const root=copyCanonical();
  writeManifestV1(root,"speedrunners","shadowraiders");
  const dir=specData(root);
  const want=(pack:string)=>new Error(`spec validation manifest v1 cannot validate spec/data/${pack}/pack.json; run \`bun tools/validate-spec.ts\` from the repo root`);
  expect(()=>loadGameData(dir,"speedrunners")).toThrow(want("speedrunners"));
  expect(()=>loadThreatsFrom(dir,"shadowraiders")).toThrow(want("shadowraiders"));
  expect(()=>resolvePacks(dir,"speedrunners")).toThrow(want("speedrunners"));
});

const fixtureSpecDir=()=>join(canonicalRoot,"spec/fixtures/provisional-v1/spec/data");
const declaredCollections=(pack:Pack):string[]=>PACK_COLLECTIONS.filter(collection=>pack.files[collection]!==undefined);

test("loadRegression uses the legacy descriptor",()=>{
  // Mirrors TestLoadRegressionUsesLegacyDescriptor: the frozen corpus (v1 manifest, no pack.json, no shared
  // directory) resolves to the synthesized descriptor declaring only the files it has.
  const order=resolvePacks(fixtureSpecDir(),"speedrunners");
  expect(order.map(pack=>[pack.id,pack.kind,pack.legacy])).toEqual([["speedrunners","base",true]]);
  expect(declaredCollections(order[0]!)).toEqual(["blocks","pawns","cards","mode","modes"]);
  const data=loadRegression("speedrunners");
  expect(data.blocks.length).toBeGreaterThan(0);
  expect(data.regressionFixture).toBe("provisional-v1");
});

test("loadThreats regression uses the legacy descriptor",()=>{
  // Mirrors TestLoadThreatsRegressionUsesLegacyDescriptor.
  const order=resolvePacks(fixtureSpecDir(),"shadowraiders");
  expect(order.map(pack=>pack.legacy)).toEqual([true]);
  expect(declaredCollections(order[0]!)).toEqual(["controlCards","threats","missions","modes"]);
  expect(loadThreats("shadowraiders",true).map(threat=>threat.id)).toEqual(["guard"]);
});

test("resolved pack files live in their pack directory",()=>{
  // Mirrors TestResolvedPackFilesLiveInTheirPackDirectory: every file a resolved descriptor declares, synthesized
  // legacy descriptors included, is spec/data/<pack>/<path>, so a consumer of resolvePacks can map descriptors to
  // files. A v1 root reads the shared behaviours library without declaring it.
  for(const dir of [join(canonicalRoot,"spec","data"),fixtureSpecDir()]){
    for(const root of ["speedrunners","shadowraiders"]){
      for(const pack of resolvePacks(dir,root)){
        for(const collection of PACK_COLLECTIONS){
          const file=pack.files[collection];
          if(file)expect([dir,pack.id,collection,existsSync(join(dir,pack.id,file.path))]).toEqual([dir,pack.id,collection,true]);
        }
      }
    }
  }
});
