// Shared op-vector runner (T-DATA-006, T-DATA-007). Mirrors vectorBlock/vectorValidation/TestOpCatalogVectors
// in impl/go/internal/engine/ops_catalog_test.go: a vector is decoded the way content loads, then its
// expectations run through the real registry-driven engine entry points and constructor validators.
import type {Block,GameData,GameState} from "../src/domain/types.ts";
import {BLOCK_CONTENT_VALIDATORS,validateBlockContent} from "../src/engine/block-validation.ts";
import {boundOp} from "../src/engine/ops-registry.ts";
import {supportsSearchBlockEffect} from "../src/engine/search-choice.ts";
import type {TypedBlockEffect} from "../src/engine/ops-define.ts";
import type {CatalogVector,OpCatalog} from "./ops-catalog-reader.ts";

/** The binding kind on the vector's surface that dispatches to `opId`, or undefined. */
export function vectorKind(catalog:OpCatalog,opId:string,vector:CatalogVector):string|undefined{
  return catalog.bindings.find(b=>b.surface===vector.surface && b.disposition==="op" && b.op===opId)?.kind;
}

/** A block carrying the vector's spaces and its effect (plus the binding kind) in the vector's trigger slot. */
export function vectorBlock(kind:string,vector:CatalogVector):Block{
  return JSON.parse(JSON.stringify({id:"vector",spaces:vector.spaces??[],effects:{[vector.trigger]:{...vector.effect,kind}}})) as Block;
}

/** The validation outcome ("ok" or the first error) and the names of every validator rejecting the block.
 *  Vectors may violate one validator only, so the outcome does not depend on validator order (T-DATA-008). */
export function vectorValidation(block:Block,gd:GameData,strict:boolean):{result:string;failing:string[]}{
  const failing=BLOCK_CONTENT_VALIDATORS.filter(v=>{try{v.run(block,gd,strict);return false;}catch{return true;}}).map(v=>v.name);
  try{validateBlockContent(block,gd,strict);return {result:"ok",failing};}catch(error){return {result:(error as Error).message,failing};}
}

/** Whether a validation outcome satisfies a vector expectation ("ok", or a substring of the error). */
export function vectorValidationMatches(got:string,want:string):boolean{
  return want==="ok"?got==="ok":got!=="ok" && got.includes(want);
}

export interface VectorOutcome{search?:boolean;demand?:number;validate?:{result:string;failing:string[]};validateStrict?:{result:string;failing:string[]}}

/** The outcome of each expectation the vector declares, keyed like `vector.expect`. */
export function runVector(kind:string,vector:CatalogVector,gd:GameData):VectorOutcome{
  const block=vectorBlock(kind,vector),out:VectorOutcome={};
  if(vector.expect.search!==undefined)out.search=supportsSearchBlockEffect(block);
  if(vector.expect.demand!==undefined){
    const s={players:Array.from({length:vector.players??0},(_,i)=>({id:`p${i+1}`}))} as unknown as GameState;
    const effect=block.effects?.inCybernet as TypedBlockEffect,op=boundOp("block",kind);
    out.demand=op?.demand?op.demand(s,effect):0;
  }
  if(vector.expect.validate!==undefined)out.validate=vectorValidation(block,gd,false);
  if(vector.expect.validateStrict!==undefined)out.validateStrict=vectorValidation(block,gd,true);
  return out;
}
