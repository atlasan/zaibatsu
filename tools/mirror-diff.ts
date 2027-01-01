#!/usr/bin/env bun
// Differential parity harness. Builds impl/go/cmd/mirror-play, runs it and impl/ts/src/mirror-play.ts on the same
// matrix of profiles, seeds and player counts, and compares their canonical NDJSON streams line by line. On the first
// diverging step it prints the JSON paths that differ and a command that reproduces the run, and exits 1. See
// DOCS/parity.md ("Differential parity harness").
//
//   bun tools/mirror-diff.ts                          default matrix (what the verify recipe runs)
//   bun tools/mirror-diff.ts --seeds 1-50 --players 2,4 --steps 600
//   bun tools/mirror-diff.ts --regression --seeds 7   one profile only
//   bun tools/mirror-diff.ts --official --goal --seeds 1 --players 2 --steps 1200 --expect-winner
//                                                     an official match played to a winner (ADR-0044)
//   bun tools/mirror-diff.ts --official --pack shadowraiders --mode total-war --goal --seeds 2 --players 2
//                                                     --goal prefers moves that take control or finish a mission
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { repoRoot } from "./ingest-lib.ts";
import { resolveProgram } from "./verify.ts";

export interface Profile { name: string; args: string[] }
export interface Run { profile: Profile; seed: number; players: number; steps: number }
export interface PathDiff { path: string; go: unknown; ts: unknown }
export interface Divergence { step: number; line: number; diffs: PathDiff[] }

/** The default matrix: official-pack source profile and the frozen regression corpus. */
export const DEFAULT_PROFILES: Profile[] = [
  { name: "source", args: [] },
  { name: "regression", args: ["--regression"] },
];

/** Strict official construction with the printed starting-player roll; opt-in, not in the default matrix. */
export const OFFICIAL_PROFILE: Profile = { name: "official", args: ["--official"] };

