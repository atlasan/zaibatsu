"""hexvision CLI: generate / check / verify block-tile data from cut tiles.

Consumes the artifacts pipeline's pre-cut tiles and emits provisional, verifiable
block geometry + feature candidates. Run from the repo root:

    python -m hexvision generate            # extract + write overlays + JSON
    python -m hexvision check               # structural validation of the JSON
    python -m hexvision verify              # re-extract, confirm determinism

Outputs go under the pipeline's build tree â€” tmp/artifacts/build/<asset>/hexvision/
(git-ignored, unified with the artifacts tool). The JSON is PROVISIONAL: the
overlays are the human review surface before promoting anything into spec/data.
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import sys

import cv2

from . import detect
from . import cards
from .recipes import analyzer_for
from .compile import compile_block_draft, draft_text, score_draft

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_BUILD = os.path.join(REPO, "tmp", "artifacts", "build")


def _out_dir(args: argparse.Namespace) -> str:
    """Outputs live alongside the pipeline's build tree for a unified process:
    tmp/artifacts/build/<asset>/hexvision/ (override with --out)."""
    return args.out or os.path.join(args.build_dir, args.asset, "hexvision")


def _tile_paths(build_dir: str, asset: str) -> list[str]:
    pat = os.path.join(build_dir, asset, "png", f"{asset}-p*-c*.png")
    return sorted(p for p in glob.glob(pat) if "-sheet" not in os.path.basename(p))


def _asset_id(path: str) -> str:
    return os.path.splitext(os.path.basename(path))[0]


def _analyze_block(path: str, aid: str):
    tile = detect.extract_tile(path, aid)
    bgr, _ = detect.load_tile(path)
    return tile.to_dict(), detect.draw_overlay(bgr, tile)


def _analyze_card(path: str, aid: str):
    card = cards.extract_card(path, aid)
    return card, cards.overlay(cv2.imread(path, cv2.IMREAD_COLOR), card)


def _reextract_block(path: str, aid: str) -> dict:
    return detect.extract_tile(path, aid).to_dict()


# Analyzer registry: name -> (tile png, asset id) -> (candidate dict, overlay).
# Ingest recipes select an analyzer per role; the candidate document they emit
# is described by spec/schema/vision-candidate.schema.json.
ANALYZERS = {"block": _analyze_block, "action-card": _analyze_card}
REEXTRACT = {"block": _reextract_block, "action-card": cards.extract_card}


def _analyzer(args: argparse.Namespace) -> str:
    name = args.analyzer or analyzer_for(args.asset)
    if name not in ANALYZERS:
        raise ValueError(f"unknown analyzer {name!r}; registered: {', '.join(ANALYZERS)}")
    return name


def cmd_generate(args: argparse.Namespace) -> int:
    paths = _tile_paths(args.build_dir, args.asset)
    if not paths:
        print(f"error: no cut tiles found for asset '{args.asset}' under {args.build_dir}", file=sys.stderr)
        print("hint: run the artifacts pipeline first so its cut tiles exist.", file=sys.stderr)
        return 2
    out = _out_dir(args)
    ov_dir = os.path.join(out, "overlays")
    os.makedirs(ov_dir, exist_ok=True)
    tiles = []
    kind = _analyzer(args)
    for p in paths:
        aid = _asset_id(p)
        candidate, overlay = ANALYZERS[kind](p, aid)
        cv2.imwrite(os.path.join(ov_dir, f"{aid}.overlay.png"), overlay)
        tiles.append(candidate)
    duplicate_groups: dict[str, list[str]] = {}
    if kind == "action-card":
        for item in tiles:
            duplicate_groups.setdefault(item["perceptualHash"], []).append(item["asset"])
    doc = {
        "tool": "hexvision",
        "schemaVersion": 2,
        "asset": args.asset,
        "kind": kind,
        "provisional": True,
        "note": "Geometry (center/vertices/inradius) is reliable; edges/spaces/"
                "whiteCorners are assistive candidates - verify via the overlays "
                "before promoting into spec/data.",
        "tiles": tiles,
        **({"duplicateGroups": [group for group in duplicate_groups.values() if len(group) > 1]} if kind == "action-card" else {}),
    }
    os.makedirs(out, exist_ok=True)
    out_json = os.path.join(out, f"{args.asset}.vision.json")
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"generate: {len(tiles)} tiles -> {out_json}")
    print(f"          overlays -> {ov_dir}")
    return 0


def _load_doc(args: argparse.Namespace) -> dict:
    with open(os.path.join(_out_dir(args), f"{args.asset}.vision.json"), encoding="utf-8") as f:
        return json.load(f)


def cmd_check(args: argparse.Namespace) -> int:
    try:
        doc = _load_doc(args)
    except FileNotFoundError:
        print("error: no vision JSON - run `generate` first.", file=sys.stderr)
        return 2
    errors: list[str] = []
    warns: list[str] = []
    seen = set()
    if doc.get("kind") == "action-card":
        for card in doc.get("tiles", []):
            aid = card.get("asset", "?")
            if aid in seen:
                errors.append(f"{aid}: duplicate card asset id")
            seen.add(aid)
            if card.get("kind") != "action-card":
                errors.append(f"{aid}: wrong component kind")
            if not isinstance(card.get("perceptualHash"), str) or len(card["perceptualHash"]) != 256:
                errors.append(f"{aid}: missing perceptual hash")
            if not 0 <= card.get("confidence", -1) <= 1:
                errors.append(f"{aid}: invalid OCR confidence")
            if not card.get("reviewRequired"):
                errors.append(f"{aid}: action cards must remain review-required")
        for error in errors:
            print(f"error: {error}", file=sys.stderr)
        if errors:
            return 1
        print(f"check: {len(seen)} action cards OK (all require review)")
        return 0
    for t in doc.get("tiles", []):
        aid = t.get("asset", "?")
        if aid in seen:
            errors.append(f"{aid}: duplicate tile id")
        seen.add(aid)
        if len(t.get("vertices", [])) != 6:
            errors.append(f"{aid}: expected 6 vertices, got {len(t.get('vertices', []))}")
        if len(t.get("edges", [])) != 6:
            errors.append(f"{aid}: expected 6 edges")
        if len(t.get("whiteCorners", [])) != 6:
            errors.append(f"{aid}: expected 6 whiteCorners")
        if t.get("inradius", 0) <= 0:
            errors.append(f"{aid}: non-positive inradius")
        for s in t.get("spaces", []):
            if not (-1.2 <= s["x"] <= 1.2 and -1.2 <= s["y"] <= 1.2):
                errors.append(f"{aid}: space out of range {s}")
        # low-confidence heuristics worth a human look
        if all(t.get("edges", [])) or not any(t.get("edges", [])):
            warns.append(f"{aid}: all edges {'open' if all(t['edges']) else 'walls'} - verify passages")
        if not t.get("spaces"):
            warns.append(f"{aid}: no spaces detected - verify placements")
    for w in warns:
        print(f"warning: {w}")
    for e in errors:
        print(f"error: {e}", file=sys.stderr)
    if errors:
        return 1
    print(f"check: {len(doc.get('tiles', []))} tiles OK ({len(warns)} verify-me warnings)")
    return 0


def cmd_brief(args: argparse.Namespace) -> int:
    """Print one tile's passages, zone samples, spaces, and ICE candidates."""
    tile_id = args.tile
    if not tile_id:
        print("error: brief requires --tile <asset-id>", file=sys.stderr)
        return 2
    path = os.path.join(args.build_dir, args.asset, "png", f"{tile_id}.png")
    if not os.path.exists(path):
        print(f"error: cut tile not found: {path}", file=sys.stderr)
        return 2
    tile = detect.extract_tile(path, tile_id)
    bgr, alpha = detect.load_tile(path)
    samples = detect.sample_zones(bgr, alpha, tile.center, tile.inradius)
    print(detect.brief_text(tile, samples))
    print(draft_text(compile_block_draft(tile.to_dict(), samples)))
    out = os.path.join(REPO, "tmp", "hexvision-brief")
    os.makedirs(out, exist_ok=True)
    overlay = os.path.join(out, f"{tile_id}.overlay.png")
    cv2.imwrite(overlay, detect.draw_overlay(bgr, tile))
    crops = detect.save_review_crops(bgr, tile, os.path.join(out, tile_id))
    print(f"overlay {overlay}")
    print(f"crops {len(crops)} {os.path.join(out, tile_id)}")
    return 0


