import { buildRulesCoverage } from "../rules-coverage.ts";

export type CoverageStatus = "implemented" | "partial" | "planned";

export interface CoverageItem {
  label: string;
  status: CoverageStatus;
  detail: string;
}

export interface CoverageSurface {
  id: "block-editor" | "action-card-editor" | "play-workbench";
  title: string;
  route: string;
  status: CoverageStatus;
  summary: string;
  items: CoverageItem[];
}

export interface CoverageCatalog {
  version: 1;
  summary: string;
  surfaces: CoverageSurface[];
  sharedGaps: CoverageItem[];
  ruleChecklist?: ReturnType<typeof buildRulesCoverage>;
}

const catalog: CoverageCatalog = {
  version: 1,
  summary: "Shared coverage map for the local block editor, action-card editor, and Speedrunners play workbench.",
  surfaces: [
    {
      id: "block-editor",
      title: "Block editor",
      route: "/",
      status: "implemented",
      summary: "Structured authoring covers the current block data contract and keeps derived geometry, boundary, and review data explicit.",
      items: [
        {
          label: "Identity, expansion, provenance, and provisional state",
          status: "implemented",
          detail: "Authors block ids, names, expansion, source locator/notes, and review gating without touching canonical spec data.",
        },
        {
          label: "ICE, entrances, bonus corners, and central-core state",
          status: "implemented",
          detail: "Covers exact ICE faces, Black ICE, derived ICE category, open entrances, bonus fragments, and central-core tagging.",
        },
        {
          label: "Typed block effects",
          status: "implemented",
          detail: "Authors both placement and under-control effects through the current typed effect structure.",
        },
        {
          label: "Gameplay-space structure",
          status: "implemented",
          detail: "Covers 1-N zone mapping, explicit non-playable title/art zones, display shape, capacity notes, derived neighbors, direction, exact defense-face shielding, other modifiers, pawn ids, and effect ids.",
        },
        {
          label: "Review workflow and helper evidence",
          status: "implemented",
          detail: "Supports HexVision review prefill, validation, session save/load, and review-only export patches/reports.",
        },
      ],
    },
    {
      id: "action-card-editor",
      title: "Action-card editor",
      route: "/action-cards/",
      status: "implemented",
      summary: "Structured authoring covers the current ActionCardRecord contract, including direct effects, attachment modifiers, and review-only source evidence.",
      items: [
        {
          label: "Identity, copy groups, and review metadata",
          status: "implemented",
          detail: "Authors card ids, name, type, classes, summary, physical-copy groups, transcription, provenance, and review confirmations.",
        },
        {
          label: "Action-part movement and activates",
          status: "implemented",
          detail: "Covers legacy fixed movement, structured movement rows, and action-strip activates for Search/Delete/Reboot/Icebreaker.",
        },
        {
          label: "Typed card operations",
          status: "implemented",
          detail: "Authors typed operations with trigger, amount, target and text, including provisional attachment-time intent; authoring does not enable an unsupported runtime mechanic.",
        },
        {
          label: "Attachment structure and modifiers",
          status: "implemented",
          detail: "Covers attach target/slot/class exclusions, independent printed Delete strength/activation, grants/removes, granted movement/slots/stealth, ability uses, ICE modifiers, draw/hand modifiers, block-space shape, effect timing/text, cost, and typed beginning/action-end effects with card amounts and reviewed relocation threat policy.",
        },
        {
          label: "Review workflow and helper evidence",
          status: "implemented",
          detail: "Supports per-field HexVision review, deck validation, local sessions, and review-only patch/report export.",
        },
      ],
    },
    {
      id: "play-workbench",
      title: "Play workbench",
      route: "/play/",
      status: "implemented",
      summary: "Local matches in all eight official modes, played to their printed win and loss conditions with the printed components, plus the quick match and a separate Test Lab.",
      items: [
        {
          label: "Local session orchestration",
          status: "implemented",
          detail: "Supports seeded official and quick matches, card/runner selection, board paths, placement previews, hotseat handoff, browser-local replay saves, undo/reset, trace import/export, cumulative events, and separate Test Lab fixtures.",
        },
        {
          label: "Current implemented action families",
          status: "implemented",
          detail: "Surfaces basics, movement, search, combat, icebreaker/control, attachments, bonus economy, typed effect execution, and reboot when the reducer says they are legal.",
        },
        {
          label: "Attachment runtime exercised in the sandbox",
          status: "implemented",
          detail: "Exercises slot/class checks, granted/removes ability resolution, granted slots, recycle draw/hand modifiers, ICE-face/Black-ICE modifiers, armor-style defense replacement, ICE nullification, granted stealth reporting, and discard/refund on elimination or takeover.",
        },
        {
          label: "Bonus and typed effect slices",
          status: "implemented",
          detail: "Exercises bonus-icon formation/collection/spend plus the current typed block/card effect subset, including structured bonus and pawn-placement events.",
        },
        {
          label: "Coverage transparency",
          status: "implemented",
          detail: "Shows which runtime slices are implemented today so authored data coverage and runnable rules coverage are not conflated.",
        },
        {
          label: "Shadowraiders missions, threats and modes",
          status: "implemented",
          detail: "Exercises missions and medals, stealth, mercenaries, threats, the direction dice, face-down blocks, the Chaos and Outbreak rivals, and team marker supplies.",
        },
      ],
    },
  ],
  sharedGaps: [
    {
      label: "Bonus-counter economy",
      status: "implemented",
      detail: "Bonus icons now form from authored corners, collect once on three-block control, and pay/refund attachment costs in both mirrors and the local sandbox.",
    },
    {
      label: "Typed effect execution",
      status: "implemented",
      detail: "Every printed block, card, pawn and space effect runs through the shared effect catalogue in both mirrors and `/play/`.",
    },
    {
      label: "Attachment completion",
      status: "implemented",
      detail: "Slots, class grants, costs, refunds, granted movement and abilities, defense and ICE changes, elimination prevention and mission cards all resolve.",
    },
    {
      label: "Source-complete content",
      status: "implemented",
      detail: "Every printed component of both boxes is transcribed, checked in English and Spanish, and used by the official modes.",
    },
  ],
};

function cloneItem(item: CoverageItem): CoverageItem {
  return { ...item };
}

function cloneSurface(surface: CoverageSurface): CoverageSurface {
  return { ...surface, items: surface.items.map(cloneItem) };
}

export function editorCoverageCatalog(): CoverageCatalog {
  return {
    version: catalog.version,
    summary: catalog.summary,
    surfaces: catalog.surfaces.map(cloneSurface),
    sharedGaps: catalog.sharedGaps.map(cloneItem),
    ruleChecklist: buildRulesCoverage(),
  };
}

export function coverageSurface(id: CoverageSurface["id"]): CoverageSurface {
  const surface = catalog.surfaces.find((entry) => entry.id === id);
  if (!surface) throw new Error(`Unknown coverage surface "${id}"`);
  return cloneSurface(surface);
}
