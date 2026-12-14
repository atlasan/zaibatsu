#!/usr/bin/env bun
// Fails when gofmt would change any Go file. `gofmt -l` prints the files it would rewrite but exits 0, and recipe
// steps cannot use shell syntax, so this wrapper turns that output into an exit code.
//
//   bun tools/check-gofmt.ts            check impl/go
//   bun tools/check-gofmt.ts <dir> ...  check other directories
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { repoRoot } from "./ingest-lib.ts";

/** gofmt on PATH, else next to the ~/.local/go toolchain that tools/verify.ts also falls back to. */
export function findGofmt(which: (name: string) => string | null = Bun.which): string | null {
  const onPath = which("gofmt");
  if (onPath) return onPath;
  const local = join(homedir(), ".local", "go", "bin", process.platform === "win32" ? "gofmt.exe" : "gofmt");
  return existsSync(local) ? local : null;
}

/** Files gofmt would rewrite under `dirs`; throws when gofmt cannot run or reports a syntax error. */
export async function unformattedGoFiles(dirs: readonly string[], gofmt: string): Promise<string[]> {
  const proc = Bun.spawn([gofmt, "-l", ...dirs], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0 || err.trim()) throw new Error(`gofmt failed (exit ${code}): ${err.trim()}`);
  return out.split(/\r?\n/).filter(Boolean);
}

export async function main(argv: string[], root = repoRoot): Promise<number> {
  const gofmt = findGofmt();
  if (!gofmt) { console.error("gofmt not found on PATH or in ~/.local/go/bin"); return 127; }
  const dirs = argv.length ? argv : [join(root, "impl", "go")];
  try {
    const files = await unformattedGoFiles(dirs, gofmt);
    if (files.length) { console.error(`gofmt would change ${files.length} file(s); run gofmt -w on:\n  ${files.join("\n  ")}`); return 1; }
  } catch (error) { console.error((error as Error).message); return 1; }
  console.log("gofmt: all Go files are formatted");
  return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
