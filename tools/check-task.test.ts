import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { main, type Runner } from "./check-task.ts";
import { repoRoot } from "./ingest-lib.ts";
import { addVision, makeFixture, write } from "./task-fixture.ts";
import type { QueueItem } from "./task-lib.ts";

const item = (id: string, acceptance: string[]): QueueItem => ({
  id, type: "review-component", title: `Fixture ${id}`, game: "speedrunners", priority: 90, status: "open", refs: {}, sources: [], tasks: [], blockedBy: [],
  touches: ["tasks/queue.json"], lane: id, acceptance, guide: "DOCS/work-queue.md#review-component",
});

let root: string;
let out: string[];
let err: string[];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "zaibatsu-check-task-"));
  write(root, "tasks/queue.json", { queueVersion: 1, generatedBy: "tools/work-queue.ts", inputs: [], counts: { byType: {}, byGame: {}, byStatus: {} }, items: [
    item("review-component:passing", ["true", "true", "echo checked"]),
    item("review-component:failing", ["true", "false", "true"]),
  ] });
  out = []; err = [];
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const check = (argv: string[], run?: Runner) => main(argv, root, run, (line) => out.push(line), (line) => err.push(line));

test("dry run prints the distinct commands and runs nothing", () => {
  let calls = 0;
  expect(check(["review-component:passing", "--dry-run"], () => { calls += 1; return 0; })).toBe(0);
  expect(calls).toBe(0);
  expect(out.slice(1)).toEqual(["true", "echo checked"]);
});

test("passing commands run once each through bash and exit 0", () => {
  expect(check(["review-component:passing"])).toBe(0);
  expect(out.filter((line) => /^\s+(PASS|FAIL)/.test(line))).toEqual(["  PASS  true", "  PASS  echo checked"]);
  expect(out.at(-1)).toBe("all 2 acceptance command(s) passed");
});

test("a failing command fails the item but later commands still run", () => {
  const ran: string[] = [];
  expect(check(["review-component:failing"], (command) => { ran.push(command); return command === "false" ? 1 : 0; })).toBe(1);
  expect(ran).toEqual(["true", "false"]);
  expect(check(["review-component:failing"])).toBe(1);
  expect(out).toContain("  FAIL  false (exit 1)");
  expect(out.at(-1)).toBe("1 of 2 acceptance command(s) failed");
});

test("an unknown id exits 2 with the closest ids", () => {
  expect(check(["review-component:pasing"])).toBe(2);
  expect(err[0]).toBe("unknown work-queue id review-component:pasing; closest: review-component:passing, review-component:failing");
  expect(check([])).toBe(2);
});

test("live items resolve only with --live", () => {
  rmSync(root, { recursive: true, force: true });
  root = makeFixture("zaibatsu-check-live-");
  addVision(root);
  const id = "review-candidate:sp-en-blocks-a4-p01-c04";
  expect(check([id, "--dry-run"])).toBe(2);
  expect(check([id, "--dry-run", "--live"])).toBe(0);
  expect(out.at(-1)).toBe("bun tools/work-queue.ts --check");
  expect(out.find((line) => line.startsWith(id))).toContain("from live producers");
});

test("the CLI exits 2 for an unknown id in the repository", () => {
  const result = spawnSync("bun", ["tools/check-task.ts", "no-such:item", "--dry-run"], { cwd: repoRoot, encoding: "utf8" });
  expect(result.status).toBe(2);
  expect(result.stderr).toContain("unknown work-queue id no-such:item");
});
