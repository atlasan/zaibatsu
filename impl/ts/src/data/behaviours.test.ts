// Shared behaviours library and load-time {use, with} expansion (ADR-0027, T-DATA-012).
// Mirrors impl/go/internal/data/behaviours_test.go.
import {afterEach,expect,test} from "bun:test";
import {cpSync,existsSync,mkdirSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {expandBehaviourEntry,expandBehaviourRefs,loadBehaviours,parseBehaviours,BEHAVIOURS_FILE,type BehaviourLibrary,type BehaviourSurface} from "./behaviours.ts";
import {findSpecDir,loadDefault,loadGameData,loadRegression} from "./index.ts";

const repoRoot=join(import.meta.dir,"..","..","..","..");
const goldenUrl=new URL("../../../../golden/behaviours-expansion.json",import.meta.url);

/**
 * Synthetic behaviours for the cases the canonical library cannot reach: a nested reference, a card behaviour
 * with trigger/text overrides and an array substitution, an optional with value, and a malformed substitution.
 * Stored in the golden, so the Go mirror expands exactly the same library.
 */
const SYNTHETIC={behaviours:[
  {id:"nested",summary:"References another behaviour.",surfaces:["block","card"],with:{type:"object",additionalProperties:false,properties:{}},
    effect:{op:"sequence",params:{steps:[{use:"sacrifice-per-player",with:{minimumControlledPawns:2}}]}},examples:[]},
  {id:"listed",summary:"A card placement with a listed value.",surfaces:["card"],
    with:{type:"object",additionalProperties:false,required:["pawn"],properties:{pawn:{type:"string"},extra:{type:"string"}}},
    effect:{kind:"place-pawn",target:{$with:"pawn"},list:[{$with:"extra"}],text:"Printed."},examples:[]},
  {id:"optional",summary:"An attack whose amount is optional.",surfaces:["block"],
    with:{type:"object",additionalProperties:false,properties:{amount:{type:"integer"}}},
    effect:{kind:"area-attack",amount:{$with:"amount"}},examples:[]},
  {id:"malformed",summary:"A malformed substitution.",surfaces:["block"],with:{type:"object",additionalProperties:false,properties:{}},
    effect:{kind:"area-attack",amount:{$with:1}},examples:[]},
]};

type Case={name:string;library:"canonical"|"synthetic";surface:BehaviourSurface;entry:unknown};
/** Shared expansion cases; the golden records each one's expansion or error message. */
const CASES:Case[]=[
  {name:"legacy descriptor passes through",library:"canonical",surface:"block",entry:{kind:"area-attack",amount:2}},
  {name:"card override of trigger and text",library:"synthetic",surface:"card",entry:{use:"listed",with:{pawn:"cracker",extra:"Extra."},trigger:"end-turn",text:"Override."}},
  {name:"absent optional value drops its property",library:"synthetic",surface:"block",entry:{use:"optional"}},
  {name:"present optional value",library:"synthetic",surface:"block",entry:{use:"optional",with:{amount:2},text:"Two skulls."}},
  {name:"unknown behaviour",library:"canonical",surface:"block",entry:{use:"no-such-behaviour"}},
  {name:"unknown reference key",library:"canonical",surface:"block",entry:{use:"sacrifice-per-player",with:{minimumControlledPawns:2},params:{},kind:"x"}},
  {name:"reference without an id",library:"canonical",surface:"block",entry:{use:7}},
  {name:"behaviour on another surface",library:"canonical",surface:"card",entry:{use:"sacrifice-per-player",with:{minimumControlledPawns:2}}},
  {name:"with that is not an object",library:"canonical",surface:"block",entry:{use:"sacrifice-per-player",with:[2]}},
  {name:"missing with key",library:"canonical",surface:"block",entry:{use:"sacrifice-per-player"}},
  {name:"unknown with key",library:"canonical",surface:"block",entry:{use:"sacrifice-per-player",with:{minimumControlledPawns:2,zeta:1,amount:3}}},
  {name:"trigger on a block slot",library:"canonical",surface:"block",entry:{use:"sacrifice-per-player",with:{minimumControlledPawns:2},trigger:"on-play"}},
  {name:"empty card trigger",library:"synthetic",surface:"card",entry:{use:"listed",with:{pawn:"cracker",extra:"e"},trigger:""}},
  {name:"text that is not a string",library:"canonical",surface:"block",entry:{use:"sacrifice-per-player",with:{minimumControlledPawns:2},text:5}},
  {name:"nested behaviour reference",library:"synthetic",surface:"block",entry:{use:"nested"}},
  {name:"nested reference through a with value",library:"synthetic",surface:"card",entry:{use:"listed",with:{pawn:{use:"nested"},extra:"e"}}},
  {name:"absent with value inside an array",library:"synthetic",surface:"card",entry:{use:"listed",with:{pawn:"cracker"}}},
  {name:"malformed substitution",library:"synthetic",surface:"block",entry:{use:"malformed"}},
  // Keys and ids are quoted verbatim (Go "%s", not %q) and keys sort by code point (Go byte order), so these
  // messages match across mirrors even for a quote, a control character and characters on either side of the BMP.
  {name:"reference key needing escapes quoted verbatim",library:"canonical",surface:"block",entry:{use:"sacrifice-per-player",["a"+String.fromCharCode(34)+"b"]:1}},
  {name:"behaviour id with a control character quoted verbatim",library:"canonical",surface:"block",entry:{use:"bad"+String.fromCharCode(9)+"id"}},
  {name:"with keys ordered by code point",library:"canonical",surface:"block",entry:{use:"sacrifice-per-player",with:{minimumControlledPawns:2,[String.fromCodePoint(0x1f600)]:1,[String.fromCodePoint(0xff5e)]:1}}},
];
const SITE="site";

const canonicalLibrary=():BehaviourLibrary=>loadBehaviours(findSpecDir());

/** Expands every canonical example on each of its surfaces and every shared case: the golden evidence. */
function evidence(){
  const canonical=canonicalLibrary(),synthetic=parseBehaviours(structuredClone(SYNTHETIC));
  const examples=[...canonical.values()].flatMap(behaviour=>behaviour.examples.flatMap((example,index)=>behaviour.surfaces.map(surface=>(
    {behaviour:behaviour.id,example:index,surface,expands:expandBehaviourEntry({use:behaviour.id,with:structuredClone(example.with)},canonical,surface,SITE)}))));
  const cases=CASES.map(item=>{
    const library=item.library==="canonical"?canonical:synthetic;
    try{return {...item,expands:expandBehaviourEntry(structuredClone(item.entry),library,item.surface,SITE)};}
    catch(error){return {...item,error:(error as Error).message};}
  });
  return {site:SITE,synthetic:SYNTHETIC,examples,cases};
}

test("behaviour expansion: shared golden",()=>{
  // Mirrors TestBehaviourExpansionSharedGolden. Regenerate with UPDATE_GOLDEN=1 bun test impl/ts/src/data/behaviours.test.ts.
  const value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(goldenUrl,`${JSON.stringify(value,null,2)}\n`);
  expect(value).toEqual(JSON.parse(readFileSync(goldenUrl,"utf8")));
  // Every canonical example expands to its documented expansion.
  const canonical=canonicalLibrary();
  for(const entry of value.examples)expect(entry.expands).toEqual(canonical.get(entry.behaviour)!.examples[entry.example]!.expands);
});

test("behaviour expansion: rejects unknown, nested and missing references",()=>{
  // Mirrors TestBehaviourExpansionRejectsUnknownNestedAndMissing.
  const errors=new Map(evidence().cases.map(item=>[item.name,"error" in item?item.error:undefined]));
  expect(errors.get("unknown behaviour")).toBe(`unknown behaviour "no-such-behaviour" at site`);
  expect(errors.get("nested behaviour reference")).toBe(`nested behaviour reference in behaviour "nested" at site`);
  expect(errors.get("nested reference through a with value")).toBe(`nested behaviour reference in behaviour "listed" at site`);
  expect(errors.get("missing with key")).toBe(`behaviour "sacrifice-per-player" at site is missing with key "minimumControlledPawns"`);
  expect(errors.get("unknown with key")).toBe(`behaviour "sacrifice-per-player" at site has unknown with key "amount"`);
  expect(errors.get("unknown reference key")).toBe(`behaviour reference at site has unknown key "kind"`);
  expect(errors.get("behaviour on another surface")).toBe(`behaviour "sacrifice-per-player" at site does not apply to card effects`);
  expect(errors.get("trigger on a block slot")).toBe(`behaviour "sacrifice-per-player" at site cannot set a trigger on a block slot`);
  expect(errors.get("absent with value inside an array")).toBe(`behaviour "listed" at site has no with value for "extra"`);
  // The library itself is decoded strictly, as Go's DisallowUnknownFields decoder does.
  expect(()=>parseBehaviours({behaviours:[{...SYNTHETIC.behaviours[0],bogus:true}]})).toThrow(`json: unknown field "bogus"`);
  expect(()=>parseBehaviours({behaviours:[SYNTHETIC.behaviours[0],SYNTHETIC.behaviours[0]]})).toThrow(`duplicate behaviour "nested"`);
  expect(()=>parseBehaviours({behaviours:[{summary:"no id"}]})).toThrow("behaviour 0 has no id");
});

test("behaviour expansion: loading without a library keeps the fixture loading",()=>{
  // Mirrors TestLoadWithoutBehaviourLibraryKeepsFixtureLoading.
  const fixture=join(repoRoot,"spec/fixtures/provisional-v1/spec/data");
  expect(existsSync(join(fixture,BEHAVIOURS_FILE))).toBe(false);
  expect(loadBehaviours(fixture).size).toBe(0);
  expect(loadRegression("speedrunners").blocks.length).toBeGreaterThan(0);
  expect(()=>expandBehaviourEntry({use:"sacrifice-per-player",with:{minimumControlledPawns:2}},loadBehaviours(fixture),"block",SITE)).toThrow(`unknown behaviour "sacrifice-per-player" at site`);
});

const tempRoots:string[]=[];
afterEach(()=>{while(tempRoots.length)rmSync(tempRoots.pop()!,{recursive:true,force:true});});

/** A temporary copy of the validated speedrunners bundle with one file rewritten and its manifest hash refreshed. */
function rewrittenBundle(path:string,edit:(value:Record<string,unknown>)=>void,rewrite:(raw:string)=>string=raw=>raw):string{
  const target=join(tmpdir(),`zaibatsu-ts-behaviours-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  tempRoots.push(target);
  // Entries are keyed by pack (v2, since T-DATA-036) or by expansion (v1); Go's rewrittenBundleRaw is key-agnostic.
  const manifest=JSON.parse(readFileSync(join(repoRoot,"spec/validation/manifest.json"),"utf8")) as {manifestVersion:number;entries:Array<{pack?:string;expansion?:string;files:Array<{path:string;sha256:string}>}>};
  const entry=manifest.entries.find(item=>(manifest.manifestVersion===2?item.pack:item.expansion)==="speedrunners")!;
  for(const file of entry.files){
    mkdirSync(dirname(join(target,file.path)),{recursive:true});
    cpSync(join(repoRoot,file.path),join(target,file.path));
  }
  const value=JSON.parse(readFileSync(join(target,path),"utf8")) as Record<string,unknown>;
  edit(value);
  const content=rewrite(`${JSON.stringify(value,null,2)}\n`);
  writeFileSync(join(target,path),content);
  entry.files.find(file=>file.path===path)!.sha256=createHash("sha256").update(content).digest("hex");
  mkdirSync(join(target,"spec/validation"),{recursive:true});
  writeFileSync(join(target,"spec/validation/manifest.json"),JSON.stringify(manifest));
  return join(target,"spec/data");
}

test("behaviour expansion: the loader expands references to the authored effects",()=>{
  // Mirrors TestLoadExpandsBehaviourReferences: Electromagnetic Pulse and Cleaner B written as references load
  // exactly as their authored descriptors, and an unknown reference fails the load with its site.
  type Blocks={blocks:Array<{id:string;effects?:Record<string,unknown>}>};
  const dir=rewrittenBundle("spec/data/speedrunners/blocks.json",value=>{
    for(const block of (value as Blocks).blocks){
      if(block.id==="electromagnetic-pulse")block.effects={inCybernet:{use:"sacrifice-per-player",with:{minimumControlledPawns:2}}};
      if(block.id==="cleaner-b")block.effects={underControl:{use:"controlled-pawn-arrives",with:{pawn:"cleaner-b"}}};
    }
  });
  expect(loadGameData(dir,"speedrunners").blocks).toEqual(loadDefault("speedrunners").blocks);
  const broken=rewrittenBundle("spec/data/speedrunners/blocks.json",value=>{(value as Blocks).blocks[0]!.effects={inCybernet:{use:"no-such-behaviour"}};});
  expect(()=>loadGameData(broken,"speedrunners")).toThrow(`unknown behaviour "no-such-behaviour" at blocks[0].effects.inCybernet`);
});

test("behaviour expansion: an escaped use key expands and trailing data is rejected",()=>{
  // Mirrors TestReadExpandedJSONEscapedKeyAndTrailingData: JSON.parse decodes a \u-escaped "use" key, so the
  // reference expands, and it rejects trailing data, as Go's loader does (it reads every file as a raw tree).
  type Blocks={blocks:Array<{id:string;effects:Record<string,unknown>}>};
  // The key is built from char codes so no tool can normalise the escape away: the text spells the key with a
  // backslash-u escape and holds no literal "use".
  const key=String.fromCharCode(92)+"u0075se";
  const text=`{"blocks":[{"id":"x","effects":{"underControl":{"${key}":"controlled-pawn-arrives","with":{"pawn":"cleaner-b"}}}}]}`;
  expect(text.includes(`"use"`)).toBe(false);
  expect(text.includes(String.fromCharCode(92)+"u")).toBe(true);
  const tree=JSON.parse(text) as Blocks;
  expect(expandBehaviourRefs(tree,canonicalLibrary()).blocks[0]!.effects.underControl).toEqual({kind:"place-controlled-pawn",target:"cleaner-b"});
  // Through the loader: an escaped reference in a bundle's blocks.json loads as the canonical Cleaner B block.
  const dir=rewrittenBundle("spec/data/speedrunners/blocks.json",value=>{
    for(const block of (value as Blocks).blocks)if(block.id==="cleaner-b")block.effects={underControl:{ESCAPED:"controlled-pawn-arrives",with:{pawn:"cleaner-b"}}};
  },raw=>raw.replace(`"ESCAPED"`,`"${key}"`));
  expect(loadGameData(dir,"speedrunners").blocks).toEqual(loadDefault("speedrunners").blocks);
  // Trailing data after the top-level value: the loader rejects it, as Go's raw decode (decodeRawTree) does.
  for(const trailing of [" []"," {}"]){
    const broken=rewrittenBundle("spec/data/speedrunners/blocks.json",()=>{},raw=>raw.trimEnd()+trailing);
    expect(()=>loadGameData(broken,"speedrunners")).toThrow("blocks.json");
  }
});
