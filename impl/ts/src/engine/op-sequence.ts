// Effect op sequence (ADR-0027, T-DATA-011): a composer that resolves its `steps` child nodes in order on the
// same surface and context (each step addressed by its own node address, T-DATA-014), stopping at the first
// error (the action's state rollback undoes earlier steps). Its resolution lists the defined step resolutions;
// effectLeaves flattens them for callers that emit caller events. A step may suspend only on an effect choice
// (composerStepError): the sequence then stops and defers its remaining steps on the effect continuation stack, which
// resumes them once the choice is answered (effect-continuation.ts, T-DATA-024).
// Catalog: spec/engine/ops.json (sequence). Mirror: impl/go/internal/engine/op_sequence.go.
import {defineOp} from "./ops-define.ts";
import {composerSteps,type EffectResolution} from "./effects.ts";
import {registeredOp} from "./ops-registry.ts";
import {continuationDepth,resolveSequenceFrom} from "./effect-continuation.ts";

export const op=defineOp({
  id:"sequence",status:"implemented",class:"composer",suspends:"never",params:["steps"],
  nodeParams:["steps"],
  bindings:[],
  resolve:(ctx,e)=>{
    if(!e.node)throw new Error(`composer "sequence" resolves only an effect node`);
    const self=registeredOp("sequence")!,steps:EffectResolution[]=[];
    resolveSequenceFrom(ctx,self,composerSteps(self,e.node),0,continuationDepth(ctx.state),steps);
    return {kind:"sequence",steps};
  },
});