def _compiled_tile(args: argparse.Namespace) -> dict | None:
    path = os.path.join(args.build_dir, args.asset, "png", f"{args.tile}.png")
    if not os.path.exists(path):
        print(f"error: cut tile not found: {path}", file=sys.stderr)
        return None
    tile = detect.extract_tile(path, args.tile)
    bgr, alpha = detect.load_tile(path)
    samples = detect.sample_zones(bgr, alpha, tile.center, tile.inradius)
    return compile_block_draft(tile.to_dict(), samples)


def cmd_compile(args: argparse.Namespace) -> int:
    """Print one review draft. This does not write spec/data."""
    draft = _compiled_tile(args)
    if draft is None:
        return 2
    print(draft_text(draft))
    print(json.dumps(draft, indent=2, ensure_ascii=False))
    return 0


def cmd_score(args: argparse.Namespace) -> int:
    """Score one review draft against a canonical block that cites the same asset."""
    draft = _compiled_tile(args)
    if draft is None:
        return 2
    blocks_path = os.path.join(REPO, "spec", "data", "speedrunners", "blocks.json")
    with open(blocks_path, encoding="utf-8") as handle:
        blocks = json.load(handle).get("blocks", [])
    block = next((item for item in blocks if args.tile in (item.get("assetRefs") or [])), None)
    if block is None:
        print("score: no canonical block cites this asset; the draft was not promoted")
        print(draft_text(draft))
        return 0
    print(json.dumps(score_draft(draft, block), indent=2, ensure_ascii=False))
    return 0


