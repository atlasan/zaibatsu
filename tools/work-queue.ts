#!/usr/bin/env bun
// Agent work queue CLI. See DOCS/work-queue.md.
//
//   bun tools/work-queue.ts                       regenerate tasks/queue.json
//   bun tools/work-queue.ts --check               fail if tasks/queue.json is stale or schema-invalid
//   bun tools/work-queue.ts list [--type t] [--game g] [--status s] [--live] [--json]
//   bun tools/work-queue.ts show <id> [--live]
//   bun tools/work-queue.ts next [--type t] [--game g] [--busy lane,...] [--live] [--json]
//
// --live adds items from git-ignored vision candidates (review-candidate,
// fix-drift); they are never written to tasks/queue.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { repoRoot } from "./ingest-lib.ts";
import { packIds } from "./pack-lib.ts";
import { schemaErrors, type Schema } from "./schema-lib.ts";
import {
  PRODUCERS, QUEUE_PATH, QUEUE_SCHEMA_PATH, buildQueue, filterItems, loadItems, missingGuides, nextItem, serializeQueue, suggestIds,
  type QueueItem, type WorkQueue,
} from "./task-lib.ts";

/** Problems with the tracked queue file: schema violations, games that are not packs, staleness and missing guide anchors. */
export function checkQueue(root = repoRoot): string[] {
  const path = join(root, QUEUE_PATH);
  if (!existsSync(path)) return [`${QUEUE_PATH} is missing; run bun tools/work-queue.ts`];
  const text = readFileSync(path, "utf8");
  let current: WorkQueue;
  try { current = JSON.parse(text) as WorkQueue; } catch (error) { return [`${QUEUE_PATH} cannot be parsed: ${(error as Error).message}`]; }
  const schema = JSON.parse(readFileSync(join(root, QUEUE_SCHEMA_PATH), "utf8")) as Schema;
  const problems = schemaErrors(current, schema).map((message) => `${QUEUE_PATH}: ${message}`);
  // The schema only constrains the shape of `game` (T-DATA-032); the open set is the content packs.
  const games = packIds(root);
  for (const [index, entry] of (Array.isArray(current.items) ? current.items : []).entries()) {
    if (typeof entry?.game === "string" && !games.has(entry.game)) problems.push(`${QUEUE_PATH}: $.items[${index}] (${String(entry.id)}) has game ${entry.game}, which is not a content pack; every game is a spec/data/<pack>/ directory with a pack.json`);
  }
  const fresh = buildQueue(root);
  if (serializeQueue(fresh) !== text) {
    const before = new Map((current.inputs ?? []).map((input) => [input.path, input.sha256]));
    const changed = fresh.inputs.filter((input) => before.get(input.path) !== input.sha256).map((input) => input.path);
    const dropped = [...before.keys()].filter((path) => !fresh.inputs.some((input) => input.path === path));
    const detail = [...changed.map((path) => `${before.has(path) ? "changed" : "now reads"} ${path}`), ...dropped.map((path) => `no longer read ${path}`)];
    problems.push(`${QUEUE_PATH} is stale${detail.length ? ` (${detail.join("; ")})` : " (generator output differs)"}; run bun tools/work-queue.ts`);
  }
  for (const guide of missingGuides(root)) problems.push(`guide anchor ${guide} is missing`);
  return problems;
}

export function writeQueue(root = repoRoot): WorkQueue {
  const queue = buildQueue(root);
  mkdirSync(dirname(join(root, QUEUE_PATH)), { recursive: true });
  writeFileSync(join(root, QUEUE_PATH), serializeQueue(queue));
  return queue;
}

const describeCounts = (queue: WorkQueue): string =>
  [["type", queue.counts.byType], ["game", queue.counts.byGame], ["status", queue.counts.byStatus]]
    .map(([label, counts]) => `  by ${label as string}: ${Object.entries(counts as Record<string, number>).map(([key, value]) => `${key} ${value}`).join(", ")}`).join("\n");

