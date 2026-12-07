// Content packs (ADR-0028, T-DATA-031). A pack is a directory spec/data/<id>/ with a pack.json descriptor: identity,
// kind, dependencies, data files by collection, extend patches and rule docs. This module is the pure core: strict
// descriptor decode and the dependency load order. It reads no files; the loaders do not read pack.json yet
// (T-DATA-035), and tools/pack-lib.ts imports it so the tools decode packs exactly as the loaders will.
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
