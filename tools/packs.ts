#!/usr/bin/env bun
// Content-pack inspector (ADR-0028, DOCS/content-packs.md). Read-only; validate-spec already runs every pack check,
// so `check` is a convenience for agents, not a gate.
//
//   bun tools/packs.ts list [--json]       every pack: kind, name, dependencies, default mode, rules prefix, files
//   bun tools/packs.ts closure <id>        load order, then the v2 manifest paths the loaders verify for <id>
//   bun tools/packs.ts where <kind>/<id>   the pack and file (or extend patch) that declares a record
//   bun tools/packs.ts check               readPackRegistry plus every packErrors phase; exit 1 on any error
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PACK_COLLECTIONS, type Pack } from "../impl/ts/src/data/packs.ts";
import { repoRoot } from "./ingest-lib.ts";
import { COLLECTION_KIND, manifestEntries, packClosure, packContext, packErrors, readPackRegistry, type PackRegistry } from "./pack-lib.ts";
import { isObject } from "./schema-lib.ts";

const USAGE = "usage: bun tools/packs.ts list [--json] | closure <id> | where <kind>/<id> | check";
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (registry: PackRegistry): Pack[] => [...registry.packs.values()].sort((a, b) => compare(a.id, b.id));

/** One pack as `list --json` prints it. */
export interface PackSummary { id: string; kind: string; name: string; dependsOn: string[]; defaultMode: string | null; rulesPrefix: string | null; files: Record<string, string>; patches: number }
export function packSummaries(registry: PackRegistry): PackSummary[] {
  return sorted(registry).map((pack) => ({
    id: pack.id, kind: pack.kind, name: pack.name, dependsOn: pack.dependsOn, defaultMode: pack.defaultMode ?? null, rulesPrefix: pack.rules?.prefix ?? null,
    files: Object.fromEntries(PACK_COLLECTIONS.filter((collection) => pack.files[collection]).map((collection) => [collection, `spec/data/${pack.id}/${pack.files[collection]!.path}`])),
    patches: pack.patches?.length ?? 0,
  }));
}

/** Every declaration of a `<kind>/<id>` record: a file record (with its index) or an extend patch. */
export function whereRecord(root: string, registry: PackRegistry, key: string): string[] {
  const [kind, ...rest] = key.split("/");
  const id = rest.join("/");
  const found: string[] = [];
  for (const pack of sorted(registry)) {
    for (const collection of PACK_COLLECTIONS.filter((name) => COLLECTION_KIND[name] === kind && pack.files[name])) {
      const path = `spec/data/${pack.id}/${pack.files[collection]!.path}`;
      if (!existsSync(join(root, path))) continue;
      const content = JSON.parse(readFileSync(join(root, path), "utf8")) as unknown;
      const records = collection === "mode" ? [content] : isObject(content) && Array.isArray(content[collection]) ? content[collection] : [];
      records.forEach((record, index) => {
        if (isObject(record) && record.id === id) found.push(`${pack.id}: ${path} ${collection === "mode" ? "(mode file)" : `${collection}[${index}]`}`);
      });
    }
    (pack.patches ?? []).forEach((patch, index) => {
      if (COLLECTION_KIND[patch.collection] === kind && patch.id === id) found.push(`${pack.id}: spec/data/${pack.id}/pack.json patches[${index}] (${patch.op} of ${patch.collection} ${patch.target})`);
    });
  }
  return found;
}

export function main(argv: string[], root = repoRoot, out: (line: string) => void = console.log, err: (line: string) => void = console.error): number {
  const [command, ...rest] = argv;
  const registry = readPackRegistry(root);
  if (command === "list") {
    if (rest.includes("--json")) { out(JSON.stringify(packSummaries(registry), null, 2)); return 0; }
    for (const pack of packSummaries(registry)) {
      out(`${pack.id} (${pack.kind}) ${pack.name}`);
      out(`  depends on: ${pack.dependsOn.length ? pack.dependsOn.join(", ") : "-"}; default mode: ${pack.defaultMode ?? "-"}; rules prefix: ${pack.rulesPrefix ?? "-"}; patches: ${pack.patches}`);
      for (const [collection, path] of Object.entries(pack.files)) out(`  ${collection}: ${path}`);
    }
    for (const error of registry.errors) err(`error: ${error}`);
    return registry.errors.length ? 1 : 0;
  }
  if (command === "closure" && rest[0]) {
    const id = rest[0];
    if (!registry.packs.has(id)) { err(`unknown pack ${id}; packs: ${[...registry.packs.keys()].sort(compare).join(", ")}`); return 2; }
    let closure: Pack[];
    try { closure = packClosure(registry, id); } catch (error) { err(`error: ${(error as Error).message}`); return 1; }
    out(`load order: ${closure.map((pack) => pack.id).join(" -> ")}`);
    const entry = manifestEntries(root, registry, 2).find((candidate) => candidate.pack === id);
    if (!entry) { err(`no v2 manifest entry for ${id}: a file its closure lists is missing (bun tools/validate-spec.ts reports which)`); return 1; }
    out(`manifest entry (v2, verified by the loaders): ${entry.files.length} files`);
    for (const file of entry.files) out(`  ${file.path}`);
    return 0;
  }
  if (command === "where" && rest[0]) {
    if (!/^[a-z-]+\/[a-z0-9-]+$/.test(rest[0])) { err(`where needs <kind>/<id> (kinds: ${[...new Set(Object.values(COLLECTION_KIND))].sort(compare).join(", ")})`); return 2; }
    const found = whereRecord(root, registry, rest[0]);
    if (!found.length) { err(`no pack declares ${rest[0]}`); return 1; }
    for (const line of found) out(line);
    return 0;
  }
  if (command === "check") {
    const ctx = packContext(root);
    const errors = [...registry.errors, ...packErrors(root, registry, ctx, "structure"), ...packErrors(root, registry, ctx, "records"), ...packErrors(root, registry, ctx, "materialization")];
    for (const error of errors) err(`error: ${error}`);
    out(errors.length ? `${errors.length} pack error(s)` : `${registry.packs.size} packs, no pack errors`);
    return errors.length ? 1 : 0;
  }
  err(USAGE);
  return 2;
}

if (import.meta.main) {
  try { process.exit(main(process.argv.slice(2))); }
  catch (error) { console.error(`error: ${(error as Error).message}`); process.exit(1); }
}
