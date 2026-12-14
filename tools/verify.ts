#!/usr/bin/env bun
// Runs the local verification recipe, .github/localonly_workflows/verify.yml, on any OS. The recipe is the only
// list of checks: every `run` step is named `<group>: <description>` and this runner selects steps by group, so the
// Windows wrappers, setup scripts and agents all run the same commands. See MEMORIES/local-verification.md.
//
//   bun tools/verify.ts                     every group except install (python, docs, engines, types, generated, browser)
//   bun tools/verify.ts docs engines        only those groups, in recipe order
//   bun tools/verify.ts quick               alias: python engines types (what setup runs)
//   bun tools/verify.ts --list              print the groups and steps without running them
//   bun tools/verify.ts --keep-going        run every selected step and report all failures (default: stop at the first)
//   bun tools/verify.ts --install-hook      opt in to a git pre-commit hook that runs `docs types lint`
//   bun tools/verify.ts --uninstall-hook    remove that hook (only if this tool wrote it)
//
// `python` resolves to the repository .venv when it exists, and `go` to ~/.local/go/bin/go when go is not on PATH.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { repoRoot } from "./ingest-lib.ts";

export const RECIPE = ".github/localonly_workflows/verify.yml";
export const GROUPS = ["install", "python", "docs", "engines", "types", "lint", "generated", "browser"] as const;
export type Group = (typeof GROUPS)[number];
export const ALIASES: Record<string, readonly Group[]> = {
  all: GROUPS.filter((group) => group !== "install"),
  quick: ["python", "engines", "types"],
};

export interface RecipeStep { group: Group; title: string; run: string; cwd: string }

const USAGE = `usage: bun tools/verify.ts [--list] [--keep-going] [--install-hook | --uninstall-hook] [group|alias ...]\n  groups: ${GROUPS.join(", ")}\n  aliases: ${Object.entries(ALIASES).map(([name, groups]) => `${name} = ${groups.join(" ")}`).join("; ")}`;

const unquote = (value: string): string => {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && (trimmed[0] === "'" || trimmed[0] === '"') && trimmed.at(-1) === trimmed[0]) return trimmed.slice(1, -1);
  return trimmed;
};

