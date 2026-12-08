// Shared behaviours library (spec/data/shared/behaviours.json, ADR-0027, T-DATA-012). Content may write a block
// slot or a card effect as a {use, with} reference to a named behaviour; loadGameData expands every reference on
// the raw JSON tree before it is used as typed data, so the engine never sees one and GameData keeps no library.
// Mirrors impl/go/internal/data/behaviours.go, with the same error messages.
import {existsSync,readFileSync} from "node:fs";
import {join} from "node:path";

/** The library's path relative to a spec/data directory. A frozen corpus without it has an empty library. */
export const BEHAVIOURS_FILE="shared/behaviours.json";

/** The effect sites a behaviour may be referenced from. */
export type BehaviourSurface="block"|"card";

export interface BehaviourExample{with:Record<string,unknown>;expands:Record<string,unknown>}

/** One named reusable effect. `with` is a schema-lib schema; the loaders read only its required keys and property names. */
export interface Behaviour{
  id:string;
  summary:string;
  surfaces:BehaviourSurface[];
  with:Record<string,unknown>;
  effect:Record<string,unknown>;
  examples:BehaviourExample[];
  rules?:string[];
  provisional?:boolean;
}

/** Behaviours by id. */
export type BehaviourLibrary=ReadonlyMap<string,Behaviour>;

type Json=Record<string,unknown>;
const isRecord=(value:unknown):value is Json=>typeof value==="object" && value!==null && !Array.isArray(value);

/** The keys a {use} reference may carry. */
const REFERENCE_KEYS=new Set(["text","trigger","use","with"]);
const FILE_FIELDS:Readonly<Record<string,"string"|"array">>={$comment:"string",behaviours:"array"};
const BEHAVIOUR_FIELDS:Readonly<Record<string,"string"|"array"|"object"|"boolean">>={id:"string",summary:"string",surfaces:"array",with:"object",effect:"object",examples:"array",rules:"array",provisional:"boolean"};
const EXAMPLE_FIELDS:Readonly<Record<string,"object">>={with:"object",expands:"object"};

/** Orders strings by Unicode code point, which is Go's sort.Strings (UTF-8 byte) order; Array#sort's default
 *  compares UTF-16 units, which differs for characters outside the BMP. Messages interpolate keys and ids
 *  verbatim, as Go quotes them with "%s". */
function byCodePoint(a:string,b:string):number{
  for(let index=0;index<a.length && index<b.length;){
    const x=a.codePointAt(index)!,y=b.codePointAt(index)!;
    if(x!==y)return x-y;
    index+=x>0xffff?2:1;
  }
  return a.length-b.length;
}

/** Rejects the keys and JSON types Go's strict decoder (DisallowUnknownFields into typed fields) would reject. */
function strictFields(value:unknown,fields:Readonly<Record<string,string>>,what:string):Json{
  if(!isRecord(value))throw new Error(`json: ${what} must be an object`);
  for(const key of Object.keys(value)){
    const want=fields[key];
    if(!Object.hasOwn(fields,key) || want===undefined)throw new Error(`json: unknown field "${key}"`);
    const item=value[key];
    const type=Array.isArray(item)?"array":item===null?"null":typeof item==="object"?"object":typeof item;
    // Go decodes null into any typed field as its zero value.
    if(type!=="null" && type!==want)throw new Error(`json: field "${key}" of ${what} has the wrong type`);
  }
  return value;
}

