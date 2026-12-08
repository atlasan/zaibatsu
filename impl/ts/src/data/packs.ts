// Content packs (ADR-0028, T-DATA-031). A pack is a directory spec/data/<id>/ with a pack.json descriptor: identity,
// kind, dependencies, data files by collection, extend patches and rule docs. This module is the pure core: strict
// descriptor decode, the dependency load order and the composition of a closure's raw records into one play set
// (T-DATA-033). It reads no files: the loaders (index.ts) read the declared files through the validation manifest and
// compose them here (T-DATA-035), and tools/pack-lib.ts imports it so the tools decode packs exactly as the loaders do.
// Mirrors impl/go/internal/data/packs.go, with the same error messages.

/** A pack id: the directory name under spec/data/. Owned by the domain (`Expansion = PackId`, T-DATA-032) so the
 *  domain layer never imports the data layer. */
import type {PackId} from "../domain/types.ts";
export type {PackId};

/** A pack's role. Kinds affect validation only; the loader treats every kind alike, except that a library cannot be a load root. */
export type PackKind="base"|"expansion"|"promo"|"homebrew"|"library";
const PACK_KINDS:readonly string[]=["base","expansion","promo","homebrew","library"];

/** The canonical collection order: the legacy loader read order with behaviours first. It equals the property
 *  order of pack.schema.json "files" ("pack collections match the pack schema"). */
export const PACK_COLLECTIONS=["behaviours","blocks","pawns","cards","mode","controlCards","threats","missions","modes"] as const;
export type PackCollection=typeof PACK_COLLECTIONS[number];

/** One declared data file: a file name inside the pack directory and the schema it validates against. */
export interface PackFile{path:string;schema:string}

/** One extend patch: a new record built from a target record by an RFC 7396 merge (T-DATA-033). */
export interface PackPatch{op:"extend";collection:Exclude<PackCollection,"behaviours"|"mode"|"modes">;target:string;id:string;set:Record<string,unknown>;note?:string}

/** A decoded spec/data/<id>/pack.json. */
export interface Pack{
  $schema?:string;
  $comment?:string;
  packVersion:1;
  id:PackId;
  name:string;
  description?:string;
  kind:PackKind;
  dependsOn:PackId[];
  products?:string[];
  defaultMode?:string;
  files:Partial<Record<PackCollection,PackFile>>;
  patches?:PackPatch[];
  rules?:{prefix:string;transcripts:string[]};
  /** Marks the descriptor synthesized for a v1 manifest (T-DATA-035). */
  legacy?:boolean;
}

type Json=Record<string,unknown>;
const isRecord=(value:unknown):value is Json=>typeof value==="object" && value!==null && !Array.isArray(value);

/** pack.schema.json $defs.fileName: a file directly in the pack directory. */
const FILE_NAME=/^[a-z0-9]+(-[a-z0-9]+)*\.json$/;

/** The JSON shape a descriptor field must have; an object value is the nested shape of an object or of each array item. */
type FieldType="string"|"number"|"strings"|"any"|{object:Shape}|{objects:Shape};
type Shape=Readonly<Record<string,FieldType>>;

const FILE_SHAPE:Shape={path:"string",schema:"string"};
const FILES_SHAPE:Shape=Object.fromEntries(PACK_COLLECTIONS.map(collection=>[collection,{object:FILE_SHAPE}]));
const PATCH_SHAPE:Shape={op:"string",collection:"string",target:"string",id:"string",set:"any",note:"string"};
const RULES_SHAPE:Shape={prefix:"string",transcripts:"strings"};
const PACK_SHAPE:Shape={
  $schema:"string",$comment:"string",packVersion:"number",id:"string",name:"string",description:"string",kind:"string",
  dependsOn:"strings",products:"strings",defaultMode:"string",files:{object:FILES_SHAPE},patches:{objects:PATCH_SHAPE},rules:{object:RULES_SHAPE},
};

/** Orders strings by Unicode code point, which is Go's sort.Strings (UTF-8 byte) order. */
function byCodePoint(a:string,b:string):number{
  for(let index=0;index<a.length && index<b.length;){
    const x=a.codePointAt(index)!,y=b.codePointAt(index)!;
    if(x!==y)return x-y;
    index+=x>0xffff?2:1;
  }
  return a.length-b.length;
}

/** Rejects unknown keys and wrongly typed values. Keys are visited in code-point order and children are checked
 *  before the next key, so both mirrors report the same first error. Null is absent. */