def cmd_verify(args: argparse.Namespace) -> int:
    try:
        doc = _load_doc(args)
    except FileNotFoundError:
        print("error: no vision JSON - run `generate` first.", file=sys.stderr)
        return 2
    stored = {t["asset"]: t for t in doc.get("tiles", [])}
    paths = _tile_paths(args.build_dir, args.asset)
    mismatches = 0
    for p in paths:
        aid = _asset_id(p)
        fresh = REEXTRACT[doc.get("kind", "block")](p, aid)
        if stored.get(aid) != fresh:
            mismatches += 1
            print(f"verify: {aid} differs from stored JSON (re-run generate)", file=sys.stderr)
    if len(paths) != len(stored):
        print(f"verify: tile count differs (build={len(paths)} stored={len(stored)})", file=sys.stderr)
        mismatches += 1
    if mismatches:
        return 1
    print(f"verify: extraction is deterministic and matches stored JSON ({len(paths)} tiles)")
    return 0


SCORECARD_FLOOR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "scorecard.json")


def cmd_propose(args: argparse.Namespace) -> int:
    """Print what the original PDF shows, one record per line: ranked block layouts with their symbols, or card fields."""
    from . import symbols, vector
    kind = "blocks" if "blocks" in args.asset else "pawns" if "control" in args.asset else "cards"
    read = symbols.read_symbols(args.asset, kind)
    if read is None:
        proposals = None
    elif kind == "blocks":
        proposals = [{**proposal, **read[proposal["asset"]]} for proposal in vector.read_artifact(args.asset)]
    else:
        proposals = [{"asset": asset, **fields} for asset, fields in sorted(read.items())]
    if proposals is None:
        print(f"error: the original PDF of {args.asset} is not on disk", file=sys.stderr)
        return 2
    for proposal in proposals:
        if args.tile and proposal["asset"] != args.tile:
            continue
        print(json.dumps(proposal))
    return 0


def _report(title: str, card: dict, floor: dict) -> bool:
    """Print one scorecard and say whether it reaches its stored floor."""
    print(f"scorecard: {title}: {card['compared']} verified records")
    reached = card["compared"] >= floor["compared"]
    if not reached:
        print(f"  compared fewer records than the floor {floor['compared']}")
    for field, minimum in floor["fields"].items():
        value = card["fields"].get(field, 0)
        reached = reached and value >= minimum
        print(f"  {field:20} {value}/{card['compared']}  floor {minimum}{'  BELOW FLOOR' if value < minimum else ''}")
    for record, fields in sorted(card["misses"].items()):
        print(f"  miss: {record}: {', '.join(fields)}")
    return reached


def cmd_scorecard(_args: argparse.Namespace) -> int:
    """Compare the vector readers with every verified record and fail when a score drops below its stored floor."""
    from . import symbols, vector
    with open(SCORECARD_FLOOR, encoding="utf-8") as handle:
        sheets = json.load(handle)["sheets"]
    passed = True
    for sheet in sheets:
        artifact, kind = sheet["artifact"], sheet["kind"]
        with open(os.path.join(vector.ROOT, *sheet["records"].split("/")), encoding="utf-8") as handle:
            records = json.load(handle)[kind]
        read = symbols.read_symbols(artifact, kind)
        if read is None:
            print(f"scorecard: SKIPPED {artifact}: the original PDF is not on disk")
            continue
        passed &= _report(f"{artifact} symbols", symbols.symbol_scorecard(read, records, kind), sheet["symbols"])
        if "spaces" in sheet:
            passed &= _report(f"{artifact} spaces", vector.scorecard(vector.read_artifact(artifact), records), sheet["spaces"])
    return 0 if passed else 1


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="hexvision", description=__doc__)
    ap.add_argument("--asset", default="sp-en-blocks-a4", help="asset id (default: sp-en-blocks-a4)")
    ap.add_argument("--build-dir", default=DEFAULT_BUILD, help="artifacts build dir with cut tiles")
    ap.add_argument("--out", default=None, help="output dir (default: <build>/<asset>/hexvision)")
    ap.add_argument("--analyzer", default=None, choices=sorted(ANALYZERS),
                    help="override the analyzer the ingest recipe selects for the asset")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name, fn in (("generate", cmd_generate), ("check", cmd_check), ("brief", cmd_brief), ("compile", cmd_compile), ("score", cmd_score), ("verify", cmd_verify), ("propose", cmd_propose), ("scorecard", cmd_scorecard)):
        sp = sub.add_parser(name)
        if name in ("brief", "compile", "score"):
            sp.add_argument("--tile", required=True, help="one cut-tile asset id, such as sp-en-blocks-a4-p07-c02")
        if name == "propose":
            sp.add_argument("--tile", default=None, help="only this cut-tile asset id")
        sp.set_defaults(func=fn)
    args = ap.parse_args(argv)
    try:
        return args.func(args)
    except ValueError as error:
        print(f"error: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
