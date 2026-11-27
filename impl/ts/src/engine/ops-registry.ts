// Effect-op registry (ADR-0027). Each content effect discriminator (surface, kind) that the
// engine executes is bound to one op from its own op-<id>.ts file, listed in ops-index.ts. The
// registry must equal spec/engine/ops.json (impl/ts/test/ops-catalog.test.ts); the engine never
// reads that catalog at runtime. Mirror: impl/go/internal/engine/ops_registry.go.
import type {OpDef,OpSurface} from "./ops-define.ts";
import {builtinOps} from "./ops-index.ts";

export interface OpIndex{readonly ops:ReadonlyMap<string,OpDef>;readonly bindings:ReadonlyMap<string,OpDef>;}
const bindingKey=(surface:OpSurface,kind:string):string=>`${surface}/${kind}`;

/** Pure: builds an index or throws (same messages as Go opIndex.add). */
export function indexOps(list:readonly OpDef[]):OpIndex{
  const ops=new Map<string,OpDef>(),bindings=new Map<string,OpDef>();
  for(const op of list){
    if(!op.id || !op.resolve || !op.bindings.length) throw new Error(`op "${op.id}" needs an id, a resolver and at least one binding`);
    if(op.status!=="implemented" && op.status!=="blocked") throw new Error(`op "${op.id}" has unsupported status "${String(op.status)}"`);
    if(ops.has(op.id)) throw new Error(`duplicate op "${op.id}"`);
    for(const b of op.bindings) if(bindings.has(bindingKey(b.surface,b.kind))) throw new Error(`op "${op.id}" rebinds ${b.surface}/${b.kind}`);
    for(const b of op.bindings) bindings.set(bindingKey(b.surface,b.kind),op);
    ops.set(op.id,op);
  }
  return {ops,bindings};
}

let builtin:OpIndex|undefined;
/** Lazy: op modules are evaluated before the first lookup, never while effects.ts initialises (no TDZ). */
const index=():OpIndex=>builtin??=indexOps(builtinOps());
/** The op bound to (surface, kind), or undefined for reserved, delegated and unknown kinds. */
export const boundOp=(surface:OpSurface,kind:string):OpDef|undefined=>index().bindings.get(bindingKey(surface,kind));
/** Every registered op sorted by id. */
export const registeredOps=():OpDef[]=>[...index().ops.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
/** Catalog bindings with disposition "delegated": resolved by another engine path (the value names it), never by the op registry. */
export const DELEGATED_OP_KINDS:ReadonlyMap<string,string>=new Map([["card/gain-target-control","attach"]]);