function checkShape(dir:string,value:Json,shape:Shape,path:string):void{
  for(const key of Object.keys(value).sort(byCodePoint)){
    if(!Object.hasOwn(shape,key))throw new Error(`pack ${dir}: unknown field "${key}"`);
    const field=shape[key]!,item=value[key];
    if(item===null)continue;
    const where=path?`${path}.${key}`:key;
    const wrong=(at:string)=>new Error(`pack ${dir}: field "${at}" has the wrong type`);
    if(field==="string"){if(typeof item!=="string")throw wrong(where);}
    else if(field==="number"){if(typeof item!=="number")throw wrong(where);}
    else if(field==="strings"){
      if(!Array.isArray(item))throw wrong(where);
      item.forEach((entry,index)=>{if(typeof entry!=="string")throw wrong(`${where}[${index}]`);});
    }
    else if(field==="any"){/* any JSON value */}
    else if("object" in field){
      if(!isRecord(item))throw wrong(where);
      checkShape(dir,item,field.object,where);
    }
    else{
      if(!Array.isArray(item))throw wrong(where);
      item.forEach((entry,index)=>{
        const at=`${where}[${index}]`;
        if(!isRecord(entry))throw wrong(at);
        checkShape(dir,entry,field.objects,at);
      });
    }
  }
}

const text=(value:Json,key:string):string=>typeof value[key]==="string"?value[key] as string:"";
const textList=(value:Json,key:string):string[]|undefined=>Array.isArray(value[key])?[...value[key] as string[]]:undefined;

/** Decodes the pack.json found in directory `dir` strictly: unknown keys (top level, files, file entries, rules,
 *  patches) and wrongly typed values are rejected, the id must equal `dir`, packVersion must be 1, the kind must be
 *  known, every file path must be a file name inside the pack directory and every patch op must be extend. Schema
 *  and per-kind rules are tools/pack-lib.ts's job. */
export function decodePack(dir:string,raw:string):Pack{
  let tree:unknown;
  try{tree=JSON.parse(raw);}
  catch(error){throw new Error(`pack ${dir}: invalid JSON: ${(error as Error).message}`);}
  if(!isRecord(tree))throw new Error(`pack ${dir}: pack.json must be a JSON object`);
  checkShape(dir,tree,PACK_SHAPE,"");
  const id=text(tree,"id");
  if(id!==dir)throw new Error(`pack.json in directory ${dir} declares id "${id}"`);
  const version=typeof tree.packVersion==="number"?tree.packVersion:0;
  if(version!==1)throw new Error(`pack ${id}: unsupported packVersion ${String(version)}`);
  const kind=text(tree,"kind");
  if(!PACK_KINDS.includes(kind))throw new Error(`pack ${id}: unknown kind "${kind}"`);
  const pack:Pack={packVersion:1,id,name:text(tree,"name"),kind:kind as PackKind,dependsOn:textList(tree,"dependsOn")??[],files:{}};
  for(const key of ["$schema","$comment","description","defaultMode"] as const)if(typeof tree[key]==="string")pack[key]=tree[key] as string;
  const products=textList(tree,"products");
  if(products)pack.products=products;
  const files=isRecord(tree.files)?tree.files:{};
  for(const collection of PACK_COLLECTIONS){
    const entry=files[collection];
    if(!isRecord(entry))continue;
    const file:PackFile={path:text(entry,"path"),schema:text(entry,"schema")};
    if(file.path==="pack.json" || !FILE_NAME.test(file.path))throw new Error(`pack ${id}: file path "${file.path}" must be a file name inside the pack directory`);
    pack.files[collection]=file;
  }
  if(Array.isArray(tree.patches)){
    pack.patches=(tree.patches as Json[]).map(entry=>{
      const patch={op:text(entry,"op"),collection:text(entry,"collection"),target:text(entry,"target"),id:text(entry,"id")};
      if(patch.op!=="extend")throw new Error(`pack ${id} patch ${patch.id}: unsupported op "${patch.op}"`);
      const decoded:PackPatch={...patch,op:"extend",collection:patch.collection as PackPatch["collection"],set:(entry.set??undefined) as Record<string,unknown>};
      if(typeof entry.note==="string")decoded.note=entry.note;
      return decoded;
    });
  }
  if(isRecord(tree.rules))pack.rules={prefix:text(tree.rules,"prefix"),transcripts:textList(tree.rules,"transcripts")??[]};
  return pack;
}

/** The dependency closure of `root` in load order: depth-first post-order over dependsOn in declared order, each
 *  pack once, root last. `lookup` returns undefined for an unknown pack id. */
export function packLoadOrder<T extends {id:string;dependsOn:readonly string[]}>(root:string,lookup:(id:string)=>T|undefined):T[]{
  const order:T[]=[];
  const done=new Set<string>();
  const stack:string[]=[];
  const visit=(id:string,parent:string|undefined):void=>{
    if(done.has(id))return;
    const at=stack.indexOf(id);
    if(at>=0)throw new Error(`pack dependency cycle: ${[...stack.slice(at),id].join(" -> ")}`);
    const pack=lookup(id);
    if(pack===undefined)throw new Error(parent===undefined?`unknown pack ${id}`:`pack ${parent} depends on unknown pack ${id}`);
    stack.push(id);
    for(const dependency of pack.dependsOn)visit(dependency,id);
    stack.pop();
    done.add(id);
    order.push(pack);
  };
  visit(root,undefined);
  return order;
}