/** The winner recorded in a stream's last state, or null when the run ended without one. */
export function streamWinner(stream: string): string | null {
  const last = stream.trimEnd().split("\n").at(-1);
  if (!last) return null;
  const record: unknown = JSON.parse(last);
  const state = isObject(record) ? record.state : undefined;
  return isObject(state) && typeof state.winnerId === "string" && state.winnerId !== "" ? state.winnerId : null;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const key = (path: string, k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}[${JSON.stringify(k)}]`);

/** Every leaf path at which two JSON values differ, depth first in sorted key order. */
export function jsonPathDiff(go: unknown, ts: unknown, path = "$", out: PathDiff[] = []): PathDiff[] {
  if (Array.isArray(go) && Array.isArray(ts)) {
    for (let i = 0; i < Math.max(go.length, ts.length); i++) {
      if (i >= go.length || i >= ts.length) out.push({ path: `${path}[${i}]`, go: go[i], ts: ts[i] });
      else jsonPathDiff(go[i], ts[i], `${path}[${i}]`, out);
    }
  } else if (isObject(go) && isObject(ts)) {
    for (const k of [...new Set([...Object.keys(go), ...Object.keys(ts)])].sort()) {
      if (!(k in go) || !(k in ts)) out.push({ path: key(path, k), go: go[k], ts: ts[k] });
      else jsonPathDiff(go[k], ts[k], key(path, k), out);
    }
  } else if (JSON.stringify(go) !== JSON.stringify(ts)) {
    out.push({ path, go, ts });
  }
  return out;
}

const parse = (line: string | undefined): unknown => {
  if (line === undefined) return undefined;
  try { return JSON.parse(line); } catch { return { unparsable: line }; }
};

/** The first line at which two NDJSON streams differ, or null when they are byte-identical. */
export function firstDivergence(goOut: string, tsOut: string): Divergence | null {
  const goLines = goOut.trimEnd().split("\n"), tsLines = tsOut.trimEnd().split("\n");
  for (let i = 0; i < Math.max(goLines.length, tsLines.length); i++) {
    if (goLines[i] === tsLines[i]) continue;
    const go = parse(goLines[i]), ts = parse(tsLines[i]);
    const step = (isObject(go) && typeof go.step === "number" ? go.step : isObject(ts) && typeof ts.step === "number" ? ts.step : i);
    const diffs = jsonPathDiff(go, ts);
    return { step, line: i + 1, diffs: diffs.length ? diffs : [{ path: "$", go: goLines[i], ts: tsLines[i] }] };
  }
  return null;
}

/** Parses "1-4,9" into [1,2,3,4,9]. */
export function parseList(spec: string): number[] {
  return spec.split(",").filter(Boolean).flatMap((part) => {
    const [a, b] = part.split("-").map(Number);
    if (!Number.isInteger(a) || (b !== undefined && !Number.isInteger(b))) throw new Error(`bad list "${spec}"`);
    return b === undefined ? [a!] : Array.from({ length: b - a! + 1 }, (_, i) => a! + i);
  });
}

const runArgs = (run: Run) => [...run.profile.args, "--seed", String(run.seed), "--players", String(run.players), "--steps", String(run.steps)];
const show = (v: unknown) => { const text = v === undefined ? "(absent)" : JSON.stringify(v); return text.length > 160 ? `${text.slice(0, 157)}...` : text; };

async function capture(cmd: string[], cwd: string): Promise<string> {
  const proc = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`${cmd.join(" ")} exited ${code}: ${err.trim()}`);
  return out;
}

export async function main(argv: string[], root = repoRoot): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      seeds: { type: "string", default: "1-8" },
      players: { type: "string", default: "2,3,4" },
      steps: { type: "string", default: "300" },
      regression: { type: "boolean", default: false },
      source: { type: "boolean", default: false },
      official: { type: "boolean", default: false },
      goal: { type: "boolean", default: false },
      "expect-winner": { type: "boolean", default: false },
      mode: { type: "string" },
      pack: { type: "string" },
      jobs: { type: "string", default: "8" },
    },
  });
  const custom = [...(values.pack ? ["--pack", values.pack] : []), ...(values.mode ? ["--mode", values.mode] : []), ...(values.goal ? ["--goal"] : [])];
  let profiles = DEFAULT_PROFILES.map((p) => ({ ...p, args: [...p.args, ...custom] }));
  if (values.regression || values.source) profiles = profiles.filter((p) => (p.name === "regression" ? values.regression : values.source));
  if (values.official) profiles = [...(values.regression || values.source ? profiles : []), { ...OFFICIAL_PROFILE, args: [...OFFICIAL_PROFILE.args, ...custom] }];
  const runs: Run[] = profiles.flatMap((profile) => parseList(values.seeds!).flatMap((seed) =>
    parseList(values.players!).map((players) => ({ profile, seed, players, steps: Number(values.steps) }))));

  const goDir = join(root, "impl", "go"), tsDir = join(root, "impl", "ts");
  const binDir = mkdtempSync(join(tmpdir(), "mirror-diff-"));
  const bin = join(binDir, process.platform === "win32" ? "mirror-play.exe" : "mirror-play");
  const started = performance.now();
  try {
    await capture([resolveProgram("go", root), "build", "-o", bin, "./cmd/mirror-play"], goDir);
    const results: { run: Run; divergence: Divergence | null; steps: number; winner: string | null }[] = [];
    let next = 0;
    const worker = async () => {
      while (next < runs.length) {
        const run = runs[next++]!;
        const [goOut, tsOut] = await Promise.all([
          capture([bin, ...runArgs(run)], goDir),
          capture([process.execPath, "src/mirror-play.ts", ...runArgs(run)], tsDir),
        ]);
        results.push({ run, divergence: firstDivergence(goOut, tsOut), steps: goOut.trimEnd().split("\n").length - 1, winner: streamWinner(goOut) });
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Number(values.jobs)) }, worker));

    const order = (r: Run) => runs.indexOf(r);
    const diverged = results.filter((r) => r.divergence).sort((a, b) => order(a.run) - order(b.run));
    const totalSteps = results.reduce((sum, r) => sum + r.steps, 0);
    for (const { run, divergence } of diverged) {
      const d = divergence!;
      console.log(`DIVERGENCE ${run.profile.name} seed=${run.seed} players=${run.players}: first at step ${d.step} (line ${d.line}), ${d.diffs.length} path(s)`);
      for (const diff of d.diffs.slice(0, 20)) console.log(`  ${diff.path}\n    go: ${show(diff.go)}\n    ts: ${show(diff.ts)}`);
      if (d.diffs.length > 20) console.log(`  ... ${d.diffs.length - 20} more`);
      const args = runArgs({ ...run, steps: d.step }).join(" ");
      console.log(`  reproduce: (cd impl/go && go run ./cmd/mirror-play ${args}) vs (cd impl/ts && bun src/mirror-play.ts ${args})`);
    }
    const summary = `${runs.length} runs, ${totalSteps} steps, ${((performance.now() - started) / 1000).toFixed(1)}s`;
    console.log(diverged.length ? `mirror-diff: ${diverged.length} of ${summary} diverged` : `mirror-diff: Go and TS agree on all ${summary}`);
    const unwon = values["expect-winner"] ? results.filter((r) => !r.winner).sort((a, b) => order(a.run) - order(b.run)) : [];
    for (const { run, steps } of unwon) console.log(`NO WINNER ${run.profile.name} seed=${run.seed} players=${run.players} after ${steps} steps`);
    if (values["expect-winner"] && !unwon.length) console.log(`mirror-diff: every run reached a winner (${results.map((r) => `seed=${r.run.seed}/p${r.run.players}:${r.winner}@${r.steps}`).join(", ")})`);
    return diverged.length || unwon.length ? 1 : 0;
  } catch (error) {
    console.error(`mirror-diff: ${(error as Error).message}`);
    return 2;
  } finally {
    rmSync(binDir, { recursive: true, force: true });
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