/** The named `run` steps of the recipe's single job, in order. Unnamed `uses` steps are toolchain setup and skipped. */
export function parseRecipe(text: string): RecipeStep[] {
  const steps: RecipeStep[] = [];
  const errors: string[] = [];
  let inSteps = false;
  let current: Record<string, string> | null = null;
  const flush = () => {
    if (!current || current.uses !== undefined) { current = null; return; }
    const { name = "", run = "" } = current;
    const match = /^([a-z]+):\s*(.+)$/.exec(name);
    if (!run) errors.push(`step "${name}" has no run command`);
    else if (!match) errors.push(`step running "${run}" needs a name "<group>: <description>"`);
    else if (!(GROUPS as readonly string[]).includes(match[1]!)) errors.push(`step "${name}" uses unknown group "${match[1]}" (known: ${GROUPS.join(", ")})`);
    else if (/[|&;<>$`"']/.test(run)) errors.push(`step "${name}" must be a plain command without shell syntax: ${run}`);
    else steps.push({ group: match[1] as Group, title: match[2]!, run, cwd: current["working-directory"] ?? "." });
    current = null;
  };
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*#/.test(line) || !line.trim()) continue;
    if (/^\s*steps:\s*$/.test(line)) { inSteps = true; continue; }
    if (!inSteps) continue;
    const item = /^\s*-\s+([\w-]+):\s*(.*)$/.exec(line);
    const field = /^\s+([\w-]+):\s*(.*)$/.exec(line);
    if (item) { flush(); current = { [item[1]!]: unquote(item[2]!) }; }
    else if (field && current) current[field[1]!] = unquote(field[2]!);
  }
  flush();
  if (errors.length) throw new Error(`${RECIPE}:\n  ${errors.join("\n  ")}`);
  return steps;
}

/** Expands group names and aliases; an empty selection means `all`. Throws on an unknown name. */
export function selectGroups(names: readonly string[]): Set<Group> {
  const selected = new Set<Group>();
  for (const name of names.length ? names : ["all"]) {
    if (ALIASES[name]) ALIASES[name]!.forEach((group) => selected.add(group));
    else if ((GROUPS as readonly string[]).includes(name)) selected.add(name as Group);
    else throw new Error(`unknown group "${name}"\n${USAGE}`);
  }
  return selected;
}

/** Local executable for a recipe program: the repository venv for python, ~/.local/go for a missing go. */
export function resolveProgram(program: string, root: string, which: (name: string) => string | null = Bun.which): string {
  if (program === "python") {
    for (const candidate of [join(root, ".venv", "bin", "python"), join(root, ".venv", "Scripts", "python.exe")]) if (existsSync(candidate)) return candidate;
    return which("python") ?? which("python3") ?? "python";
  }
  if (program === "go" && !which("go")) {
    const local = join(homedir(), ".local", "go", "bin", process.platform === "win32" ? "go.exe" : "go");
    if (existsSync(local)) return local;
  }
  return program;
}

export const HOOK_MARKER = "# zaibatsu-verify-hook (written by bun tools/verify.ts --install-hook)";
export const HOOK_GROUPS = ["docs", "types", "lint"] as const;

/** Path of the pre-commit hook for the git repository at `root`, honouring worktrees and core.hooksPath. */
export function hookPath(root: string): string {
  const proc = Bun.spawnSync(["git", "rev-parse", "--git-path", "hooks/pre-commit"], { cwd: root });
  if (proc.exitCode !== 0) throw new Error(`not a git repository: ${root}`);
  const path = proc.stdout.toString().trim();
  return isAbsolute(path) ? path : join(root, path);
}

const hookScript = `#!/bin/sh\n${HOOK_MARKER}\n# Opt-in; remove with: bun tools/verify.ts --uninstall-hook. Skip once with: git commit --no-verify\ncd "$(git rev-parse --show-toplevel)" || exit 1\nexec bun tools/verify.ts ${HOOK_GROUPS.join(" ")}\n`;

/** Writes the pre-commit hook; refuses to replace a hook this tool did not write. Returns the hook path. */
export function installHook(root: string): string {
  const path = hookPath(root);
  if (existsSync(path) && !readFileSync(path, "utf8").includes(HOOK_MARKER)) throw new Error(`${path} already exists and was not written by this tool; leaving it alone`);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, hookScript);
  chmodSync(path, 0o755);
  return path;
}

/** Removes the pre-commit hook if this tool wrote it. Returns false when there was no hook; throws on a foreign one. */
export function uninstallHook(root: string): boolean {
  const path = hookPath(root);
  if (!existsSync(path)) return false;
  if (!readFileSync(path, "utf8").includes(HOOK_MARKER)) throw new Error(`${path} was not written by this tool; leaving it alone`);
  rmSync(path);
  return true;
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;
const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: string) => (text: string): string => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
const bold = paint("1"), dim = paint("2"), green = paint("32"), red = paint("31");

export async function main(argv: string[], root = repoRoot): Promise<number> {
  const flags = new Set(argv.filter((arg) => arg.startsWith("-")));
  const unknownFlag = [...flags].find((flag) => !["--list", "--keep-going", "--install-hook", "--uninstall-hook", "-h", "--help"].includes(flag));
  if (flags.has("-h") || flags.has("--help") || unknownFlag) { (unknownFlag ? console.error : console.log)(USAGE); return unknownFlag ? 2 : 0; }
  if (flags.has("--install-hook") || flags.has("--uninstall-hook")) {
    try {
      if (flags.has("--install-hook")) console.log(`pre-commit hook installed at ${installHook(root)}\nit runs: bun tools/verify.ts ${HOOK_GROUPS.join(" ")}`);
      else console.log(uninstallHook(root) ? "pre-commit hook removed" : "no pre-commit hook to remove");
      return 0;
    } catch (error) { console.error((error as Error).message); return 1; }
  }
  let steps: RecipeStep[];
  let groups: Set<Group>;
  try {
    steps = parseRecipe(readFileSync(join(root, RECIPE), "utf8"));
    groups = selectGroups(argv.filter((arg) => !arg.startsWith("-")));
  } catch (error) { console.error((error as Error).message); return 2; }
  const selected = steps.filter((step) => groups.has(step.group));

  if (flags.has("--list")) {
    for (const group of GROUPS) {
      const inGroup = steps.filter((step) => step.group === group);
      console.log(`${groups.has(group) ? "*" : " "} ${group}`);
      for (const step of inGroup) console.log(`    ${step.title}  (${step.cwd === "." ? "" : `${step.cwd}$ `}${step.run})`);
    }
    console.log("\n* = selected by these arguments");
    return 0;
  }

  const results: { step: RecipeStep; code: number; ms: number }[] = [];
  const started = performance.now();
  for (const step of selected) {
    const [program, ...args] = step.run.split(/\s+/);
    console.log(`\n${bold(`▶ ${step.group}: ${step.title}`)}  ${dim(`${step.cwd === "." ? "" : `${step.cwd}$ `}${step.run}`)}`);
    const t0 = performance.now();
    let code: number;
    try {
      const proc = Bun.spawn([resolveProgram(program!, root), ...args], { cwd: join(root, step.cwd), stdio: ["inherit", "inherit", "inherit"] });
      code = await proc.exited;
    } catch (error) {
      console.error(`could not start ${program}: ${(error as Error).message}`);
      code = 127;
    }
    results.push({ step, code, ms: performance.now() - t0 });
    if (code !== 0 && !flags.has("--keep-going")) break;
  }

  const failed = results.filter((result) => result.code !== 0);
  const skipped = selected.length - results.length;
  console.log(`\n${bold("verify summary")} (${seconds(performance.now() - started)})`);
  for (const { step, code, ms } of results) console.log(`  ${code === 0 ? green("ok  ") : red("FAIL")} ${seconds(ms).padStart(6)}  ${step.group}: ${step.title}${code === 0 ? "" : ` (exit ${code})`}`);
  if (skipped) console.log(`  ${skipped} step(s) not run after the first failure; pass --keep-going to run them`);
  if (!selected.length) console.log("  no steps selected");
  console.log(failed.length ? red(`${failed.length} failed`) : green(`all ${results.length} passed`));
  return failed.length || skipped ? 1 : 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
