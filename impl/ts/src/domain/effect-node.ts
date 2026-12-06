// Effect vocabulary node shape checks (spec/schema/effect.schema.json, ADR-0027, T-DATA-011). The TS
// loader keeps raw JSON, so this module gives it the strictness Go's typed decoder applies: unknown keys,
// wrongly typed fields and an unexpanded {use, with} behaviour reference are rejected with the same
// messages as impl/go/internal/domain/effect_node.go.
import type {EffectNode} from "./types.ts";

/** Decode error for a {use, with} reference that reached typed decoding (expanded by the loaders, T-DATA-012). */
export const UNEXPANDED_BEHAVIOUR="unexpanded behaviour reference";
/** The keys spec/schema/effect.schema.json allows, with their JSON type. */
const NODE_FIELDS:Readonly<Record<string,"string"|"object">>={op:"string",trigger:"string",when:"object",target:"string",params:"object",text:"string"};
const CONDITION_FIELDS:Readonly<Record<string,"string"|"object">>={test:"string",params:"object"};

const isRecord=(value:unknown):value is Record<string,unknown>=>typeof value==="object" && value!==null && !Array.isArray(value);

/** Whether an authored block or card effect object is a vocabulary node (it has an "op" key). */
export function isEffectNode(value:unknown):value is EffectNode{
  return isRecord(value) && "op" in value;
}

/** Throws the Go loader's error when an authored effect object holds a "use" key or is a malformed node. */
export function checkEffectEntry(value:unknown):void{
  if(!isRecord(value))return;
  if("use" in value)throw new Error(UNEXPANDED_BEHAVIOUR);
  if("op" in value)decodeEffectNode(value);
}

function unknownField(value:Record<string,unknown>,allowed:Readonly<Record<string,string>>,prefix:string):void{
  for(const key of Object.keys(value).sort())if(!Object.hasOwn(allowed,key))throw new Error(`effect node: unknown field "${prefix}${key}"`);
}

/** Throws for the first (sorted) key whose JSON type differs from allowed (null included). */
function wrongType(value:Record<string,unknown>,allowed:Readonly<Record<string,string>>,prefix:string):void{
  for(const key of Object.keys(value).sort()){
    const item=value[key];
    const type=typeof item==="string"?"string":isRecord(item)?"object":"other";
    if(type!==allowed[key])throw new Error(`effect node: field "${prefix}${key}" has the wrong type`);
  }
}

/**
 * Strictly checks one vocabulary node and returns it typed. Mirrors domain.DecodeEffectNode, including its
 * fixed first-defect order (so a node with several defects reports the same error in both mirrors): a "use"
 * key; unknown top-level keys (sorted); unknown `when` keys (sorted); wrongly typed or null top-level fields
 * (sorted); wrongly typed or null `when` fields (sorted); an empty op; an empty trigger; an empty target; an
 * empty when.test. An empty trigger or target is rejected because Go cannot tell "" from absent (T-DATA-016).
 */
export function decodeEffectNode(value:unknown):EffectNode{
  if(!isRecord(value))throw new Error("effect node: must be an object");
  if("use" in value)throw new Error(UNEXPANDED_BEHAVIOUR);
  unknownField(value,NODE_FIELDS,"");
  const when=isRecord(value.when)?value.when:undefined;
  if(when)unknownField(when,CONDITION_FIELDS,"when.");
  wrongType(value,NODE_FIELDS,"");
  if(when)wrongType(when,CONDITION_FIELDS,"when.");
  if(!value.op)throw new Error("effect node: op is required");
  if(value.trigger==="")throw new Error(`effect node: field "trigger" must not be empty`);
  if(value.target==="")throw new Error(`effect node: field "target" must not be empty`);
  if(when && !when.test)throw new Error("effect node: when.test is required");
  return value as unknown as EffectNode;
}
