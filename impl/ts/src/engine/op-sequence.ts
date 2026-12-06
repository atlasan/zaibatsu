// Effect op sequence (ADR-0027, T-DATA-011): a composer that resolves its `steps` child nodes in order on the
// same surface and context, stopping at the first error (the action's state rollback undoes earlier steps).
// Its resolution lists the defined step resolutions; effectLeaves flattens them for callers that emit caller
// events. Steps must never suspend (validateEffectNode; no continuation stack yet, T-DATA-024).
// Catalog: spec/engine/ops.json (sequence). Mirror: impl/go/internal/engine/op_sequence.go.
import {defineOp} from "./ops-define.ts";
import {composerSteps,resolveEffectNode,type EffectResolution} from "./effects.ts";
import {registeredOp} from "./ops-registry.ts";

export const op=defineOp({
  id:"sequence",status:"implemented",class:"composer",suspends:"never",params:["steps"],
  nodeParams:["steps"],
  bindings:[],
  resolve:(ctx,e)=>{
    if(!e.node)throw new Error(`composer "sequence" resolves only an effect node`);
    const self=registeredOp("sequence")!,steps:EffectResolution[]=[];
    for(const step of composerSteps(self,e.node)){
      const child=registeredOp(step.op);
      if(child && child.suspends!=="never")throw new Error(`composer "${self.id}" step op "${child.id}" suspends (${child.suspends}); composer steps must never suspend`);
      const resolution=resolveEffectNode(ctx,step);
      if(resolution)steps.push(resolution);
    }
    return {kind:"sequence",steps};
  },
});