export const formatItem = (entry: QueueItem): string =>
  `${entry.id}  [${entry.status}] p${entry.priority} ${entry.game} lane=${entry.lane}${entry.blockedBy.length ? ` blockedBy=${entry.blockedBy.join(",")}` : ""}\n    ${entry.title}`;

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

const STATUSES = ["open", "blocked"];

/** Reject filter values no item can ever have, so a typo is not reported as an empty or blocked queue. */
function filterProblems(filter: { type?: string; status?: string }): string[] {
  const types = PRODUCERS.map((producer) => producer.type);
  const problems: string[] = [];
  if (filter.type !== undefined && !types.includes(filter.type)) problems.push(`unknown --type ${filter.type}; valid types: ${types.join(", ")}`);
  if (filter.status !== undefined && !STATUSES.includes(filter.status)) problems.push(`unknown --status ${filter.status}; valid statuses: ${STATUSES.join(", ")}`);
  return problems;
}

export function main(argv: string[], root = repoRoot, out: (line: string) => void = console.log, err: (line: string) => void = console.error): number {
  const [command, ...rest] = argv;
  const live = rest.includes("--live");
  const json = rest.includes("--json");
  const filter = { type: option(rest, "--type"), game: option(rest, "--game"), status: option(rest, "--status") };
  if (command === "list" || command === "next") {
    const problems = filterProblems(filter);
    for (const problem of problems) err(`error: ${problem}`);
    if (problems.length) return 2;
  }
  const warnGame = (items: QueueItem[]): void => {
    if (filter.game !== undefined && !items.some((entry) => entry.game === filter.game)) {
      err(`warning: no item has --game ${filter.game}; games in the queue: ${[...new Set(items.map((entry) => entry.game))].sort().join(", ")}`);
    }
  };
  if (command === undefined || command === "--check") {
    if (command === "--check") {
      const problems = checkQueue(root);
      for (const problem of problems) err(`error: ${problem}`);
      if (problems.length) return 1;
      out(`${QUEUE_PATH} is current`);
      return 0;
    }
    const queue = writeQueue(root);
    out(`wrote ${QUEUE_PATH}: ${queue.items.length} items\n${describeCounts(queue)}`);
    return 0;
  }
  if (command === "list") {
    const all = loadItems(root, { live });
    warnGame(all);
    const items = filterItems(all, filter);
    if (json) out(JSON.stringify(items, null, 2));
    else { for (const entry of items) out(formatItem(entry)); out(`${items.length} item(s)`); }
    return 0;
  }
  if (command === "show") {
    const id = rest.find((arg) => !arg.startsWith("--"));
    const items = loadItems(root, { live });
    const found = items.find((entry) => entry.id === id);
    if (!id || !found) {
      err(`unknown work-queue id ${id ?? "(none)"}${id ? `; did you mean: ${suggestIds(id, items.map((entry) => entry.id)).join(", ")}` : ""}`);
      return 2;
    }
    out(JSON.stringify(found, null, 2));
    return 0;
  }
  if (command === "next") {
    const busy = option(rest, "--busy")?.split(",").map((lane) => lane.trim()).filter(Boolean);
    const all = loadItems(root, { live });
    warnGame(all);
    const found = nextItem(all, { ...filter, busy });
    if (!found) { err("no open item matches (all remaining items are blocked, filtered out or in busy lanes)"); return 1; }
    out(json ? JSON.stringify(found, null, 2) : `${formatItem(found)}\n    guide: ${found.guide}\n    check: bun tools/check-task.ts ${found.id}`);
    return 0;
  }
  err("usage: bun tools/work-queue.ts [--check] | list [--type t] [--game g] [--status s] [--live] [--json] | show <id> [--live] | next [--type t] [--game g] [--busy lane,...] [--live] [--json]");
  return 2;
}

if (import.meta.main) {
  try { process.exit(main(process.argv.slice(2))); }
  catch (error) { console.error(`error: ${(error as Error).message}`); process.exit(1); }
}
