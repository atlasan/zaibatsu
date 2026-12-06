// Op registry parity with spec/engine/ops.json (ADR-0027). Mirrors impl/go/internal/engine/ops_catalog_test.go.
// Imports ops-registry.ts first (before any engine module) to exercise the lazy, TDZ-safe registration.
import {DELEGATED_OP_KINDS,boundOp,indexOps,registeredOps} from "../src/engine/ops-registry.ts";
import {defineOp,type OpDef} from "../src/engine/ops-define.ts";
import {expect,test} from "bun:test";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {readOpCatalog,repoRoot} from "./ops-catalog-reader.ts";
import {opVectorProblems,runOpVectors} from "./ops-vectors.ts";
import {BLOCK_CONTENT_VALIDATORS} from "../src/engine/block-validation.ts";
import {loadDefault} from "../src/data/index.ts";

// The surfaces whose effects dispatch through the op registry. They must equal the catalog surfaces with dispatch
// "registry": a Phase-5 surface hook adds its surface here and flips its catalog dispatch together (surface-hook:<surface>).
const REGISTRY_SURFACES=new Set(["block","card"]);
const bindingString=(surface:string,kind:string,op:string,triggers:readonly string[])=>`${surface}/${kind}->${op}@${triggers.join(",")}`;

test("op registry matches spec/engine/ops.json in both directions",async()=>{
  const catalog=readOpCatalog(),problems:string[]=[],registered=new Map(registeredOps().map(op=>[op.id,op]));
  for(const c of catalog.ops){
    const op=registered.get(c.id);
    if(c.status==="planned"){if(op)problems.push(`op ${c.id} is planned in spec/engine/ops.json but registered in TS`);continue;}
    if(!op){problems.push(`catalog op ${c.id} has no TS registration (bun tools/scaffold.ts op ${c.id})`);continue;}
    registered.delete(c.id);
    if(op.status!==c.status || !!op.eligible!==(c.eligibility.search!==null) || !!op.demand!==c.demand)problems.push(`op ${c.id}: TS status/eligible/demand diverge from spec/engine/ops.json`);
    const file=`impl/ts/src/engine/op-${c.id}.ts`;
    if(c.handlers?.ts!==file || ((await import(join(repoRoot,file))) as {op?:OpDef}).op!==op)problems.push(`op ${c.id} must be exported as \`op\` from ${file}`);
    for(const ev of c.tests.ts)if(!readFileSync(join(repoRoot,ev.path),"utf8").includes(ev.contains))problems.push(`op ${c.id}: test evidence ${ev.path} does not contain "${ev.contains}"`);
  }
  for(const id of registered.keys())problems.push(`TS registers op ${id} that spec/engine/ops.json does not list`);
  const files=readdirSync(join(repoRoot,"impl/ts/src/engine")).filter(name=>/^op-[a-z0-9-]+\.ts$/.test(name)).sort();
  const expected=registeredOps().map(op=>`op-${op.id}.ts`).sort();
  if(files.join()!==expected.join())problems.push(`op files ${files.join(",")} != registered ops ${expected.join(",")}`);
  const want=catalog.bindings.filter(b=>REGISTRY_SURFACES.has(b.surface) && b.disposition==="op").map(b=>bindingString(b.surface,b.kind,b.op!,b.triggers)).sort();
  const got=registeredOps().flatMap(op=>op.bindings.map(b=>bindingString(b.surface,b.kind,op.id,b.triggers))).sort();
  const wantDelegated=catalog.bindings.filter(b=>REGISTRY_SURFACES.has(b.surface) && b.disposition==="delegated").map(b=>`${b.surface}/${b.kind}`).sort();
  for(const key of DELEGATED_OP_KINDS.keys()){
    const [surface,kind]=key.split("/") as ["block"|"card",string];
    if(boundOp(surface,kind))problems.push(`delegated kind ${key} is also bound to an op`);
  }
  expect(problems).toEqual([]);
  expect(got).toEqual(want);
  expect([...DELEGATED_OP_KINDS.keys()].sort()).toEqual(wantDelegated);
});