/** Parses a behaviours library file's JSON value. Duplicate or missing ids are rejected. */
export function parseBehaviours(raw:unknown):Map<string,Behaviour>{
  const file=strictFields(raw,FILE_FIELDS,"behaviours file");
  // Shape first for the whole file, as Go decodes it in one pass before checking ids.
  const entries=(Array.isArray(file.behaviours)?file.behaviours:[]).map(entry=>{
    const behaviour=strictFields(entry,BEHAVIOUR_FIELDS,"behaviour");
    for(const example of Array.isArray(behaviour.examples)?behaviour.examples:[])strictFields(example,EXAMPLE_FIELDS,"behaviour example");
    for(const name of ["surfaces","rules"])if(Array.isArray(behaviour[name]) && (behaviour[name] as unknown[]).some(item=>typeof item!=="string" && item!==null))throw new Error(`json: field "${name}" of behaviour has the wrong type`);
    return behaviour;
  });
  const library=new Map<string,Behaviour>();
  entries.forEach((behaviour,index)=>{
    const id=typeof behaviour.id==="string"?behaviour.id:"";
    if(!id)throw new Error(`behaviour ${index} has no id`);
    if(library.has(id))throw new Error(`duplicate behaviour "${id}"`);
    library.set(id,{...behaviour,surfaces:Array.isArray(behaviour.surfaces)?behaviour.surfaces:[]} as unknown as Behaviour);
  });
  return library;
}

/** Reads <specDataDir>/shared/behaviours.json; a missing file is an empty library (the provisional-v1 fixture). */
export function loadBehaviours(specDataDir:string):Map<string,Behaviour>{
  const path=join(specDataDir,BEHAVIOURS_FILE);
  if(!existsSync(path))return new Map();
  let raw:unknown;
  let text:string;
  try{text=readFileSync(path,"utf8");}catch(error){throw new Error(`read ${path}: ${(error as Error).message}`);}
  try{raw=JSON.parse(text);}catch(error){throw new Error(`parse ${path}: ${(error as Error).message}`);}
  try{return parseBehaviours(raw);}catch(error){throw new Error(`parse ${path}: ${(error as Error).message}`);}
}

/** The required with keys and declared with property names of a behaviour's with schema. */
function withShape(behaviour:Behaviour):{required:string[];properties:Set<string>}{
  const schema=isRecord(behaviour.with)?behaviour.with:{};
  const required=Array.isArray(schema.required)?schema.required.filter((key):key is string=>typeof key==="string"):[];
  const properties=new Set(isRecord(schema.properties)?Object.keys(schema.properties):[]);
  return {required,properties};
}

/** Marks a property whose optional with value is absent, so its containing object drops it. */
const ABSENT=Symbol("absent");

/** A deep copy of `template` with every {"$with": name} object replaced by that with value (deep-copied); an
 *  absent optional value drops its property and is an error inside an array. */
function substitute(template:unknown,values:Json,id:string,path:string):unknown{
  if(Array.isArray(template))return template.map(item=>{
    const value=substitute(item,values,id,path);
    if(value===ABSENT)throw new Error(`behaviour "${id}" at ${path} has no with value for "${String((item as Json).$with)}"`);
    return value;
  });
  if(!isRecord(template))return template;
  if("$with" in template){
    const name=template.$with;
    if(Object.keys(template).length!==1 || typeof name!=="string")throw new Error(`behaviour "${id}" at ${path} has a malformed $with substitution`);
    return Object.hasOwn(values,name)?structuredClone(values[name]):ABSENT;
  }
  const out:Json={};
  // Keys in sorted order, as in the Go mirror, so both report the same first error.
  for(const key of Object.keys(template).sort(byCodePoint)){
    const value=substitute(template[key],values,id,path);
    if(value!==ABSENT)out[key]=value;
  }
  return out;
}

/** Whether any object under value holds a "use" key. */
function holdsReference(value:unknown):boolean{
  if(Array.isArray(value))return value.some(holdsReference);
  if(!isRecord(value))return false;
  return "use" in value || Object.values(value).some(holdsReference);
}

/**
 * Expands one effect site: a {use, with, trigger?, text?} reference becomes a copy of the behaviour's effect with
 * its {"$with"} values substituted, `trigger` (card sites only) and `text` overriding the effect's own. Any other
 * value is returned unchanged. Checks run in a fixed order so both mirrors report the same first error.
 */
