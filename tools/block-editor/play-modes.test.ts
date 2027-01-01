import { describe, expect, test } from "bun:test";
import { newRng } from "../../impl/ts/src/domain/rng.ts";
import type { Action } from "../../impl/ts/src/engine/index.ts";
import { createPlaySession, exportPlayTrace, getMovementOptions, getPlayPlayerView, importPlayTrace, submitPlayCommand } from "./play.ts";
import { listPlayModes, modeChecksum, playMode } from "./play-modes.ts";

type Session = ReturnType<typeof createPlaySession>;
interface Option extends Action { label: string; targets?: unknown[]; directions?: number[]; skullsPerDiscard?: number }

/** What the page would send for a listed option: its fields, the first target and, for a move, one listed step. */
function fill(session: Session, option: Option, pick: (n: number) => number): Action {
  const { label: _label, targets, directions, targetIds, ...rest } = option;
  const action = Object.fromEntries(Object.entries(rest).filter(([key]) => ["type", "pawnId", "cardId", "coord", "spaceId", "slotRef", "joint", "dir", "movementIndex", "cardIds"].includes(key))) as unknown as Action;
  if (targetIds?.length) action.targetId = targetIds[0];
  if (directions?.length) action.dir = directions[pick(directions.length)];
  if (option.type === "move-steps" || option.type === "play-move") {
    const { canFinish, nextTargets } = getMovementOptions(session.id, option.pawnId!, [], option.type === "play-move" ? option.cardId : undefined, option.movementIndex);
    expect(canFinish || nextTargets.length > 0).toBe(true);
    action.path = nextTargets.length ? [nextTargets[pick(nextTargets.length)]!] : [];
  }
  return action;
}

/** Plays from the options the sandbox lists; returns the last view. */
function play(modeId: string, players: number, seed: number, steps: number) {
  let session = createPlaySession({ playerNames: Array.from({ length: players }, (_, i) => `P${i + 1}`), seed, modeId });
  const rng = newRng(BigInt(seed)), pick = (n: number) => rng.intn(n), kinds = new Set<string>();
  const send = (command: Parameters<typeof submitPlayCommand>[1], must = true) => {
    const next = submitPlayCommand(session.id, command);
    if (must) expect({ command, error: next.result.error ?? "" }).toEqual({ command, error: "" });
    session = next;
    return next.result.accepted;
  };
  for (let step = 0; step < steps && !session.state.winnerId; step++) {
    const { state, legalOptions } = session, active = session.activePlayer!.id;
    if (state.pendingChoice) {
      const choice = state.pendingChoice, base = { type: "resolve-choice" as const, playerId: choice.playerId, choiceId: choice.id };
      const responses = (legalOptions.choiceResponses ?? []) as Action[], labels = (legalOptions as { choiceLabels: string[] }).choiceLabels;
      kinds.add(choice.kind);
      expect(labels.length).toBe(responses.length);
      expect(labels.every(Boolean)).toBe(true);
      const hand = session.players.find((p) => p.id === choice.playerId)!.hand.map((card) => card.id);
      const targets = legalOptions.choiceTargets as Array<{ coord: { q: number; r: number }; spaceId: string }>;
      if (responses.length) send({ kind: "action", action: responses[pick(responses.length)]! });
      else if (choice.kind === "move-path") send({ kind: "action", action: { ...base, optionId: "move", path: [targets[pick(targets.length)]!] } });
      else if (targets.length) send({ kind: "action", action: { ...base, optionId: "relocate", ...targets[pick(targets.length)]! } });
      else if (!send({ kind: "action", action: { ...base, optionId: "discard", cardIds: hand.slice(0, Math.max(choice.amount ?? 1, 1)) } }, false)) send({ kind: "action", action: { ...base, optionId: "sacrifice" } });
    } else if (state.pendingAttack) {
      const attack = state.pendingAttack;
      const target = state.pawns.find((p: { pawnId: string; q: number; r: number }) => p.q === attack.coord.q && p.r === attack.coord.r && !attack.attackerIds.includes(p.pawnId))?.pawnId ?? "";
      const shot = { type: "assign-delete" as const, playerId: attack.playerId };
      if (!send({ kind: "action", action: { ...shot, targetIds: attack.roll.map((_: number, i: number) => attack.dieClasses?.[i] ? "" : target) } }, false)) send({ kind: "action", action: { ...shot, targetIds: attack.roll.map(() => "") } });
    } else if (state.pendingThreats) {
      const at = state.pendingThreats.coord, here = state.pawns.filter((p: { q: number; r: number }) => p.q === at.q && p.r === at.r) as Array<{ pawnId: string; ownerId: string }>;
      const own = here.filter((p) => p.ownerId === active).sort((a, b) => Number(state.pendingThreats.attackerIds.includes(b.pawnId)) - Number(state.pendingThreats.attackerIds.includes(a.pawnId)));
      const strikers = state.threats.filter((t: { status: string; coord: { q: number; r: number } }) => t.status === "active" && t.coord.q === at.q && t.coord.r === at.r);
      const pool = own.length ? own : here;
      send({ kind: "action", action: { type: "assign-threat-attack", targetIds: strikers.map((_: unknown, i: number) => pool[i % pool.length]!.pawnId) } });
    } else if (state.phase === "recycle" && !state.recycled && pick(2)) {
      if (!send({ kind: "action", action: { type: "recycle", cardIds: [] } }, false)) send({ kind: "phase" });
      else send({ kind: "phase" });
    } else if (state.phase !== "action") send({ kind: "phase" });
    else {
      const actions = legalOptions.actions as unknown as Option[];
      expect(actions.every((option) => option.label && !/undefined|null/.test(option.label))).toBe(true);
      const option = actions[pick(actions.length)]!;
      if (option.type === "pass") { send({ kind: "action", action: { type: "pass" } }); if (session.state.phase === "action" && !session.state.pendingChoice) send({ kind: "phase" }); }
      else { kinds.add(option.type); if (!send({ kind: "action", action: fill(session, option, pick) }, !["move-steps", "play-move"].includes(option.type))) send({ kind: "phase" }, false); }
    }
  }
  return { session, kinds };
}