test("op index rejects incomplete, duplicate and rebinding ops",()=>{
  const a=defineOp({id:"a",status:"implemented",bindings:[{surface:"block",kind:"k",triggers:[]}],resolve:()=>undefined});
  expect(()=>indexOps([a,a])).toThrow(/duplicate op/);
  expect(()=>indexOps([a,{...a,id:"b"}])).toThrow(/rebinds block\/k/);
  expect(()=>indexOps([{...a,bindings:[]}])).toThrow(/needs an id/);
  expect(()=>indexOps([{...a,status:"planned" as "implemented"}])).toThrow(/unsupported status/);
  expect(indexOps([a]).ops.get("a")).toBe(a);
});

test("op definitions are frozen",()=>{
  for(const op of registeredOps()){
    expect(Object.isFrozen(op)).toBe(true);
    for(const binding of op.bindings)expect(Object.isFrozen(binding) && Object.isFrozen(binding.triggers)).toBe(true);
  }
});

test("op catalog vectors hold in TS",()=>{
  // Mirrors TestOpCatalogVectors: every catalog op's vectors through opVectorProblems against the canonical data.
  const catalog=readOpCatalog(),gd=loadDefault("speedrunners"),problems:string[]=[];let ran=0;
  for(const c of catalog.ops){const result=opVectorProblems(catalog,c,gd);problems.push(...result.problems);ran+=result.ran;}
  expect(problems).toEqual([]);
  expect(ran).toBeGreaterThan(0);
});

test("runOpVectors runs one op's vectors",()=>{
  // Mirrors TestRunOpVectorsRunsOneOp; scaffolded op tests call runOpVectors.
  const catalog=readOpCatalog(),c=catalog.ops.find(op=>op.id==="gain-bonus-all-players")!;
  const declared=c.vectors.flatMap(v=>[v.expect.search,v.expect.demand,v.expect.validate,v.expect.validateStrict]).filter(value=>value!==undefined).length;
  expect(declared).toBeGreaterThan(0);
  expect(opVectorProblems(catalog,c,loadDefault("speedrunners")).ran).toBe(declared);
  expect(runOpVectors("gain-bonus-all-players")).toEqual([]);
  expect(runOpVectors("no-such-op")).toEqual(["spec/engine/ops.json has no op no-such-op"]);
});

test("registry surfaces match the catalog dispatch",()=>{
  // Mirrors TestOpRegistrySurfacesMatchCatalogDispatch: the other catalog surfaces are legacy, still on their old dispatchers.
  const want=readOpCatalog().surfaces.filter(s=>s.dispatch==="registry").map(s=>s.id).sort();
  expect(want.length).toBeGreaterThan(0);
  expect([...REGISTRY_SURFACES].sort()).toEqual(want);
});

test("block content validators cover the catalog",()=>{
  // Mirrors TestBlockContentValidatorsCoverCatalog: every op with a validator is owned by exactly one list entry with
  // that TS name, and every op a list entry owns is catalogued with that validator.
  const catalog=readOpCatalog(),problems:string[]=[],owners=new Map<string,string[]>(),names=new Set<string>();
  const catalogValidator=new Map(catalog.ops.filter(c=>c.validator!==null).map(c=>[c.id,c.validator!.ts]));
  for(const v of BLOCK_CONTENT_VALIDATORS){
    if(names.has(v.name))problems.push(`block content validator ${v.name} is listed twice`);
    names.add(v.name);
    for(const id of v.ops){
      owners.set(id,[...(owners.get(id)??[]),v.name]);
      if(catalogValidator.get(id)!==v.name)problems.push(`block content validator ${v.name} owns op ${id}, but spec/engine/ops.json gives it validator ${JSON.stringify(catalogValidator.get(id)??"")}`);
    }
  }
  for(const [id,want] of catalogValidator){
    const got=owners.get(id)??[];
    if(got.length!==1 || got[0]!==want)problems.push(`catalog op ${id} names validator ${want}, but BLOCK_CONTENT_VALIDATORS owners are [${got.join(" ")}]`);
  }
  expect(problems).toEqual([]);
  expect(catalogValidator.size).toBeGreaterThan(0);
});

test("block content validators follow the catalog order",()=>{
  // Mirrors TestBlockContentValidatorsFollowCatalogOrder: the list runs in spec/engine/ops.json blockValidatorOrder, so
  // content that breaks several validators reports the same first error in both mirrors (T-DATA-008).
  const want=readOpCatalog().blockValidatorOrder.map(entry=>entry.ts);
  expect(want.length).toBeGreaterThan(0);
  expect(BLOCK_CONTENT_VALIDATORS.map(v=>v.name)).toEqual(want);
});
