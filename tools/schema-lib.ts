// Minimal JSON Schema subset shared by the spec, ingest and promotion tools.
// Supports $ref (local #/...), oneOf, const, enum, type object/array/string/
// integer/number/boolean/null, required, properties, additionalProperties:false,
// minItems/maxItems/uniqueItems, minLength/pattern and minimum/maximum. Keywords
// outside this subset are ignored, so schemas must not rely on them.

export type Json = Record<string, unknown>;
export type Schema = Json;

export function isObject(value: unknown): value is Json { return typeof value === "object" && value !== null && !Array.isArray(value); }

function schemaAt(rootSchema: Schema, ref: string): unknown {
  if (!ref.startsWith("#/")) throw new Error(`unsupported schema ref ${ref}`);
  let current: unknown = rootSchema;
  for (const part of ref.slice(2).split("/")) {
    if (!isObject(current) || !(part in current)) throw new Error(`cannot resolve schema ref ${ref}`);
    current = current[part];
  }
  return current;
}

function addSchemaError(errors: string[], path: string, message: string): void {
  errors.push(`${path} ${message}`.trim());
}

function schemaRoot(schema: unknown, fallback: Schema): Schema {
  return isObject(schema) && isObject(schema.$defs) ? schema : fallback;
}

function validateSchemaValue(
  value: unknown,
  schema: unknown,
  rootSchema: Schema,
  path: string,
  errors: string[],
): void {
  if (!isObject(schema)) return;
  if (typeof schema.$ref === "string") {
    validateSchemaValue(value, schemaAt(rootSchema, schema.$ref), rootSchema, path, errors);
    return;
  }
  if (Array.isArray(schema.oneOf)) {
    const matches = schema.oneOf.filter((option) => {
      const optionErrors: string[] = [];
      validateSchemaValue(value, option, schemaRoot(option, rootSchema), path, optionErrors);
      return optionErrors.length === 0;
    });
    if (matches.length !== 1) addSchemaError(errors, path, `must match exactly one schema variant (matched ${matches.length})`);
    return;
  }
  if (schema.const !== undefined && value !== schema.const) addSchemaError(errors, path, `must equal ${JSON.stringify(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) addSchemaError(errors, path, `must be one of ${schema.enum.map((item) => JSON.stringify(item)).join(", ")}`);
  if (schema.type === "object") {
    if (!isObject(value)) {
      addSchemaError(errors, path, "must be an object");
      return;
    }
    const properties = isObject(schema.properties) ? schema.properties : {};
    for (const key of Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === "string") : []) {
      if (!(key in value)) addSchemaError(errors, `${path}.${key}`, "is required");
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in properties)) addSchemaError(errors, `${path}.${key}`, "is not allowed");
      }
    }
    for (const [key, propertySchema] of Object.entries(properties)) {
      if (key in value) validateSchemaValue(value[key], propertySchema, schemaRoot(propertySchema, rootSchema), `${path}.${key}`, errors);
    }
    return;
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) {
      addSchemaError(errors, path, "must be an array");
      return;
    }
    if (typeof schema.minItems === "number" && value.length < schema.minItems) addSchemaError(errors, path, `must have at least ${schema.minItems} item(s)`);
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) addSchemaError(errors, path, `must have at most ${schema.maxItems} item(s)`);
    if (schema.uniqueItems === true) {
      const seen = new Set<string>();
      for (const item of value) {
        const key = JSON.stringify(item);
        if (seen.has(key)) addSchemaError(errors, path, "must not contain duplicate items");
        seen.add(key);
      }
    }
    value.forEach((item, index) => validateSchemaValue(item, schema.items, schemaRoot(schema.items, rootSchema), `${path}[${index}]`, errors));
    return;
  }
  if (schema.type === "string") {
    if (typeof value !== "string") {
      addSchemaError(errors, path, "must be a string");
      return;
    }
    if (typeof schema.minLength === "number" && value.length < schema.minLength) addSchemaError(errors, path, `must be at least ${schema.minLength} character(s)`);
    if (typeof schema.pattern === "string" && !(new RegExp(schema.pattern).test(value))) addSchemaError(errors, path, `must match ${schema.pattern}`);
    return;
  }
  if (schema.type === "integer") {
    if (typeof value !== "number" || !Number.isInteger(value)) {
      addSchemaError(errors, path, "must be an integer");
      return;
    }
    if (typeof schema.minimum === "number" && value < schema.minimum) addSchemaError(errors, path, `must be >= ${schema.minimum}`);
    if (typeof schema.maximum === "number" && value > schema.maximum) addSchemaError(errors, path, `must be <= ${schema.maximum}`);
    return;
  }
  if (schema.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      addSchemaError(errors, path, "must be a number");
      return;
    }
    if (typeof schema.minimum === "number" && value < schema.minimum) addSchemaError(errors, path, `must be >= ${schema.minimum}`);
    if (typeof schema.maximum === "number" && value > schema.maximum) addSchemaError(errors, path, `must be <= ${schema.maximum}`);
    return;
  }
  if (schema.type === "null" && value !== null) addSchemaError(errors, path, "must be null");
  if (schema.type === "boolean" && typeof value !== "boolean") {
    addSchemaError(errors, path, "must be a boolean");
  }
}

export function collectionSchema(key: string, itemSchema: Schema): Schema {
  return {
    type: "object",
    required: [key],
    additionalProperties: false,
    properties: {
      $comment: { type: "string" },
      [key]: { type: "array", items: itemSchema },
    },
  };
}

export function allowComment(schema: Schema): Schema {
  return {
    ...schema,
    properties: {
      ...(isObject(schema.properties) ? schema.properties : {}),
      $comment: { type: "string" },
    },
  };
}

/** Every violation of `schema` by `value`, as "<json path> <message>" lines. */
export function schemaErrors(value: unknown, schema: Schema): string[] {
  const errors: string[] = [];
  validateSchemaValue(value, schema, schema, "$", errors);
  return errors;
}
