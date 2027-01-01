"""Read printed symbols and card fields from the vector paths and text layer (T-VISION-003, T-VISION-004).

The sheets reuse one drawing for each icon, so an icon is recognised by its path
signature: the kinds of its segments, its fill and its size. Dice are read by
counting the pips inside each die outline. Card words come from the PDF text layer.

Results are proposals for review. Nothing here writes ``spec/data``.
"""

from __future__ import annotations

import math
import re
from typing import NamedTuple

BLACK, WHITE, TEAL = (0.0, 0.0, 0.0), (1.0, 1.0, 1.0), (0.45, 0.95, 0.91)
SHIELD, BARE = BLACK, (0.0, 0.73, 0.7)
CARD_ORIGIN, CARD_SIZE = (36, 18), (180, 252)
SLOTS = ("add-on", "gadget", "weapon", "armor", "module", "mission")
# Card icons by their full signature: segment count, width, height, fill.
MOVEMENT_ICON = (4, 20.4, 20.4, WHITE)
COST_ICON = (36, 13.0, 14.6, BLACK)
ABILITY_ICONS = {"delete": (2, 8.4, 1.0, BLACK), "reboot": (6, 12.3, 3.7, BLACK)}


class Mark(NamedTuple):
    kinds: str
    width: float
    height: float
    fill: tuple[float, ...] | None
    x: float
    y: float

    @property
    def signature(self) -> tuple:
        return (sum(2 if kind == "r" else 1 for kind in self.kinds), self.width, self.height, self.fill)


def marks(drawings: list[dict]) -> list[Mark]:
    out = []
    for drawing in drawings:
        rect, fill = drawing["rect"], drawing.get("fill")
        out.append(Mark("".join(item[0][0] for item in drawing["items"]), round(rect.width, 1), round(rect.height, 1),
                        tuple(round(c, 2) for c in fill) if fill else None, (rect.x0 + rect.x1) / 2, (rect.y0 + rect.y1) / 2))
    return out


def _pips(found: list[Mark], face: tuple[float, float], reach: float, faces: list[tuple[float, float]]) -> int:
    """Distinct pips within reach of a die face and closer to it than to any other face."""
    return len({(round(m.x), round(m.y)) for m in found if math.dist((m.x, m.y), face) < reach
                and min(faces, key=lambda other: math.dist((m.x, m.y), other)) == face})


def ice(found: list[Mark]) -> dict:
    """The faces of the ICE dice and whether they are Black ICE; positions are relative to the tile centre.

    An ICE die is drawn as a cube whose pips stand on the side that points at the centre of the tile.
    """
    dice = [m for m in found if m.kinds == "lc" * 6 and m.fill == TEAL and 20 < m.width < 45]
    pips = [m for m in found if m.fill == BLACK and 20 <= len(m.kinds) <= 27 and 4 < math.hypot(m.width, m.height) < 8]
    black = [m for m in found if m.kinds == "lc" * 12 and m.fill == BLACK and 30 < m.width < 34]
    faces = []
    for die in dice:
        inward = 1 - 0.31 * die.width / math.hypot(die.x, die.y)
        faces.append((die.x * inward, die.y * inward))
    values = {_pips(pips, face, die.width * 0.45, faces) for face, die in zip(faces, dice)}
    return {"iceFaces": sorted({6} if black else values - {0}), "blackIce": bool(black)}


def defense_dice(found: list[Mark]) -> list[int]:
    """The values of the flat square dice printed in spaces."""
    dice = [m for m in found if m.kinds == "lc" * 4 and 30 < m.width < 70 and abs(m.width - m.height) < 0.3]
    dice = [d for i, d in enumerate(dice) if not any(math.dist((d.x, d.y), (o.x, o.y)) < 3 for o in dice[:i])]
    dots = [m for m in found if m.kinds == "cccc" and abs(m.width - m.height) < 0.2 and 3 < m.width < 12]
    centers = [(die.x, die.y) for die in dice]
    values = [_pips(dots, center, die.width * 0.6, centers) for center, die in zip(centers, dice)]
    return sorted(v for v in values if 1 <= v <= 6)


def drones(found: list[Mark]) -> int:
    return sum(m.signature == (8, 10.7, 10.7, WHITE) for m in found)


