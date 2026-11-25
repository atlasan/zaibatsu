"""Ground-truth evaluation for hexvision block detection.

Scores detection against human-authored block records (the editor session drafts)
so detection quality is measurable, not eyeballed. Ground truth is keyed by asset
id; each detected tile is compared per field: zone occupancy (precision / recall /
F1), edges, and white/bonus corners. Run:

    python -m hexvision.eval            # scorecard vs the checked-in ground truth
"""

from __future__ import annotations

import json
import os
import sys

from . import detect

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_BUILD = os.path.join(REPO, "tmp", "artifacts", "build")
GROUND_TRUTH = os.path.join(
    REPO, "tools", "block-editor", ".sessions", "block-zone-drafts.editor.json"
)
CARD_DRAFTS = os.path.join(
    REPO, "tools", "block-editor", ".sessions", "action-card-drafts.editor.json"
)
BLOCKS_TRUTH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "blocks-truth.json")


def evaluate_card_drafts(build_dir: str = DEFAULT_BUILD, session_path: str = CARD_DRAFTS) -> list[dict]:
    """Score card-vision proposals against the human-reviewed card drafts (the
    analog of the block ground truth). Only cards marked review/verified are scored.
    Fields scored: activates (recall), attach.slot, and whether the title appears in
    the OCR text. OCR-bound, so a few cards at a time."""
    if not os.path.exists(session_path):
        return []
    from . import cards
    with open(session_path, encoding="utf-8") as f:
        doc = json.load(f)
    rows: list[dict] = []
    for entry in doc.get("documents", []):
        if entry.get("resourceType") != "action-card" or entry.get("status") not in ("review", "verified"):
            continue
        card = entry.get("actionCard", {})
        asset = entry.get("source", {}).get("assetId")
        group = asset.rsplit("-p", 1)[0] if asset else ""
        png = os.path.join(build_dir, group, "png", f"{asset}.png")
        if not asset or not os.path.exists(png):
            continue
        got = cards.extract_card(png, asset)
        p = got["proposals"]
        exp_act = set(card.get("activates", []))
        got_act = set(p.get("activates", []))
        exp_slot = (card.get("attach") or {}).get("slot")
        got_slot = (p.get("attach") or {}).get("slot", []) or []
        text = got.get("printedTextCandidate", "").lower()
        name = card.get("name", "")
        name_hit = any(w.lower() in text for w in name.split() if len(w) > 3)
        rows.append({
            "name": name,
            "asset": asset,
            "activates": [sorted(exp_act), sorted(got_act), exp_act.issubset(got_act)],
            "slot": [exp_slot, got_slot, exp_slot in got_slot if exp_slot else None],
            "titleInOCR": name_hit,
        })
    return rows


def card_scores(rows: list[dict]) -> dict:
    """Aggregate card-vision rows: share of cards whose expected activates were all
    detected, slot accuracy over cards that have a slot, and title-in-OCR rate."""
    def rate(values):
        values = [v for v in values if v is not None]
        return round(sum(1 for v in values if v) / len(values), 3) if values else None
    return {
        "cards": len(rows),
        "activatesRecall": rate([r["activates"][2] for r in rows]),
        "slotAcc": rate([r["slot"][2] for r in rows]),
        "titleInOCR": rate([r["titleInOCR"] for r in rows]),
    }


def evaluate_truth(build_dir: str = DEFAULT_BUILD, truth_path: str = BLOCKS_TRUTH) -> list[dict]:
    """Compare detection against the source-verified block ground truth
    (`blocks-truth.json`): open-edge count, bonus corners, space count, ICE dice.
    Counts, not per-position — the ground truth authors shapes/counts, not zone ids."""
    if not os.path.exists(truth_path):
        return []
    with open(truth_path, encoding="utf-8") as f:
        truth = json.load(f)
    rows: list[dict] = []
    for asset, exp in truth.get("blocks", {}).items():
        png = os.path.join(build_dir, _asset_group(asset), "png", f"{asset}.png")
        if not os.path.exists(png):
            continue
        tile = detect.extract_tile(png, asset)
        rows.append({
            "asset": asset,
            "name": exp.get("name"),
            "edgesOpen": [sum(1 for e in tile.edges if e), exp.get("edgesOpen")],
            "bonusCorners": [sum(1 for c in tile.bonusCorners if c), exp.get("bonusCorners")],
            "spaces": [len(tile.spaces), len(exp["spaces"]) if "spaces" in exp else "?"],
            "iceDice": [d["face"] for d in tile.iceDiceCandidates],
            "iceValue": exp.get("iceValue"),
            "iceCorner": tile.iceCorner,
            "iceModZones": [(d["zone"], d["face"]) for d in tile.iceDiceCandidates if d.get("role") == "modifier"],
        })
    return rows


def load_ground_truth(session_path: str) -> dict[str, dict]:
    """Read block records from an editor session into {assetId: expected fields}."""
    with open(session_path, encoding="utf-8") as f:
        doc = json.load(f)
    gt: dict[str, dict] = {}
    for entry in doc.get("documents", []):
        if entry.get("resourceType") != "block":
            continue
        block = entry.get("block", {})
        asset = entry.get("source", {}).get("assetId")
        if not asset:
            continue
        zones = {z for s in block.get("spaces", []) for z in s.get("zoneIds", [])}
        gt[asset] = {
            "zones": zones,
            "spaceCount": len(block.get("spaces", [])),
            "edges": block.get("edges"),
            "bonusCorners": block.get("bonusCorners"),
            "iceValue": block.get("iceValue"),
            "status": entry.get("status"),
        }
    return gt


