// Temporary repositories for loader tests (ADR-0028, T-DATA-035): copies of canonical spec data and validation
// manifests derived from the pack.json files the way tools/validate-spec.ts derives them, so a test can load packs
// under a v2 or v1 manifest without touching spec/validation/manifest.json. Reads pack.json leniently. Test support
// only; mirrors impl/go/internal/datatest.
import {createHash} from "node:crypto";
import {cpSync,existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,statSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";

const PACK_SCHEMA_PATH="spec/schema/pack.schema.json";
const LAYOUTS_PATH="spec/data/block-layouts.json";
const LAYOUT_SCHEMA="spec/schema/block-layout.schema.json";
const BEHAVIOURS_PATH="spec/data/shared/behaviours.json";

/** The repository root. */
export const canonicalRoot=join(import.meta.dir,"..","..","..");

const created:string[]=[];
/** Removes every temporary repository created so far (call from afterEach/afterAll). */
export function removeTempRepos():void{while(created.length)rmSync(created.pop()!,{recursive:true,force:true});}

/** Writes a file, creating its directory. */
export function writeFile(path:string,content:string):void{
  mkdirSync(dirname(path),{recursive:true});
  writeFileSync(path,content);
}

/** A temporary repository root holding copies of the canonical spec/schema/*.json files and
 *  spec/data/block-layouts.json, and nothing else. */
export function tempRepo():string{
  const root=mkdtempSync(join(tmpdir(),"zaibatsu-ts-packs-"));
  created.push(root);
  const schemas=join(canonicalRoot,"spec","schema");
  for(const name of readdirSync(schemas))if(name.endsWith(".json"))writeFile(join(root,"spec","schema",name),readFileSync(join(schemas,name),"utf8"));
  writeFile(join(root,...LAYOUTS_PATH.split("/")),readFileSync(join(canonicalRoot,...LAYOUTS_PATH.split("/")),"utf8"));
  return root;
}

/** tempRepo plus a copy of every canonical pack directory (spec/data/<id>/*), with no manifest. */
export function copyCanonical():string{
  const root=tempRepo();
  const data=join(canonicalRoot,"spec","data");
  for(const dir of readdirSync(data,{withFileTypes:true})){
    if(!dir.isDirectory())continue;
    for(const file of readdirSync(join(data,dir.name),{withFileTypes:true})){
      if(file.isFile()){
        mkdirSync(join(root,"spec","data",dir.name),{recursive:true});
        cpSync(join(data,dir.name,file.name),join(root,"spec","data",dir.name,file.name));
      }
    }
  }
  return root;
}

/** root's spec/data directory. */
export const specData=(root:string):string=>join(root,"spec","data");

interface Descriptor{dependsOn?:unknown;files?:Record<string,{path?:unknown;schema?:unknown}>;patches?:Array<{collection?:unknown}>}

/** The directories of spec/data holding a pack.json, by id (directory name). */
function packDirs(root:string):Map<string,Descriptor>{
  const out=new Map<string,Descriptor>();
  for(const dir of readdirSync(specData(root),{withFileTypes:true})){
    const path=join(specData(root),dir.name,"pack.json");
    if(!dir.isDirectory() || !existsSync(path))continue;
    let pack:Descriptor={};
    try{const parsed=JSON.parse(readFileSync(path,"utf8")) as unknown;if(typeof parsed==="object" && parsed!==null)pack=parsed as Descriptor;}
    catch{/* an undecodable pack.json is still listed; the loader reports it */}
    out.set(dir.name,pack);
  }
  return out;
}

/** Depth-first post-order over dependsOn in declared order (root last), skipping unknown packs and back-edges. */
function closure(packs:Map<string,Descriptor>,root:string):string[]{
  const order:string[]=[];
  const state=new Map<string,number>();
  const visit=(id:string):void=>{
    const pack=packs.get(id);
    if(!pack || state.has(id))return;
    state.set(id,1);
    for(const dependency of Array.isArray(pack.dependsOn)?pack.dependsOn:[])if(typeof dependency==="string")visit(dependency);
    state.set(id,2);
    order.push(id);
  };
  visit(root);
  return order;
}

/** Hashes the given repository paths into one manifest entry (deduplicated, sorted); undefined when a path does not
 *  exist (tools/validate-spec.ts writes no entry then either). */
function entry(root:string,key:"pack"|"expansion",id:string,paths:string[]):Record<string,unknown>|undefined{
  const unique=[...new Set(paths)].sort();
  if(!unique.every(path=>existsSync(join(root,...path.split("/")))))return undefined;
  return {[key]:id,files:unique.map(path=>({path,sha256:createHash("sha256").update(readFileSync(join(root,...path.split("/")))).digest("hex")}))};
}

function writeManifest(root:string,version:number,entries:Array<Record<string,unknown>>):void{
  writeFile(join(root,"spec","validation","manifest.json"),JSON.stringify({manifestVersion:version,generatedBy:"pack-repo",entries},null,2));
}

/** Writes spec/validation/manifest.json v2 for every spec/data/<id>/pack.json under root: one entry per pack keyed
 *  pack, listing pack.schema.json and, for each pack of its closure, its pack.json, its declared files and their
 *  schemas, plus the layout registry and its schema when a closure pack declares blocks or extends one. */
export function writeManifestV2(root:string):void{
  const packs=packDirs(root);
  const entries:Array<Record<string,unknown>>=[];
  for(const id of [...packs.keys()].sort()){
    const paths=[PACK_SCHEMA_PATH];
    let blocks=false;
    for(const member of closure(packs,id)){
      const pack=packs.get(member)!;
      paths.push(`spec/data/${member}/pack.json`);
      for(const [collection,file] of Object.entries(pack.files??{})){
        if(typeof file?.path==="string")paths.push(`spec/data/${member}/${file.path}`);
        if(typeof file?.schema==="string" && file.schema!=="")paths.push(file.schema);
        blocks||=collection==="blocks";
      }
      for(const patch of Array.isArray(pack.patches)?pack.patches:[])blocks||=patch?.collection==="blocks";
    }
    if(blocks)paths.push(LAYOUTS_PATH,LAYOUT_SCHEMA);
    const built=entry(root,"pack",id,paths);
    if(built)entries.push(built);
  }
  writeManifest(root,2,entries);
}

/** Writes spec/validation/manifest.json v1 with one entry keyed expansion per given directory, listing its *.json
 *  files except pack.json, plus the shared behaviours file and the layout registry when present: what the synthesized
 *  legacy descriptor reads. */
export function writeManifestV1(root:string,...dirs:string[]):void{
  const entries:Array<Record<string,unknown>>=[];
  for(const dir of dirs){
    const paths=readdirSync(join(specData(root),dir)).filter(name=>name.endsWith(".json") && name!=="pack.json" && statSync(join(specData(root),dir,name)).isFile()).map(name=>`spec/data/${dir}/${name}`);
    for(const optional of [BEHAVIOURS_PATH,LAYOUTS_PATH])if(existsSync(join(root,...optional.split("/"))))paths.push(optional);
    const built=entry(root,"expansion",dir,paths);
    if(built)entries.push(built);
  }
  writeManifest(root,1,entries);
}

/** Removes a repository path from every entry of root's manifest. */
export function unlist(root:string,path:string):void{
  const manifestPath=join(root,"spec","validation","manifest.json");
  const manifest=JSON.parse(readFileSync(manifestPath,"utf8")) as {entries:Array<{files:Array<{path:string}>}>};
  for(const item of manifest.entries)item.files=item.files.filter(file=>file.path!==path);
  writeFile(manifestPath,JSON.stringify(manifest,null,2));
}

/** Deletes every spec/data/<id>/pack.json under root (a pre-pack layout for v1 manifests). */
export function removePackDescriptors(root:string):void{
  for(const dir of readdirSync(specData(root),{withFileTypes:true})){
    const path=join(specData(root),dir.name,"pack.json");
    if(dir.isDirectory() && existsSync(path))rmSync(path);
  }
}
