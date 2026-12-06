// Shared op-vector runner (T-DATA-006). Mirrors vectorBlock/TestOpCatalogVectors in
// impl/go/internal/engine/ops_catalog_test.go: a vector is decoded the way content loads,
// then its expectations run through the real registry-driven engine entry points.
import type {Block,GameState} from "../src/domain/types.ts";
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

/** The outcome of each expectation the vector declares, keyed like `vector.expect`. */
export function runVector(kind:string,vector:CatalogVector):{search?:boolean;demand?:number}{
  const block=vectorBlock(kind,vector),out:{search?:boolean;demand?:number}={};
  if(vector.expect.search!==undefined)out.search=supportsSearchBlockEffect(block);
  if(vector.expect.demand!==undefined){
    const s={players:Array.from({length:vector.players??0},(_,i)=>({id:`p${i+1}`}))} as unknown as GameState;
    const effect=block.effects?.inCybernet as TypedBlockEffect,op=boundOp("block",kind);
    out.demand=op?.demand?op.demand(s,effect):0;
  }
  return out;
}