def block_symbols(found: list[Mark]) -> dict:
    return {**ice(found), "defenseDice": defense_dice(found), "drones": drones(found)}


def _along(span: dict) -> tuple:
    """Reading order: by text direction, then line, then position along the line."""
    dx, dy = span["direction"]
    return round(dx, 1), round(dy, 1), round((span["y"] * dx - span["x"] * dy) / 5), span["x"] * dx + span["y"] * dy


def _words(spans: list[dict]) -> str:
    # Titles are printed twice, as an outline and a fill.
    once = {(s["text"], round(s["x"]), round(s["y"])): s for s in spans}
    return re.sub(r"\s+", " ", " ".join(s["text"] for s in sorted(once.values(), key=_along))).strip().lower()


def card_fields(found: list[Mark], spans: list[dict]) -> dict:
    """Fields of one action card; ``found`` and ``spans`` hold positions relative to the card."""
    def count(signature: tuple) -> int:
        return sum(m.signature == signature for m in found)

    strip = _words([s for s in spans if s["direction"][0] < -0.9 and s["y"] > 205]).replace(" ", "").replace("-", "")
    slot = next((name for name in SLOTS if name.replace("-", "") in strip), None)
    shields = [sum(m.signature == (4 if m.kinds == "llll" else 2, 9.3, 1.5, fill) for m in found) for fill in (SHIELD, BARE)]
    ability = next((name for name, icon in ABILITY_ICONS.items() if count(icon)), "icebreaker")
    return {
        "activates": ability,
        "movement": count(MOVEMENT_ICON),
        "stealth": sum(m.kinds == "cccc" and m.fill == WHITE and abs(m.x - 160) < 4 and abs(m.y - 232) < 4 for m in found) > 1,
        "cost": count(COST_ICON),
        "slot": slot,
        "attachTo": next((name for name in ("enemy", "block", "pawn") if name in strip), None),
        "defense": {"shielded": shields[0], "unshielded": shields[1]} if any(shields) else None,
        "text": _words([s for s in spans if s["size"] > 7]),
    }


def pawn_fields(found: list[Mark], spans: list[dict]) -> dict:
    """Fields of the pawn on one control card: its row of six defense dice, slots, hire cost and class words."""
    dice, bare = (sum(m.signature == icon for m in found) for icon in ((8, 22.1, 22.1, BLACK), (8, 19.9, 19.9, WHITE)))
    text = _words(spans)
    return {
        "defense": {"shielded": dice - bare, "unshielded": bare},
        "slots": sorted(name for name in SLOTS if name.replace("-", "") in text.replace(" ", "").replace("-", "")),
        "hireCost": sum(m.signature == COST_ICON for m in found),
        "text": text,
    }


def _block_page(job: tuple[str, str, int]) -> dict[str, dict]:
    import fitz
    from .vector import page_tiles
    artifact, path, number = job
    with fitz.open(path) as document:
        page = document[number - 1]
        found, out = marks(page.get_drawings()), {}
        for tile in page_tiles(artifact, number, page):
            x0, y0, x1, y1 = tile.rect
            local = [m._replace(x=m.x - (x0 + x1) / 2, y=m.y - (y0 + y1) / 2) for m in found if m.width < 290]
            out[tile.asset] = block_symbols([m for m in local if _in_hexagon(m.x, m.y, (x1 - x0) / 2)])
    return out


def _in_hexagon(x: float, y: float, inradius: float) -> bool:
    return abs(x) < inradius and abs(x) / 2 + abs(y) * math.sqrt(3) / 2 < inradius


