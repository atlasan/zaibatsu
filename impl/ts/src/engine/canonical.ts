// Canonical JSON is the differential-parity encoding: the snapshot projection
// re-emitted with every object's keys sorted, compact separators and
// JSON.stringify string escaping. Arrays keep their engine order (that order is
// game state). Mirrors impl/go/internal/engine/canonical.go byte for byte. See
// DOCS/parity.md ("Differential parity harness") and DOCS/domain-model.md.

import type { GameState } from "../domain/types.ts";
import { snapshot } from "./snapshot.ts";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function isEmpty(v: Json | undefined): boolean {
  if (v === undefined || v === null || v === "" || v === 0 || v === false) return true;
  if (Array.isArray(v)) return v.length === 0;
  return typeof v === "object" && Object.keys(v).length === 0;
}

function normalize(v: Json, dropEmpty: boolean): Json {
  if (Array.isArray(v)) return v.map((child) => normalize(child, dropEmpty));
  if (v !== null && typeof v === "object") {
    const out: { [key: string]: Json } = {};
    for (const key of Object.keys(v)) {
      const child = v[key];
      if (child === undefined) continue;
      const n = normalize(child, dropEmpty);
      if (dropEmpty && isEmpty(n)) continue;
      out[key] = n;
    }
    return out;
  }
  return v;
}

// Byte-order comparison of UTF-8 encodings, matching Go's sort.Strings. (JS
// objects list integer-like keys first, so key order is never left to them.)
const utf8 = new TextEncoder();
function compareKeys(a: string, b: string): number {
  const x = utf8.encode(a), y = utf8.encode(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return x.length - y.length;
}

function write(v: Json): string {
  if (Array.isArray(v)) return `[${v.map(write).join(",")}]`;
  if (v !== null && typeof v === "object") {
    return `{${Object.keys(v).sort(compareKeys).map((k) => `${JSON.stringify(k)}:${write(v[k]!)}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/** Canonical JSON of a JSON-compatible value. dropEmpty removes object members
 * whose normalized value is "", 0, false, null, [] or {} (the action encoding). */
export function canonicalJson(value: unknown, dropEmpty = false): string {
  return write(normalize(JSON.parse(JSON.stringify(value)) as Json, dropEmpty));
}

/** Canonical JSON of the game state's snapshot. */
export function canonicalState(s: GameState): string {
  return canonicalJson(JSON.parse(snapshot(s)));
}