def _asset_group(asset: str) -> str:
    """`sp-en-blocks-a4-p01-c01` -> `sp-en-blocks-a4` (the pipeline asset dir)."""
    return asset.rsplit("-p", 1)[0]


def _tile_png(build_dir: str, asset: str) -> str | None:
    p = os.path.join(build_dir, _asset_group(asset), "png", f"{asset}.png")
    return p if os.path.exists(p) else None


def detected_zones(tile) -> set[str]:
    zones: set[str] = set()
    for s in tile.spaces:
        zones.update(getattr(s, "suggestedZoneIds", []) or [])
    return zones


def prf(expected: set[str], got: set[str]) -> tuple[float, float, float]:
    tp = len(expected & got)
    precision = tp / len(got) if got else (1.0 if not expected else 0.0)
    recall = tp / len(expected) if expected else 1.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return precision, recall, f1


def bool_accuracy(expected, got) -> float | None:
    if not expected or not got or len(expected) != len(got):
        return None
    return sum(1 for a, b in zip(expected, got) if bool(a) == bool(b)) / len(expected)


def evaluate(build_dir: str = DEFAULT_BUILD, session_path: str = GROUND_TRUTH) -> dict:
    """Return per-tile rows plus aggregate scores. Skips assets with no cut tile."""
    gt = load_ground_truth(session_path)
    rows: list[dict] = []
    for asset, expected in sorted(gt.items()):
        png = _tile_png(build_dir, asset)
        if not png:
            continue
        tile = detect.extract_tile(png, asset)
        _, _, zone_f1 = prf(expected["zones"], detected_zones(tile))
        rows.append({
            "asset": asset,
            "zoneF1": round(zone_f1, 3),
            "zonesExpected": sorted(expected["zones"]),
            "zonesDetected": sorted(detected_zones(tile)),
            "edgeAcc": bool_accuracy(expected["edges"], tile.edges),
            "cornerAcc": bool_accuracy(expected["bonusCorners"], tile.whiteCorners),
            "spaceCountExpected": expected["spaceCount"],
            "spaceCountDetected": len(tile.spaces),
            "iceValueExpected": expected["iceValue"],
            "iceDiceDetected": [d["face"] for d in tile.iceDiceCandidates],
        })
    def _avg(key):
        vals = [r[key] for r in rows if r.get(key) is not None]
        return round(sum(vals) / len(vals), 3) if vals else None
    return {
        "rows": rows,
        "tiles": len(rows),
        "zoneF1": _avg("zoneF1"),
        "edgeAcc": _avg("edgeAcc"),
        "cornerAcc": _avg("cornerAcc"),
    }


def main(argv: list[str] | None = None) -> int:
    build = argv[0] if argv else DEFAULT_BUILD
    report = evaluate(build)
    if not report["rows"]:
        print("eval: no ground-truth tiles found (run the artifacts pipeline first)", file=sys.stderr)
        return 0
    for r in report["rows"]:
        print(f"{r['asset']}: zoneF1={r['zoneF1']} edges={r['edgeAcc']} corners={r['cornerAcc']} "
              f"spaces={r['spaceCountDetected']}/{r['spaceCountExpected']} "
              f"iceDice={r['iceDiceDetected']} (iceValue={r['iceValueExpected']})")
        print(f"    zones exp={r['zonesExpected']} det={r['zonesDetected']}")
    print(f"AGGREGATE ({report['tiles']} tiles): zoneF1={report['zoneF1']} "
          f"edgeAcc={report['edgeAcc']} cornerAcc={report['cornerAcc']}")
    cards = evaluate_card_drafts(build)
    if cards:
        print("\ncard vision vs human drafts (expected -> detected):")
        for c in cards:
            print(f"  {c['name']}: activates {c['activates'][0]}->{c['activates'][1]} ({'ok' if c['activates'][2] else 'MISS'}) "
                  f"slot {c['slot'][0]}->{c['slot'][1]} ({'ok' if c['slot'][2] else 'miss' if c['slot'][2] is False else '-'}) "
                  f"titleInOCR={c['titleInOCR']}")
        score = card_scores(cards)
        print(f"CARD AGGREGATE ({score['cards']} cards): activatesRecall={score['activatesRecall']} "
              f"slotAcc={score['slotAcc']} titleInOCR={score['titleInOCR']}")
    truth = evaluate_truth(build)
    if truth:
        print("\nvs source ground truth (detected/expected):")
        for r in truth:
            print(f"  {r['name']}: edgesOpen={r['edgesOpen'][0]}/{r['edgesOpen'][1]} "
                  f"bonusCorners={r['bonusCorners'][0]}/{r['bonusCorners'][1]} "
                  f"spaces={r['spaces'][0]}/{r['spaces'][1]} "
                  f"iceDice={r['iceDice']} (iceValue={r['iceValue']}) iceCorner={r['iceCorner']} iceMod={r['iceModZones']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
