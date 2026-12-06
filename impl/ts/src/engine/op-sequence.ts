// Effect op sequence (ADR-0027, T-DATA-011): a composer that resolves its `steps` child nodes in order on the
// same surface and context (each step addressed by its own node address, T-DATA-014), stopping at the first
// error (the action's state rollback undoes earlier steps). Its resolution lists the defined step resolutions;
// effectLeaves flattens them for callers that emit caller events. Steps must never suspend (validateEffectNode;
// no continuation stack yet, T-DATA-024).
// Catalog: spec/engine/ops.json (sequence). Mirror: impl/go/internal/engine/op_sequence.go.
import {defineOp} from "./ops-define.ts";
import {composerSteps,resolveEffectNode,type EffectResolution} from "./effects.ts";
import {composerStepError,registeredOp} from "./ops-registry.ts";
import {childNodeAddress} from "./effect-choice.ts";

export const op=defineOp({
  id:"sequence",status:"implemented",class:"composer",suspends:"never",params:["steps"],
  nodeParams:["steps"],
  bindings:[],
  resolve:(ctx,e)=>{
    if(!e.node)throw new Error(`composer "sequence" resolves only an effect node`);
    const self=registeredOp("sequence")!,steps:EffectResolution[]=[];
    for(const [i,step] of composerSteps(self,e.node).entries()){
      const child=registeredOp(step.op),stepError=child?composerStepError(self,child):undefined;
      if(stepError)throw stepError;
      const resolution=resolveEffectNode({...ctx,address:childNodeAddress(ctx.address,"steps",i)},step);
      if(resolution)steps.push(resolution);
    }
    return {kind:"sequence",steps};
  },
});