/** One pack's raw record trees by collection, in file order (parsed JSON, as the loaders read them). `mode` holds
 *  the single tree of the pack's mode file (a one-element list). */
export type PackRecords=Partial<Record<PackCollection,unknown[]>>;

/** The result of composePacks: what one mode of one load root puts in play. */
export interface Composition{
  /** The load order (the root's dependency closure, root last). */
  order:string[];
  /** The packs whose records are in play, in load order. */
  playPacks:string[];
  /** The selected mode's raw tree. */
  mode:unknown;
  /** The `modes`-collection records of every closure pack in load order; mode files are excluded. */
  modes:unknown[];
  /** The in-play records of blocks, pawns, cards, controlCards, threats and missions: for each play pack in load
   *  order, its file records in file order, then its extend results in patch order. */
  collections:Record<PackPlayCollection,unknown[]>;
  /** The behaviour records of every closure pack in load order (the library is availability). */
  behaviours:unknown[];
}

/** The collections whose records reach GameData through the play set; also the collections an extend may target. */
export const PACK_PLAY_COLLECTIONS=["blocks","pawns","cards","controlCards","threats","missions"] as const;
export type PackPlayCollection=typeof PACK_PLAY_COLLECTIONS[number];

interface IndexEntry{owner:number;tree:unknown;extend:boolean}

/** Defines an own enumerable property, so a JSON key such as "__proto__" stays data. */
function setOwn(object:Json,key:string,value:unknown):void{
  Object.defineProperty(object,key,{value,writable:true,enumerable:true,configurable:true});
}

/** A record's id: a non-empty string under "id". */
function recordId(tree:unknown):string|undefined{
  return isRecord(tree) && typeof tree.id==="string" && tree.id!==""?tree.id:undefined;
}

/** The id space a collection's records share: mode files and modes records are one space. */
const indexCollection=(collection:string):string=>collection==="mode"?"modes":collection;

/** Composes the raw records of a closure into the play set of one mode. `order` is the load order (packLoadOrder of
 *  the root, root last) and `records` the raw trees per pack id. `modeId` selects the mode; when it is absent or
 *  empty, a legacy root uses its mode file and any other root its defaultMode. Steps, each throwing the first error
 *  in a deterministic order:
 *  1. index every file record of every closure pack (load order, canonical collection order, file order); ids are
 *     unique per collection across the closure, and mode files share the "modes" id space;
 *  2. build each pack's extend results (load order, patch order) by an RFC 7396 merge over a deep copy of a file
 *     record of a pack in the patcher's own closure; the result gets the patch id, and the patching pack as
 *     expansion when the target has that key; it joins the index under the same duplicate rule;
 *  3. select the mode;
 *  4. compute the play set: [root] for a legacy root, otherwise the mode's expansions (default: its owning pack),
 *     which must be non-library packs of the closure, ordered by load order;
 *  5. emit, per play collection, each play pack's file records and then its extend results.
 *  Records are returned by reference; extend results are fresh trees. Inputs are not modified. Mirrors Go
 *  ComposePacks, with the same messages. */