describe("official modes in the sandbox", () => {
  test("lists every official mode with its printed player counts", () => {
    expect(listPlayModes().map(({ id, min, max }) => [id, min, max])).toEqual([
      ["speedrunners", 2, 4], ["shadowraiders", 2, 4], ["chaos", 1, 1], ["outbreak", 1, 1], ["total-war", 2, 8],
      ["strategic-alliance", 2, 4], ["cyber-revolution", 2, 8], ["total-war-chaos", 1, 8],
    ]);
    expect(new Set(listPlayModes().map((mode) => modeChecksum(playMode(mode.id)!))).size).toBeGreaterThan(2);
    expect(() => createPlaySession({ playerNames: ["Ada", "Bea"], seed: 1, modeId: "chaos" })).toThrow("Chaos requires 1 named player");
    expect(() => createPlaySession({ playerNames: ["Ada", "Bea", "Cy"], seed: 1, modeId: "cyber-revolution" })).toThrow("two equal teams");
  });

  for (const [modeId, players] of [["shadowraiders", 2], ["chaos", 1], ["outbreak", 1], ["total-war", 3], ["strategic-alliance", 2], ["cyber-revolution", 4], ["total-war-chaos", 1]] as const) {
    test(`${modeId} plays from the listed options alone and its trace replays`, () => {
      for (let seed = 1; seed <= 3; seed++) {
        const { session } = play(modeId, players, seed, 150);
        const restored = importPlayTrace(exportPlayTrace(session.id));
        expect(restored.state).toEqual(session.state);
        const { view } = getPlayPlayerView(session.id, "p1");
        expect(JSON.stringify(view.faceDown ?? [])).not.toContain("blockId");
      }
    }, 60_000);
  }
});
