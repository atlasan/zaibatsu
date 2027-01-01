// Typed view of spec/engine/ops.json for the op parity and characterization tests (ADR-0027).
// Engines never read the catalog; only tests and tools/ops-lib.ts do.
import {readFileSync} from "node:fs";
import {join} from "node:path";

export const repoRoot=join(import.meta.dir,"../../..");
export interface CatalogEvidence{path:string;contains:string}
export interface CatalogOp{
  id:string;status:"implemented"|"blocked"|"planned";demand:boolean;eligibility:{search:string|null};
  /** How the op composes as a vocabulary node (T-DATA-011). */
  class:"primitive"|"composer";suspends:"never"|"pending-choice"|"batch";nodeParams?:string[];
  /** How the op runs under a for-each (T-DATA-013). */
  actorScoped:boolean;validatesNodes?:true;selectors?:string[];
  /** The op's params schema; its property names (minus trigger) must equal OpDef.params. */
  params:{properties?:Record<string,Record<string,unknown>>};
  /** The op's owning whole-block constructor validator (null: none). */
  validator:{go:string;ts:string}|null;
  handlers:{go:string;ts:string}|null;tests:{go:CatalogEvidence[];ts:CatalogEvidence[]};
  vectors:CatalogVector[];
  /** The PendingChoice kind the op opens (null: none); an attach-phase op answers it through OpDef.choices. */
  choice:string|null;
}
/** One shared op vector; both mirrors execute the same expectations (T-DATA-006). `validate`/`validateStrict`
 *  are "ok" or a substring of the first constructor error (T-DATA-007). */
export interface CatalogVector{
  name:string;surface:"block"|"card";trigger:string;effect:Record<string,unknown>;spaces?:unknown[];players?:number;
  expect:{search?:boolean;validate?:string;validateStrict?:string;demand?:number};
}
export interface CatalogBinding{surface:string;kind:string;triggers:string[];disposition:"op"|"reserved"|"delegated"|"legacy";op?:string}
/** `blockValidatorOrder` is the shared constructor order of the whole-block validators (T-DATA-008). */
/** A surface's `dispatch` is "registry" once its hook routes through the op registry (T-DATA-010). */
export interface CatalogSurface{id:string;dispatch:"registry"|"legacy"}
/** One `when` predicate (T-DATA-013). */
export interface CatalogPredicate{id:string;params:{properties?:Record<string,unknown>};tests:{go:CatalogEvidence[];ts:CatalogEvidence[]}}
export interface OpCatalog{surfaces:CatalogSurface[];ops:CatalogOp[];bindings:CatalogBinding[];predicates:CatalogPredicate[];blockValidatorOrder:{go:string;ts:string}[]}

export function readOpCatalog():OpCatalog{
  return JSON.parse(readFileSync(join(repoRoot,"spec/engine/ops.json"),"utf8")) as OpCatalog;
}
