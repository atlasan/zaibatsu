// Op registry parity with spec/engine/ops.json (ADR-0027). Mirrors impl/go/internal/engine/ops_catalog_test.go.
// Imports ops-registry.ts first (before any engine module) to exercise the lazy, TDZ-safe registration.
import {DELEGATED_OP_KINDS,boundOp,choiceOp,indexOps,indexPredicates,querySpaceModifier,registeredOps,registeredPredicates} from "../src/engine/ops-registry.ts";
import {UNANSWERED,defineOp,definePredicate,resolveQueryOp,type OpContext,type OpDef,type OpQueryName,type PredicateDef} from "../src/engine/ops-define.ts";
import type {SpaceModifier} from "../src/domain/types.ts";
import {NODE_PARAM_FIELDS} from "../src/engine/effects.ts";
import {expect,test} from "bun:test";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {readOpCatalog,repoRoot,type CatalogOp} from "./ops-catalog-reader.ts";
import {opVectorProblems,runOpVectors} from "./ops-vectors.ts";
import {BLOCK_CONTENT_VALIDATORS} from "../src/engine/block-validation.ts";
import {loadDefault} from "../src/data/index.ts";

// The surfaces whose effects dispatch through the op registry. They must equal the catalog surfaces with dispatch
// "registry": a Phase-5 surface hook adds its surface here and flips its catalog dispatch together (surface-hook:<surface>).
const REGISTRY_SURFACES=new Set(["block","card","attach-phase","pawn-phase","space-effect","space-modifier","elimination-prevention","control-marker","card-attach","control-card-phase"]);
const bindingString=(surface:string,kind:string,op:string,triggers:readonly string[])=>`${surface}/${kind}->${op}@${triggers.join(",")}`;

/** An op's catalog params property names other than trigger, sorted (OpDef.params). */
const catalogNodeParams=(c:CatalogOp):string[]=>Object.keys(c.params.properties??{}).filter(name=>name!=="trigger").sort();

/** The JSON type a schema property admits: its "type", or the type of its const or first enum value. */
function schemaPropertyType(prop:Record<string,unknown>|undefined):string{
  if(!prop)return "";
  if(typeof prop.type==="string")return prop.type;
  const value="const" in prop?prop.const:Array.isArray(prop.enum)?prop.enum[0]:undefined;
  if(typeof value==="number")return Number.isInteger(value)?"integer":"number";
  return typeof value==="string" || typeof value==="boolean"?typeof value:"";
}

test("node param fields match the catalog and the descriptor schemas",()=>{
  // Mirrors TestNodeParamFieldsMatchCatalogAndDescriptors: ties NODE_PARAM_FIELDS to the legacy descriptor schemas
  // and to every registered primitive's catalog params on each vocabulary-node surface (block, card) it is bound on,
  // names and JSON types.
  const schema=(file:string)=>JSON.parse(readFileSync(join(repoRoot,"spec/schema",file),"utf8"));
  const descriptors:Record<"block"|"card",Record<string,Record<string,unknown>>>={
    block:schema("block.schema.json").$defs.effect.oneOf[1].properties,
    card:schema("action-card.schema.json").$defs.genericCardEffect.properties,
  };
  for(const surface of ["block","card"] as const){
    const want=Object.fromEntries(Object.entries(descriptors[surface]).filter(([name])=>name!=="kind" && name!=="trigger").map(([name,prop])=>[name,schemaPropertyType(prop)]).sort());
    const got=Object.fromEntries(Object.entries(NODE_PARAM_FIELDS[surface]??{}).sort());
    expect([surface,got]).toEqual([surface,want]);
  }
  const byId=new Map(readOpCatalog().ops.map(c=>[c.id,c]));
  const problems:string[]=[];
  for(const op of registeredOps()){
    if(op.class!=="primitive")continue;
    for(const binding of op.bindings)for(const name of op.params){
      const fields=NODE_PARAM_FIELDS[binding.surface];
      if(!fields)continue; // not a vocabulary-node surface (attach-phase, T-DATA-017): nodeEffect rejects the op there
      const want=schemaPropertyType(byId.get(op.id)?.params.properties?.[name]),got=fields[name];
      if(got!==want)problems.push(`op ${op.id} param ${name} on ${binding.surface}: node param type "${got??""}", want the catalog type "${want}"`);
    }
  }
  expect(problems).toEqual([]);
});

