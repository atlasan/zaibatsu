// The official modes of the Shadowraiders rulebook in the sandbox: which modes exist, how many people play them, and the
// labels of the actions and answers the engine offers. The engine lists every legal option; nothing here decides a rule.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { GameData, GameState } from "../../impl/ts/src/domain/types.ts";
import { pawnById } from "../../impl/ts/src/domain/types.ts";
import { availableActions, type Action } from "../../impl/ts/src/engine/index.ts";
import { effectiveMovementOptions } from "../../impl/ts/src/engine/movement.ts";
import { sha256 } from "./model.ts";

export interface PlayMode { id: string; name: string; pack: string; expansions: string[]; min: number; max: number }

const dataRoot = join(resolve(import.meta.dir, "../.."), "spec/data");
const PACKS = ["speedrunners", "shadowraiders"];
const read = (...path: string[]) => readFileSync(join(dataRoot, ...path), "utf8");
interface PackFile { files: Record<string, { path: string }> }
const packFiles = (pack: string) => Object.values((JSON.parse(read(pack, "pack.json")) as PackFile).files).map((file) => file.path).sort();

interface ModeRecord { id: string; name: string; expansions?: string[]; players: { min: number; max: number } }
/** A pack's official modes: the default in mode.json when it has one, then those of modes.json. */
const packModes = (pack: string): ModeRecord[] => [
  ...(existsSync(join(dataRoot, pack, "mode.json")) ? [JSON.parse(read(pack, "mode.json")) as ModeRecord] : []),
  ...(JSON.parse(read(pack, "modes.json")) as { modes: ModeRecord[] }).modes,
];
const modes: PlayMode[] = PACKS.flatMap((pack) => packModes(pack).filter((mode) => mode.id !== "speedrunners-quick-match")
  .map((mode) => ({ id: mode.id, name: mode.name, pack, expansions: mode.expansions ?? [], min: mode.players.min, max: mode.players.max })));

export const listPlayModes = (): PlayMode[] => structuredClone(modes);
export const playMode = (id: string | undefined): PlayMode | undefined => modes.find((mode) => mode.id === id);
/** Whether the mode's options come straight from the engine: every mode of the Shadowraiders rulebook. */
export const engineDriven = (gd: GameData): boolean => gd.regressionFixture !== "provisional-v1" && playMode(gd.mode.id)?.pack === "shadowraiders";

/** The data a mode's traces depend on: every file its packs declare and the shared behaviour library. */
export function modeChecksum(mode: PlayMode): string {
  const packs = [...new Set([mode.pack, ...mode.expansions])].sort();
  return sha256(["source-v26", read("shared", "behaviours.json"), ...packs.flatMap((pack) => packFiles(pack).map((file) => `${pack}/${file}\n${read(pack, file)}`))].join("\n"));
}

const FAMILY: Record<string, string> = {
  pass: "basics", "play-move": "movement", "move-steps": "movement", "move-hex": "movement", "roll-movement": "movement",
  search: "search", "play-search": "search", "roll-delete": "combat", delete: "combat", "play-delete": "combat", "assign-threat-attack": "combat",
  "icebreak-block": "icebreaker", "play-icebreak-block": "icebreaker", "icebreak-pawn": "icebreaker", "play-icebreak-pawn": "icebreaker",
  "attach-pawn": "attachments", "attach-enemy": "attachments", "attach-block": "attachments",
  reboot: "reboot", "play-reboot": "reboot", "play-reboot-card": "reboot",
};

function names(s: GameState, gd: GameData) {
  const pawn = (id = "") => id === "chaos" ? "Chaos" : pawnById(gd, id)?.name ?? id;
  const card = (id = "") => gd.cards.find((item) => item.id === id)?.name ?? id;
  const block = (at?: { q: number; r: number }) => gd.blocks.find((item) => item.id === (at && s.cybernet.at(at)?.blockId))?.name ?? (at ? `(${at.q}, ${at.r})` : "");
  const target = (id = "") => {
    const threat = s.threats?.find((item) => item.id === id);
    return threat ? gd.threats?.find((item) => item.id === threat.threatId)?.name ?? id : pawn(id);
  };
  return { pawn, card, block, target };
}

const slotName = (slot: string) => slot.replace(/^(pawn|legacy):/, "").split("/").join(" → ");

