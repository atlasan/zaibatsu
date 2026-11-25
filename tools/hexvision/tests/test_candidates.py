"""The vision candidate document hexvision writes conforms to
spec/schema/vision-candidate.schema.json, and the recipe-selected analyzers
match the registry."""

import json
import math
import os

import cv2
import jsonschema
import numpy as np

from hexvision import __main__ as cli
from hexvision.recipes import analyzer_for

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def _schema(name):
    with open(os.path.join(REPO, "spec", "schema", name), encoding="utf-8") as f:
        return json.load(f)


def _block_tile(path):
    circum = 300 / math.cos(math.radians(30))
    pts = np.array([(450 + circum * math.cos(math.radians(a)), 450 - circum * math.sin(math.radians(a)))
                    for a in (90, 30, -30, -90, -150, 150)], np.int32)
    img = np.zeros((900, 900, 4), np.uint8)
    cv2.fillPoly(img, [pts], (40, 120, 120, 255))
    cv2.polylines(img, [pts], True, (0, 0, 0, 255), 20)
    cv2.circle(img, (450, 450), 60, (255, 255, 255, 255), 6)
    cv2.imwrite(str(path), img)


def _card(path):
    image = np.full((400, 280, 3), (65, 220, 220), np.uint8)
    cv2.rectangle(image, (30, 30), (250, 85), (0, 0, 0), -1)
    cv2.imwrite(str(path), image)


def _generate(tmp_path, asset, make, analyzer=None):
    png = tmp_path / "build" / asset / "png"
    png.mkdir(parents=True)
    make(png / f"{asset}-p01-c01.png")
    make(png / f"{asset}-p01-c02.png")
    argv = ["--asset", asset, "--build-dir", str(tmp_path / "build")]
    if analyzer:
        argv += ["--analyzer", analyzer]
    assert cli.main([*argv, "generate"]) == 0
    with open(tmp_path / "build" / asset / "hexvision" / f"{asset}.vision.json", encoding="utf-8") as f:
        return json.load(f)


def test_block_candidates_conform_to_schema(tmp_path):
    doc = _generate(tmp_path, "sp-en-blocks-a4", _block_tile)
    assert doc["kind"] == "block"
    jsonschema.validate(doc, _schema("vision-candidate.schema.json"))


def test_action_card_candidates_conform_to_schema(tmp_path):
    doc = _generate(tmp_path, "sp-en-action-cards", _card)
    assert doc["kind"] == "action-card"
    assert doc["duplicateGroups"] == [["sp-en-action-cards-p01-c01", "sp-en-action-cards-p01-c02"]]
    jsonschema.validate(doc, _schema("vision-candidate.schema.json"))


def test_analyzer_override_and_unknown_artifact(tmp_path):
    doc = _generate(tmp_path, "custom-blocks", _block_tile, analyzer="block")
    assert doc["kind"] == "block"
    assert cli.main(["--asset", "not-catalogued", "--build-dir", str(tmp_path / "build"), "generate"]) == 2


def test_recipes_select_registered_analyzers():
    enum = _schema("ingest-recipe.schema.json")["$defs"]["profile"]["properties"]["analyzer"]["enum"]
    assert sorted(enum) == sorted(cli.ANALYZERS)
    assert analyzer_for("sp-en-blocks-a4") == "block"
    assert analyzer_for("sh-en-blocks-letter") == "block"
    assert analyzer_for("sh-en-action-cards") == "action-card"


def test_card_scores_aggregate_rows():
    from hexvision.eval import card_scores
    rows = [
        {"activates": [["move"], ["move"], True], "slot": ["brain", ["brain"], True], "titleInOCR": True},
        {"activates": [["delete"], [], False], "slot": [None, [], None], "titleInOCR": False},
    ]
    assert card_scores(rows) == {"cards": 2, "activatesRecall": 0.5, "slotAcc": 1.0, "titleInOCR": 0.5}
    assert card_scores([])["activatesRecall"] is None
