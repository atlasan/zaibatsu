// Plays a seeded random-legal game for N steps and prints one canonical JSON
// record per step (NDJSON). The TS half of the differential parity harness;
// impl/go/cmd/mirror-play/main.go is its mirror and tools/mirror-diff.ts
// compares the two streams. See DOCS/parity.md ("Differential parity harness").
//
//   bun src/mirror-play.ts --pack speedrunners --seed 7 --players 3 --steps 200

import { parseArgs } from "node:util";
import { loadDefault, loadMode, loadRegression } from "./data/index.ts";
import { newRng } from "./domain/rng.ts";
import type { GameData, GameState } from "./domain/types.ts";
import {
  advancePhase, applyActionWithEvents, availableActions, canonicalJson, canonicalState, cloneGameState, newGame, officialBundle,
  type Action, type AvailableAction, type EngineEvent, type TransitionResult,
} from "./engine/index.ts";

/** Separates the harness's choice stream from the game RNG stream. */
const POLICY_SALT = 0x5eedn;

/** Expands action templates into concrete actions, in template order: responses as listed (then, for a template
 *  that also lists targets, such as a move that may stop in place or step, its targets), one action per
 *  direction, a one-space path per target (for a resolve-choice also
 *  the target as coord + spaceId, with option "relocate" when unset), otherwise the template itself (when it needs no completion). An
 *  assign-delete template is followed by one concentrated assignment (every die on that target) per non-attacking
 *  pawn, then per live threat, at the attack's coordinate. A bare resolve-choice template is followed by a discard
 *  of the responder's first min(max(amount, 1), hand size) hand cards (a short hand discards what it holds, ADR-0030) (when its option is unset or "discard"), then by "sacrifice"
 *  (when its option is unset). */
export function candidates(s: GameState, options: AvailableAction[]): Action[] {
  const out: Action[] = [];
  for (const o of options) {
    const at = s.pendingAttack;
    if (o.action.type === "assign-delete" && at) {
      const concentrate = (id: string) => out.push({ ...o.action, targetIds: at.roll.map(() => id) });
      out.push(o.action);
      for (const pawn of s.cybernet.pawns) if (pawn.coord.q === at.coord.q && pawn.coord.r === at.coord.r && !at.attackerIds.includes(pawn.pawnId)) concentrate(pawn.pawnId);
      for (const threat of s.threats ?? []) if (threat.coord.q === at.coord.q && threat.coord.r === at.coord.r && threat.status !== "eliminated") concentrate(threat.id);
      continue;
    }
    const c = s.pendingChoice;
    if (o.action.type === "resolve-choice" && c && !o.responses?.length && !o.targets?.length && !o.directions?.length && !o.unresolvedTargets?.length) {
      out.push(o.action);
      const hand = s.players.find((p) => p.id === c.playerId)?.hand ?? [];
      const k = Math.max(c.amount ?? 0, 1);
      if (!o.action.cardIds?.length && (!o.action.optionId || o.action.optionId === "discard")) out.push({ ...o.action, optionId: "discard", cardIds: hand.slice(0, Math.min(k, hand.length)) });
      if (!o.action.optionId) out.push({ ...o.action, optionId: "sacrifice" });
      continue;
    }
    if (o.responses?.length) out.push(...o.responses);
    if (o.directions?.length) for (const dir of o.directions) out.push({ ...o.action, dir });
    else if (o.unresolvedTargets?.length) continue;
    else if (o.targets?.length) {
      for (const t of o.targets) {
        out.push({ ...o.action, path: [t] });
        if (o.action.type === "resolve-choice") out.push({ ...o.action, optionId: o.action.optionId ?? "relocate", coord: { ...t.coord }, spaceId: t.spaceId });
      }
    }
    else if (!o.responses?.length) out.push(o.action);
  }
  return out;
}

const eventTypes = (events: EngineEvent[]): string[] => events.map((e) => e.type);

function load(pack: string, mode: string, regression: boolean): GameData {
  if (regression) return loadRegression(pack, mode || undefined);
  return mode ? loadMode(pack, mode) : loadDefault(pack);
}

function main(): void {
  const { values } = parseArgs({
    options: {
      pack: { type: "string", default: "speedrunners" },
      mode: { type: "string", default: "" },
      regression: { type: "boolean", default: false },
      official: { type: "boolean", default: false },
      seed: { type: "string", default: "1" },
      players: { type: "string", default: "2" },
      steps: { type: "string", default: "100" },
    },
  });
  let gd: GameData;
  try {
    gd = load(values.pack!, values.mode!, values.regression!);
    if (values.official) gd = officialBundle(gd);
  } catch (error) {
    console.error("load:", (error as Error).message);
    process.exit(2);
  }
  const seed = BigInt(values.seed!);
  const players = Number(values.players);
  const steps = Number(values.steps);
  const lines: string[] = [];
  const emit = (...fields: string[]) => lines.push(`{${fields.join(",")}}`);
  const flush = (): void => { process.stdout.write(lines.map((line) => `${line}\n`).join("")); };
  let s: GameState;
  try {
    s = newGame({ data: gd, playerNames: Array.from({ length: players }, (_, i) => `P${i + 1}`), seed, allowProvisional: !values.official, rollStartingPlayer: values.official! });
  } catch {
    emit(`"kind":"setup-error"`, `"step":0`);
    flush();
    return;
  }
  emit(`"kind":"setup"`, `"state":${canonicalState(s)}`, `"step":0`);
  const policy = newRng(seed + POLICY_SALT);
  for (let step = 1; step <= steps && !s.winnerId; step++) {
    const options = candidates(s, availableActions(s, gd));
    // Legal moves are the candidates a cloned state accepts, in candidate order,
    // then "advance the phase" when a clone accepts that.
    const legal = options.filter((a) => applyActionWithEvents(cloneGameState(s), gd, a).accepted);
    const canAdvance = advancePhase(cloneGameState(s), gd).accepted;
    const total = legal.length + (canAdvance ? 1 : 0);
    const count = `"candidates":${options.length}`;
    if (total === 0) {
      emit(count, `"kind":"stuck"`, `"step":${step}`);
      flush();
      return;
    }
    const pick = policy.intn(total);
    let result: TransitionResult;
    let action = `"action":null`, kind = `"kind":"phase"`;
    if (pick < legal.length) {
      action = `"action":${canonicalJson(legal[pick], true)}`;
      kind = `"kind":"action"`;
      result = applyActionWithEvents(s, gd, legal[pick]!);
    } else {
      result = advancePhase(s, gd);
    }
    emit(`"accepted":${result.accepted}`, action, count, `"events":${canonicalJson(eventTypes(result.events))}`,
      kind, `"legal":${total}`, `"state":${canonicalState(s)}`, `"step":${step}`);
  }
  flush();
}

if (import.meta.main) main();