export function composePacks(order:readonly Pack[],records:ReadonlyMap<string,PackRecords>,modeId?:string):Composition{
  if(order.length===0)throw new Error("compose packs: empty load order");
  const root=order[order.length-1]!;
  const position=new Map(order.map((pack,at)=>[pack.id,at] as const));
  const recordsOf=(at:number,collection:PackCollection):unknown[]=>records.get(order[at]!.id)?.[collection]??[];
  const index=new Map<string,Map<string,IndexEntry>>();
  const add=(collection:string,id:string,owner:number,tree:unknown,extend:boolean):void=>{
    let entries=index.get(collection);
    if(!entries)index.set(collection,entries=new Map());
    const prior=entries.get(id);
    if(prior){
      if(prior.owner===owner)throw new Error(`duplicate ${collection} id "${id}" in pack ${order[owner]!.id}`);
      const first=Math.min(prior.owner,owner),second=Math.max(prior.owner,owner);
      throw new Error(`duplicate ${collection} id "${id}" in packs ${order[first]!.id} and ${order[second]!.id}`);
    }
    entries.set(id,{owner,tree,extend});
  };

  // 1. Availability index over the file records of the closure.
  order.forEach((pack,at)=>{
    for(const collection of PACK_COLLECTIONS){
      recordsOf(at,collection).forEach((tree,item)=>{
        const id=recordId(tree);
        if(id===undefined)throw new Error(`pack ${pack.id} ${collection} record ${item} has no id`);
        add(indexCollection(collection),id,at,tree,false);
      });
    }
  });

  // 2. Extend results, owned by the patching pack.
  const extended=order.map(()=>new Map<string,unknown[]>());
  const lookup=(id:string)=>{const at=position.get(id);return at===undefined?undefined:order[at];};
  order.forEach((pack,at)=>{
    if(!pack.patches?.length)return;
    const inClosure=new Set(packLoadOrder(pack.id,lookup).map(member=>position.get(member.id)!));
    for(const patch of pack.patches){
      const where=`pack ${pack.id} patch ${patch.id}`;
      if(!(PACK_PLAY_COLLECTIONS as readonly string[]).includes(patch.collection))throw new Error(`${where}: unsupported collection "${patch.collection}"`);
      const target=index.get(patch.collection)?.get(patch.target);
      if(!target || target.extend || !inClosure.has(target.owner))throw new Error(`${where}: ${patch.collection} target "${patch.target}" is not available`);
      const set:unknown=patch.set;
      if(!isRecord(set))throw new Error(`${where}: set must be an object`);
      if(Object.hasOwn(set,"id") || Object.hasOwn(set,"expansion"))throw new Error(`${where}: set may not change id or expansion`);
      const built=mergePatch(cloneTree(target.tree),set) as Json;
      setOwn(built,"id",patch.id);
      if(Object.hasOwn(target.tree as Json,"expansion"))setOwn(built,"expansion",pack.id);
      add(patch.collection,patch.id,at,built,true);
      const list=extended[at]!.get(patch.collection);
      if(list)list.push(built);
      else extended[at]!.set(patch.collection,[built]);
    }
  });

  // 3. Mode.
  let selected=modeId??"";
  if(selected===""){
    selected=root.legacy?recordId(recordsOf(order.length-1,"mode")[0])??"":root.defaultMode??"";
    if(selected==="")throw new Error(`pack ${root.id} declares no default mode`);
  }
  const mode=index.get("modes")?.get(selected);
  if(!mode)throw new Error(`unknown mode "${selected}"`);

  // 4. Play set.
  let play:number[];
  if(root.legacy)play=[order.length-1];
  else{
    const expansions=(mode.tree as Json).expansions;
    if(expansions===undefined || expansions===null)play=[mode.owner];
    else{
      const invalid=()=>new Error(`mode "${selected}" expansions must be a list of pack ids`);
      if(!Array.isArray(expansions))throw invalid();
      play=[];
      for(const entry of expansions as unknown[]){
        if(typeof entry!=="string")throw invalid();
        const at=position.get(entry);
        if(at===undefined)throw new Error(`mode "${selected}" plays pack ${entry} outside the loaded packs`);
        if(order[at]!.kind==="library")throw new Error(`mode "${selected}" plays library pack ${entry}`);
        if(!play.includes(at))play.push(at);
      }
      play.sort((a,b)=>a-b);
    }
  }

  // 5. Emit.
  const collections=Object.fromEntries(PACK_PLAY_COLLECTIONS.map(collection=>[
    collection,play.flatMap(at=>[...recordsOf(at,collection),...(extended[at]!.get(collection)??[])]),
  ])) as Record<PackPlayCollection,unknown[]>;
  return {
    order:order.map(pack=>pack.id),
    playPacks:play.map(at=>order[at]!.id),
    mode:mode.tree,
    modes:order.flatMap((_,at)=>recordsOf(at,"modes")),
    collections,
    behaviours:order.flatMap((_,at)=>recordsOf(at,"behaviours")),
  };
}

/** Deep-copies a parsed JSON tree (objects and arrays; scalars are immutable). */
function cloneTree(tree:unknown):unknown{
  if(Array.isArray(tree))return tree.map(cloneTree);
  if(!isRecord(tree))return tree;
  const out:Json={};
  for(const [key,item] of Object.entries(tree))setOwn(out,key,cloneTree(item));
  return out;
}

/** Applies an RFC 7396 JSON merge patch to `target` and returns the result: a patch that is not an object replaces
 *  the target; otherwise the result starts from a copy of the target (or {} when the target is not an object) and,
 *  per patch key, null deletes and any other value is merged recursively, so objects merge and arrays replace.
 *  Neither input is modified. Mirrors Go mergePatch. */
export function mergePatch(target:unknown,patch:unknown):unknown{
  if(!isRecord(patch))return cloneTree(patch);
  const result:Json={};
  if(isRecord(target))for(const [key,value] of Object.entries(target))setOwn(result,key,value);
  for(const [key,value] of Object.entries(patch)){
    if(value===null){delete result[key];continue;}
    setOwn(result,key,mergePatch(Object.hasOwn(result,key)?result[key]:undefined,value));
  }
  return result;
}