test("op registry matches spec/engine/ops.json in both directions",async()=>{
  const catalog=readOpCatalog(),problems:string[]=[],registered=new Map(registeredOps().map(op=>[op.id,op]));
  for(const c of catalog.ops){
    const op=registered.get(c.id);
    if(c.status==="planned"){if(op)problems.push(`op ${c.id} is planned in spec/engine/ops.json but registered in TS`);continue;}
    if(!op){problems.push(`catalog op ${c.id} has no TS registration (bun tools/scaffold.ts op ${c.id})`);continue;}
    registered.delete(c.id);
    if(op.status!==c.status || !!op.eligible!==(c.eligibility.search!==null) || !!op.demand!==c.demand)problems.push(`op ${c.id}: TS status/eligible/demand diverge from spec/engine/ops.json`);
    if(op.params.join()!==catalogNodeParams(c).join())problems.push(`op ${c.id}: TS params ${op.params.join()} diverge from the spec/engine/ops.json params properties ${catalogNodeParams(c).join()} (minus trigger, sorted)`);
    if(op.class!==c.class || op.suspends!==c.suspends || (op.nodeParams??[]).join()!==(c.nodeParams??[]).join())problems.push(`op ${c.id}: TS class/suspends/nodeParams ${op.class}/${op.suspends}/${(op.nodeParams??[]).join()} diverge from spec/engine/ops.json ${c.class}/${c.suspends}/${(c.nodeParams??[]).join()}`);
    if(!!op.validatesNodes!==!!c.validatesNodes)problems.push(`op ${c.id}: TS validatesNodes diverges from spec/engine/ops.json`);
    if(!!op.actorScoped!==c.actorScoped || (op.selectors??[]).join()!==(c.selectors??[]).join())problems.push(`op ${c.id}: TS actorScoped/selectors ${!!op.actorScoped}/${(op.selectors??[]).join()} diverge from spec/engine/ops.json ${c.actorScoped}/${(c.selectors??[]).join()}`);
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
  const a=defineOp({id:"a",status:"implemented",class:"primitive",suspends:"never",params:[],bindings:[{surface:"block",kind:"k",triggers:[]}],resolve:()=>undefined});
  expect(()=>indexOps([a,a])).toThrow(/duplicate op/);
  expect(()=>indexOps([a,{...a,id:"b"}])).toThrow(/rebinds block\/k/);
  expect(()=>indexOps([{...a,bindings:[]}])).toThrow(/needs an id/);
  expect(()=>indexOps([{...a,status:"planned" as "implemented"}])).toThrow(/unsupported status/);
  expect(()=>indexOps([{...a,class:"" as "primitive"}])).toThrow(/unsupported class/);
  expect(()=>indexOps([{...a,suspends:"later" as "never"}])).toThrow(/unsupported suspension/);
  expect(()=>indexOps([{...a,class:"composer",nodeParams:["steps"]}])).toThrow(/is a composer/);
  expect(()=>indexOps([{...a,nodeParams:["steps"]}])).toThrow(/is a primitive/);
  expect(()=>indexOps([{...a,selectors:["each-player"]}])).toThrow(/is a primitive and cannot take target selectors/);
  expect(indexOps([a]).ops.get("a")).toBe(a);
  // Mirrors the composer case of TestOpIndexRejectsIncompleteDuplicateAndRebinding: no binding is indexed.
  const composer=indexOps([a,{...a,id:"seq",class:"composer",nodeParams:["steps"],bindings:[]}]);
  expect(composer.ops.has("seq")).toBe(true);
  expect(composer.bindings.size).toBe(1);
  // T-DATA-017: a choice kind is answered by one op, and an op's choice needs a resolver.
  const answer={resolve:()=>({})};
  const chooser=defineOp({...a,id:"j",bindings:[{surface:"attach-phase",kind:"j",triggers:[]}],choices:{pick:answer}});
  expect(indexOps([a,chooser]).choices.get("pick")).toBe(chooser);
  expect(()=>indexOps([chooser,{...chooser,id:"k",bindings:[{surface:"attach-phase",kind:"k",triggers:[]}]}])).toThrow(`op "k" reopens choice "pick"`);
  expect(()=>indexOps([{...chooser,choices:{other:{} as typeof answer}}])).toThrow(`op "j" choice "other" needs a kind and a resolver`);
  // T-DATA-020: exactly the ops bound on space-modifier answer queries, as primitives that never suspend or choose.
  const query=()=>UNANSWERED,asker=defineOp({...a,id:"m",bindings:[{surface:"space-modifier",kind:"m",triggers:[]}],resolve:resolveQueryOp,query});
  expect(indexOps([a,asker]).bindings.get("space-modifier/m")).toBe(asker);
  expect(()=>indexOps([{...a,id:"n",bindings:[{surface:"block",kind:"n",triggers:[]}],query}])).toThrow(`op "n" binds block/n: space-modifier kinds bind only query ops, and query ops bind only space-modifier kinds`);
  expect(()=>indexOps([{...a,id:"o",bindings:[{surface:"space-modifier",kind:"o",triggers:[]}]}])).toThrow(`op "o" binds space-modifier/o: space-modifier kinds bind only query ops, and query ops bind only space-modifier kinds`);
  expect(()=>indexOps([{...asker,id:"p",suspends:"pending-choice"}])).toThrow(`op "p" answers queries: it must be a primitive that never suspends and opens no choice`);
  expect(()=>indexOps([{...asker,id:"q",choices:{ask:answer}}])).toThrow(`op "q" answers queries: it must be a primitive that never suspends and opens no choice`);
});

// The one query each space-modifier kind's op answers (T-DATA-020). Mirrors spaceModifierQueries in ops_catalog_test.go.
const SPACE_MODIFIER_QUERIES:Readonly<Record<string,OpQueryName>>={attack:"attack-skulls",defense:"defense-profile","hand-size":"hand-size",ice:"ice-dice"};

test("space-modifier query ops answer one query each",()=>{
  // Mirrors TestSpaceModifierQueryOpsAnswerOneQuery: exactly the ops bound on space-modifier declare query; each catalog
  // space-modifier kind's op resolves no effect and, asked through querySpaceModifier, answers its kind's one query and
  // leaves the other three unanswered; a missing modifier or an unbound kind is never answered.
  const problems:string[]=[];
  for(const op of registeredOps()){
    const bound=op.bindings.some(b=>b.surface==="space-modifier");
    if(!!op.query!==bound)problems.push(`op ${op.id}: query declared ${!!op.query}, bound on space-modifier ${bound}`);
  }
  const kinds=readOpCatalog().bindings.filter(b=>b.surface==="space-modifier").map(b=>b.kind);
  expect(kinds).toEqual(Object.keys(SPACE_MODIFIER_QUERIES).sort());
  const names:OpQueryName[]=["defense-profile","hand-size","attack-skulls","ice-dice"];
  for(const kind of kinds){
    const op=boundOp("space-modifier",kind);
    if(!op?.query){problems.push(`space-modifier kind ${kind} has no bound query op`);continue;}
    expect(()=>op.resolve({} as OpContext,{node:{op:op.id}})).toThrow("a query op resolves no effect");
    const modifier:SpaceModifier=kind==="defense"?{kind,dice:[{value:4,shielded:true},{value:1,shielded:false}]}:{kind:kind as SpaceModifier["kind"],amount:-2};
    for(const name of names){
      const got=querySpaceModifier(name,modifier,[{value:2,shielded:false},{value:1,shielded:true}]);
      const want=name!==SPACE_MODIFIER_QUERIES[kind]?UNANSWERED:kind==="defense"?{answered:true,amount:0,dice:[{value:1,shielded:false},{value:2,shielded:false},{value:4,shielded:true}]}:{answered:true,amount:-2};
      if(JSON.stringify(got)!==JSON.stringify(want))problems.push(`op ${op.id} asked ${name}: ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    }
  }
  for(const modifier of [undefined,{kind:"unbound",amount:2} as unknown as SpaceModifier])for(const name of names){
    const got=querySpaceModifier(name,modifier);
    if(JSON.stringify(got)!==JSON.stringify(UNANSWERED))problems.push(`modifier ${JSON.stringify(modifier)} asked ${name}: ${JSON.stringify(got)}, want unanswered`);
  }
  expect(problems).toEqual([]);
});

test("op choices match the catalog choice",()=>{
  // Mirrors TestOpChoicesMatchCatalog: an attach-phase (T-DATA-017), pawn-phase (T-DATA-018), space-effect (T-DATA-019)
  // or elimination-prevention (T-DATA-021) op answers exactly the catalog `choice` it opens through OpDef.choices; no
  // other op declares choices.
  const byId=new Map(readOpCatalog().ops.map(c=>[c.id,c])),problems:string[]=[];
  for(const op of registeredOps()){
    const got=Object.keys(op.choices??{}).sort();
    for(const kind of got)if(choiceOp(kind)?.op!==op)problems.push(`op ${op.id} choice ${kind} is not indexed to the op`);
    const choice=byId.get(op.id)?.choice;
    const want=choice && op.bindings.some(b=>b.surface==="attach-phase" || b.surface==="pawn-phase" || b.surface==="control-card-phase" || b.surface==="space-effect" || b.surface==="elimination-prevention")?[choice]:[];
    if(got.join()!==want.join())problems.push(`op ${op.id} choices ${got.join()}, want ${want.join()} (the catalog choice of an attach-phase, pawn-phase, control-card-phase, space-effect or elimination-prevention op)`);
  }
  expect(problems).toEqual([]);
});

test("predicate registry matches spec/engine/ops.json in both directions",async()=>{
  // Mirrors TestPredicateRegistryMatchesCatalog: ids, params property names, exporting file (predicate-<id>.ts),
  // stray predicate-*.ts files and test evidence (T-DATA-013).
  const catalog=readOpCatalog(),problems:string[]=[],registered=new Map(registeredPredicates().map(p=>[p.id,p]));
  for(const c of catalog.predicates){
    const p=registered.get(c.id);
    if(!p){problems.push(`catalog predicate ${c.id} has no TS registration`);continue;}
    registered.delete(c.id);
    const want=Object.keys(c.params.properties??{}).sort();
    if(p.params.join()!==want.join())problems.push(`predicate ${c.id}: TS params ${p.params.join()} diverge from the spec/engine/ops.json params properties ${want.join()}`);
    const file=`impl/ts/src/engine/predicate-${c.id}.ts`;
    if(((await import(join(repoRoot,file))) as {predicate?:PredicateDef}).predicate!==p)problems.push(`predicate ${c.id} must be exported as \`predicate\` from ${file}`);
    if(!c.tests.ts.length)problems.push(`predicate ${c.id} has no TS test evidence`);
    for(const ev of c.tests.ts)if(!readFileSync(join(repoRoot,ev.path),"utf8").includes(ev.contains))problems.push(`predicate ${c.id}: test evidence ${ev.path} does not contain "${ev.contains}"`);
  }
  for(const id of registered.keys())problems.push(`TS registers predicate ${id} that spec/engine/ops.json does not list`);
  const files=readdirSync(join(repoRoot,"impl/ts/src/engine")).filter(name=>/^predicate-[a-z0-9-]+\.ts$/.test(name)).sort();
  const expected=registeredPredicates().map(p=>`predicate-${p.id}.ts`).sort();
  if(!expected.length || files.join()!==expected.join())problems.push(`predicate files ${files.join(",")} != registered predicates ${expected.join(",")}`);
  expect(problems).toEqual([]);
});

test("predicate index rejects incomplete and duplicate predicates",()=>{
  // Mirrors TestPredicateIndexRejectsIncompleteAndDuplicate.
  const ok=definePredicate({id:"p",params:[],check:()=>{},test:()=>true});
  expect(indexPredicates([ok]).get("p")).toBe(ok);
  expect(()=>indexPredicates([ok,ok])).toThrow(`duplicate predicate "p"`);
  expect(()=>indexPredicates([{...ok,id:"q",test:undefined as unknown as PredicateDef["test"]}])).toThrow(`predicate "q" needs an id, a check and a test`);
  expect(()=>indexPredicates([{...ok,id:""}])).toThrow(`predicate "" needs an id, a check and a test`);
});

test("op definitions are frozen",()=>{
  for(const op of registeredOps()){
    expect(Object.isFrozen(op)).toBe(true);
    for(const binding of op.bindings)expect(Object.isFrozen(binding) && Object.isFrozen(binding.triggers)).toBe(true);
    if(op.selectors)expect(Object.isFrozen(op.selectors)).toBe(true);
  }
  for(const p of registeredPredicates())expect(Object.isFrozen(p) && Object.isFrozen(p.params)).toBe(true);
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
