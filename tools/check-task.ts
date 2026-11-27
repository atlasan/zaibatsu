#!/usr/bin/env bun
// Run a work-queue item's acceptance commands from the repository root.
//
//   bun tools/check-task.ts <queue-id> [--dry-run] [--live]
//
// Items come from tasks/queue.json, then the live producers (--live), then the
// queue committed at HEAD, so an item this change completed (and the
// regenerated queue dropped) can still be checked. Exit codes: 0 all commands
// passed (or --dry-run), 1 a command failed, 2 unknown id. See DOCS/work-queue.md.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { homedir } from "node:os";
import { repoRoot } from "./ingest-lib.ts";
import { PRODUCERS, QUEUE_PATH, loadItems, suggestIds, type QueueItem, type WorkQueue } from "./task-lib.ts";

/** Items in the queue committed at HEAD, or [] outside a git checkout. */
function headItems(root: string): QueueItem[] {
  try {
    const text = execFileSync("git", ["-C", root, "show", `HEAD:${QUEUE_PATH}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return (JSON.parse(text) as WorkQueue).items;
  } catch { return []; }
}

export function findItem(id: string, options: { root?: string; live?: boolean } = {}): { item: QueueItem | null; from: string; ids: string[] } {
  const root = options.root ?? repoRoot;
  const current = loadItems(root, { live: options.live });
  const found = current.find((entry) => entry.id === id);
  const live = new Set(PRODUCERS.filter((producer) => producer.live).map((producer) => producer.type));
  if (found) return { item: found, from: live.has(found.type) ? "live producers" : QUEUE_PATH, ids: [] };
  const committed = headItems(root).find((entry) => entry.id === id);
  if (committed) return { item: committed, from: `HEAD:${QUEUE_PATH}`, ids: [] };
  return { item: null, from: "", ids: current.map((entry) => entry.id) };
}

export interface CommandResult { command: string; ok: boolean; code: number }
export type Runner = (command: string, root: string) => number;

/** Default runner: bash from the repository root, streaming output; adds ~/.local/go/bin to PATH when present. */
export const bashRunner: Runner = (command, root) => {
  const goBin = join(homedir(), ".local/go/bin");
  const PATH = existsSync(goBin) ? `${goBin}${delimiter}${process.env.PATH ?? ""}` : process.env.PATH;
  return spawnSync("bash", ["-c", command], { cwd: root, stdio: "inherit", env: { ...process.env, PATH } }).status ?? 1;
};

/** Run each distinct acceptance command in order; every command runs even after a failure. */
export function runAcceptance(item: QueueItem, root: string, run: Runner = bashRunner, log: (line: string) => void = console.log): CommandResult[] {
  const results: CommandResult[] = [];
  for (const command of [...new Set(item.acceptance)]) {
    log(`\n$ ${command}`);
    const code = run(command, root);
    results.push({ command, ok: code === 0, code });
  }
  return results;
}

export function main(argv: string[], root = repoRoot, run: Runner = bashRunner, out: (line: string) => void = console.log, err: (line: string) => void = console.error): number {
  const id = argv.find((arg) => !arg.startsWith("--"));
  if (!id) { err("usage: bun tools/check-task.ts <queue-id> [--dry-run] [--live]"); return 2; }
  const { item, from, ids } = findItem(id, { root, live: argv.includes("--live") });
  if (!item) {
    err(`unknown work-queue id ${id}${ids.length ? `; closest: ${suggestIds(id, ids).join(", ")}` : ""}`);
    if (!argv.includes("--live")) err("(live items such as review-candidate and fix-drift need --live)");
    return 2;
  }
  const commands = [...new Set(item.acceptance)];
  out(`${item.id} (${item.type}, from ${from}): ${item.title}`);
  if (argv.includes("--dry-run")) { for (const command of commands) out(command); return 0; }
  const results = runAcceptance(item, root, run, out);
  out(`\nsummary for ${item.id}:`);
  for (const result of results) out(`  ${result.ok ? "PASS" : "FAIL"}  ${result.command}${result.ok ? "" : ` (exit ${result.code})`}`);
  const failed = results.filter((result) => !result.ok).length;
  out(failed ? `${failed} of ${results.length} acceptance command(s) failed` : `all ${results.length} acceptance command(s) passed`);
  return failed ? 1 : 0;
}

if (import.meta.main) {
  try { process.exit(main(process.argv.slice(2))); }
  catch (error) { console.error(`error: ${(error as Error).message}`); process.exit(1); }
}
