// Content-pack descriptor, load-order and composition tests (ADR-0028, T-DATA-031, T-DATA-033). Mirrors
// impl/go/internal/data/packs_test.go.
import {describe,expect,test} from "bun:test";
import {readFileSync,readdirSync} from "node:fs";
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
  // Mirrors TestCanonicalPackClosures. Reads spec/data/*/pack.json directly: the loaders do not read packs yet.
  const dirs=readdirSync(new URL("spec/data/",repo),{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>entry.name);
  const packs=new Map<string,Pack>(dirs.map(dir=>[dir,decodePack(dir,readRepo(`spec/data/${dir}/pack.json`))]));
  const want:Record<string,string[]>={shared:["shared"],speedrunners:["shared","speedrunners"],shadowraiders:["shared","speedrunners","shadowraiders"]};
  expect([...packs.keys()].sort()).toEqual(Object.keys(want).sort());
  for(const [root,ids] of Object.entries(want))expect(packLoadOrder(root,id=>packs.get(id)).map(pack=>pack.id)).toEqual(ids);
  expect(Object.fromEntries([...packs].map(([id,pack])=>[id,pack.kind]))).toEqual({shared:"library",speedrunners:"base",shadowraiders:"expansion"});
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