function label(s: GameState, gd: GameData, a: Action, movement?: { type: string; steps?: number }): string {
  const n = names(s, gd), actor = n.pawn(a.pawnId), paid = a.cardId ? `Play ${n.card(a.cardId)}: ` : "";
  switch (a.type) {
    case "pass": return "Pass";
    case "move-steps": case "play-move": case "move-hex": case "roll-movement": {
      const stealth = a.type !== "play-move" && a.pawnId && effectiveMovementOptions(gd, pawnById(gd, a.pawnId)!, s.cybernet.pawnById(a.pawnId)?.attachments)[a.movementIndex ?? 0]?.stealth;
      return `${paid}${a.type === "roll-movement" ? "Roll" : "Move"} ${actor} (${movement?.type === "steps" ? `${movement.steps ?? 0} steps` : movement?.type ?? ""}${stealth ? " · stealth" : ""})`;
    }
    case "search": case "play-search": return `${paid}Search with ${actor}${a.coord ? ` · turn up the block at (${a.coord.q}, ${a.coord.r})` : ""}`;
    case "roll-delete": return `${paid}${a.joint ? "Joint attack" : "Roll Delete"} with ${actor}`;
    case "delete": case "play-delete": return `${paid}Delete ${n.target(a.targetId)} at a distance with ${actor}`;
    case "assign-threat-attack": return "Accept the threat attacks";
    case "icebreak-block": case "play-icebreak-block": return `${paid}Icebreak ${n.block(a.coord)} with ${actor}`;
    case "icebreak-pawn": case "play-icebreak-pawn": return `${paid}Icebreak ${n.pawn(a.targetId)} with ${actor}`;
    case "attach-pawn": case "attach-enemy": return `Attach ${n.card(a.cardId)} to ${n.pawn(a.targetId)}${a.slotRef ? ` · ${slotName(a.slotRef)} slot` : ""}`;
    case "attach-block": return `Attach ${n.card(a.cardId)} to ${n.block(a.coord)} side ${a.dir}`;
    case "reboot": case "play-reboot": case "play-reboot-card": return `${a.type === "play-reboot" ? "Play 4 cards: " : paid}Reboot ${actor} at ${n.block(a.coord)}`;
    case "hire-pawn": return `Hire ${n.pawn(a.targetId)} with ${actor}`;
    case "complete-mission": return `Complete ${n.card(a.cardId)} with ${actor}`;
    case "collect-threat": return `Collect ${n.target(a.targetId)} token with ${actor}`;
    case "activate-attachment": return a.cardId ? `Activate ${n.card(a.cardId)} on ${actor}` : `Sacrifice ${actor} to attack its block`;
    case "discard-attachment": return `Discard ${n.card(a.cardId)} from ${actor}`;
    default: return a.type;
  }
}

/** Every action the engine offers now, one entry per choice of card, target and place. */
export function modeActions(s: GameState, gd: GameData): Array<Record<string, unknown>> {
  const options = availableActions(s, gd);
  const answering = !!s.pendingThreats;
  return options.filter(({ action }) => action.type !== "recycle" && !(answering && action.type === "assign-threat-attack")
    // The rolled attack covers every target in the block; the direct form is only needed to reach another block.
    && !((action.type === "delete" || action.type === "play-delete") && near(s, action)))
    .map(({ action, movement, maxSteps, targets, directions, skullsPerDiscard }) => {
      const { targetId, ...rest } = action;
      return {
        ...rest, family: FAMILY[action.type] ?? "special", label: label(s, gd, action, movement),
        ...(targetId ? { targetIds: [targetId], targetLabel: names(s, gd).target(targetId) } : {}),
        ...(movement ? { movement, maxSelectableSteps: maxSteps ?? 0, targets: targets ?? [] } : {}),
        ...(directions ? { directions } : {}), ...(skullsPerDiscard ? { skullsPerDiscard } : {}),
        ...(action.type === "search" || action.type === "play-search" ? { revealsBlock: true } : {}),
      };
    });
}

function near(s: GameState, a: Action): boolean {
  const from = s.cybernet.pawnById(a.pawnId ?? "")?.coord, to = s.cybernet.pawnById(a.targetId ?? "")?.coord;
  return !!from && !!to && from.q === to.q && from.r === to.r;
}

/** One readable label per answer to the open decision. */
export function responseLabels(s: GameState, gd: GameData, responses: Action[]): string[] {
  const n = names(s, gd);
  return responses.map((a) => {
    const [kind, first, second] = (a.optionId ?? "").split(":");
    if (kind === "skip") return "Decline";
    if (kind === "keep") return "Keep this roll";
    if (kind === "reroll") return "Roll again";
    if (kind === "place") return `Edge ${first} · rotation ${second}`;
    if (kind === "flip") return `Rotation ${first}`;
    if (kind === "option") return `Option ${Number(first) + 1}`;
    if (s.pendingChoice?.kind === "phase-order") {
      const effect = s.pendingEffects?.find((item) => item.id === a.optionId);
      return `Resolve ${effect?.cardId ? n.card(effect.cardId) : effect?.pawnId ? n.pawn(effect.pawnId) : a.optionId} first`;
    }
    const verb = kind ? kind[0]!.toUpperCase() + kind.slice(1) : "Choose";
    const parts = [a.cardId && n.card(a.cardId), a.pawnId && n.pawn(a.pawnId), a.targetId && n.target(a.targetId), a.coord && `at ${n.block(a.coord)}`].filter(Boolean);
    return `${verb} ${parts.join(" · ")}`.trim();
  });
}