def _card_page(job: tuple[str, str, int], fields=card_fields) -> dict[str, dict]:
    import fitz
    artifact, path, number = job
    cells: dict[str, tuple[list, list]] = {}

    def cell(x: float, y: float):
        column, row = int((x - CARD_ORIGIN[0]) // CARD_SIZE[0]), int((y - CARD_ORIGIN[1]) // CARD_SIZE[1])
        if not (0 <= column < 3 and 0 <= row < 3):
            return None
        key = f"{artifact}-p{number:02}-c{row * 3 + column + 1:02}"
        return cells.setdefault(key, ([], [])), x - CARD_ORIGIN[0] - column * CARD_SIZE[0], y - CARD_ORIGIN[1] - row * CARD_SIZE[1]

    with fitz.open(path) as document:
        page = document[number - 1]
        for mark in marks(page.get_drawings()):
            place = cell(mark.x, mark.y)
            if place and mark.width < CARD_SIZE[0] + 5:
                place[0][0].append(mark._replace(x=place[1], y=place[2]))
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                for span in line["spans"]:
                    box = span["bbox"]
                    place = cell((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
                    if place and span["text"].strip():
                        place[0][1].append({"text": span["text"], "size": span["size"], "x": place[1], "y": place[2], "direction": line["dir"]})
    return {key: fields(*parts) for key, parts in cells.items()}


def _pawn_page(job: tuple[str, str, int]) -> dict[str, dict]:
    return _card_page(job, pawn_fields)


PAGE_READERS = {"blocks": _block_page, "cards": _card_page, "pawns": _pawn_page}


def read_symbols(artifact: str, kind: str, workers: int = 6) -> dict[str, dict] | None:
    """Symbols of every block, action card or control card (kind "blocks", "cards", "pawns") of a sheet, or None without the original."""
    from concurrent.futures import ProcessPoolExecutor
    import fitz
    from .vector import source_path
    path = source_path(artifact)
    if path is None:
        return None
    with fitz.open(path) as document:
        jobs = [(artifact, path, n + 1) for n in range(document.page_count)]
    with ProcessPoolExecutor(min(workers, len(jobs))) as pool:
        return {key: value for page in pool.map(PAGE_READERS[kind], jobs) for key, value in page.items()}


def _block_checks(read: dict, block: dict) -> dict[str, bool]:
    dice = sorted(d["value"] for s in block["spaces"] if s.get("modifier", {}).get("kind") == "defense" for d in s["modifier"].get("dice", []))
    return {
        "iceFaces": read["iceFaces"] == sorted(block.get("iceFaces", [])),
        "blackIce": read["blackIce"] == bool(block.get("blackIce")),
        "defenseDice": read["defenseDice"] == dice,
        "drones": read["drones"] == sum(s["type"] == "drone" for s in block["spaces"]),
    }


def _letters(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


def _shield_counts(dice: list[dict]) -> dict[str, int]:
    return {"shielded": sum(d["shielded"] for d in dice), "unshielded": sum(not d["shielded"] for d in dice)}


def _card_checks(read: dict, card: dict) -> dict[str, bool]:
    attach = card.get("attach", {})
    dice, text = attach.get("defenseOverride"), _letters(read["text"])
    return {
        "activates": [read["activates"]] == card.get("activates"),
        "movement": read["movement"] == card.get("movement", 0),
        "stealth": read["stealth"] == bool(card.get("movementStealth")),
        "cost": read["cost"] == attach.get("cost", 0),
        "slot": read["slot"] == attach.get("slot"),
        "attachTo": read["attachTo"] == attach.get("as"),
        "defense": read["defense"] == (_shield_counts(dice) if dice else None),
        "name": all(_letters(word) in text for word in card["name"].split()),
        "class": all(_letters(name) in text for name in card.get("class", [])),
    }


def _pawn_checks(read: dict, pawn: dict) -> dict[str, bool]:
    text = _letters(read["text"])
    return {
        "defense": read["defense"] == _shield_counts(pawn["defense"]),
        "slots": read["slots"] == sorted(pawn.get("slots", [])),
        "hireCost": read["hireCost"] == pawn.get("mercCost", 0),
        "class": all(_letters(name) in text for name in pawn.get("class", [])),
    }


CHECKS = {"blocks": _block_checks, "cards": _card_checks, "pawns": _pawn_checks}


def symbol_scorecard(read: dict[str, dict], records: list[dict], kind: str) -> dict:
    """How often each symbol equals the verified record that cites the asset."""
    fields: dict[str, int] = {}
    misses: dict[str, list[str]] = {}
    compared = 0
    for record in records:
        if record.get("provisional"):
            continue
        for asset in record.get("assetRefs", []):
            if asset not in read:
                continue
            compared += 1
            checks = CHECKS[kind](read[asset], record)
            for field, passed in checks.items():
                fields[field] = fields.get(field, 0) + passed
            if not all(checks.values()):
                misses[record["id"]] = [field for field, passed in checks.items() if not passed]
    return {"compared": compared, "fields": fields, "misses": misses}
