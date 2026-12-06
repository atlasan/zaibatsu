// Predicate actor-controls-pawns (ADR-0027, T-DATA-013): the context actor controls at least `minimum` pawns, on
// the board or by a control card in their control zone (controlledPawnCount), the count sacrifice-per-player
// reads for its threshold. An empty or unknown actor controls none.
// Catalog: spec/engine/ops.json (predicates). Mirror: impl/go/internal/engine/predicate_actor_controls_pawns.go.
import {definePredicate} from "./ops-define.ts";
import {controlledPawnCount} from "./block-discards.ts"; // read only inside test (cycle-safe)

/** A predicate param written as an integral JSON number >= 1, up to 2^53 (Go positiveIntegerParam). */
const positiveInteger=(value:unknown):value is number=>Number.isInteger(value) && (value as number)>=1 && (value as number)<=2**53;

export const predicate=definePredicate({
  id:"actor-controls-pawns",params:["minimum"],
  check:(params)=>{
    if(!Object.hasOwn(params,"minimum"))throw new Error(`needs param "minimum"`);
    if(!positiveInteger(params.minimum))throw new Error(`param "minimum" must be a positive integer`);
  },
  test:(ctx,params)=>!!ctx.actor && controlledPawnCount(ctx.state,ctx.actor)>=(params.minimum as number),
});