export function expandBehaviourEntry(entry:unknown,library:BehaviourLibrary,surface:BehaviourSurface,path:string):unknown{
  if(!isRecord(entry) || !("use" in entry))return entry;
  for(const key of Object.keys(entry).sort(byCodePoint))if(!REFERENCE_KEYS.has(key))throw new Error(`behaviour reference at ${path} has unknown key "${key}"`);
  const id=entry.use;
  if(typeof id!=="string" || id==="")throw new Error(`behaviour reference at ${path} must name a behaviour id`);
  const behaviour=library.get(id);
  if(!behaviour)throw new Error(`unknown behaviour "${id}" at ${path}`);
  if(!behaviour.surfaces.includes(surface))throw new Error(`behaviour "${id}" at ${path} does not apply to ${surface} effects`);
  if(entry.with!==undefined && !isRecord(entry.with))throw new Error(`behaviour "${id}" at ${path} has a with that is not an object`);
  const values=isRecord(entry.with)?entry.with:{};
  const shape=withShape(behaviour);
  for(const key of shape.required)if(!Object.hasOwn(values,key))throw new Error(`behaviour "${id}" at ${path} is missing with key "${key}"`);
  for(const key of Object.keys(values).sort(byCodePoint))if(!shape.properties.has(key))throw new Error(`behaviour "${id}" at ${path} has unknown with key "${key}"`);
  if(entry.trigger!==undefined){
    if(surface==="block")throw new Error(`behaviour "${id}" at ${path} cannot set a trigger on a block slot`);
    if(typeof entry.trigger!=="string" || entry.trigger==="")throw new Error(`behaviour "${id}" at ${path} has an invalid trigger`);
  }
  if(entry.text!==undefined && typeof entry.text!=="string")throw new Error(`behaviour "${id}" at ${path} has an invalid text`);
  const body=substitute(behaviour.effect,values,id,path);
  if(!isRecord(body))throw new Error(`behaviour "${id}" at ${path} does not expand to an effect object`);
  if(holdsReference(body))throw new Error(`nested behaviour reference in behaviour "${id}" at ${path}`);
  if(entry.trigger!==undefined)body.trigger=entry.trigger;
  if(entry.text!==undefined)body.text=entry.text;
  return body;
}

/** Merges the parsed behaviours of each pack of a load order, in load order, into the library references expand
 *  against. composePacks has already rejected an id declared by two packs. Mirrors Go behaviourLibrary. */
export function behaviourLibrary(perPack:readonly BehaviourLibrary[]):Map<string,Behaviour>{
  const library=new Map<string,Behaviour>();
  for(const own of perPack)for(const [id,behaviour] of own)if(!library.has(id))library.set(id,behaviour);
  return library;
}

/**
 * Expands the {use} references of one raw record, in place, and returns it. `site` is the record's path in its file
 * (blocks[3], or patches[0].set for an extend result); walked sites, in order: a block's effects.inCybernet and
 * effects.underControl, and a card's effects[j]. Other collections are returned unchanged. Mirrors Go expandRecordRefs.
 */
export function expandRecordRefs<T>(collection:string,record:T,library:BehaviourLibrary,site:string):T{
  if(!isRecord(record))return record;
  if(collection==="blocks" && isRecord(record.effects)){
    const effects=record.effects;
    for(const slot of ["inCybernet","underControl"]){
      if(slot in effects)effects[slot]=expandBehaviourEntry(effects[slot],library,"block",`${site}.effects.${slot}`);
    }
  }
  if(collection==="cards" && Array.isArray(record.effects)){
    const effects=record.effects as unknown[];
    effects.forEach((effect,position)=>{effects[position]=expandBehaviourEntry(effect,library,"card",`${site}.effects[${position}]`);});
  }
  return record;
}

/**
 * Expands every {use} reference in a raw blocks.json or action-cards.json tree, in place, and returns the tree: each
 * record of blocks[i] and cards[i] through expandRecordRefs. Exported for the block-editor sandbox.
 */
export function expandBehaviourRefs<T>(tree:T,library:BehaviourLibrary):T{
  if(!isRecord(tree))return tree;
  for(const collection of ["blocks","cards"]){
    const records=tree[collection];
    if(Array.isArray(records))records.forEach((record,index)=>expandRecordRefs(collection,record,library,`${collection}[${index}]`));
  }
  return tree;
}
