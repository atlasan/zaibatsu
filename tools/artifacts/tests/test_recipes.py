from __future__ import annotations

import json
import unittest

from tools.artifacts.pipeline import DETECTORS
from tools.artifacts.recipes import core_artifacts, profile_for, recipes, repo_root

# The role tables hard-coded in tools/artifacts/__main__.py before ingest
# recipes existed. The recipes must reproduce them exactly.
LEGACY_KIND = {
    "blocks-a4": "block", "blocks-letter": "block", "action-cards": "action-card",
    "control-cards": "control-card", "pawns": "pawn", "markers": "marker",
    "chaos-card": "chaos-card", "block-backs": "block-back", "card-backs": "card-back",
    "token-and-minihex-backs": "token-back",
}
LEGACY_SHEET = {"blocks-a4": "block-sheet", "blocks-letter": "block-sheet",
                "pawns": "pawn-sheet", "markers": "marker-sheet"}
LEGACY_CORE = {
    "sp-en-blocks-a4", "sp-en-pawns", "sp-en-markers", "sp-en-action-cards", "sh-en-action-cards",
    "sp-en-control-cards", "sh-en-control-cards", "sh-en-blocks-a4", "sh-en-pawns", "sh-en-markers",
}
DOCUMENT_ROLES = {"readme", "rulebook", "release-archive", "updates"}


def legacy_detector(role: str) -> str:
    if role in {"blocks-a4", "blocks-letter"}:
        return "block-hex"
    if role in {"pawns", "markers"}:
        return "page-content"
    return "grid"


def catalog() -> list[dict]:
    return json.loads((repo_root() / "DOCS" / "artifacts" / "source-catalog.json").read_text(encoding="utf-8"))["assets"]


class RecipeTests(unittest.TestCase):
    def test_every_printable_catalog_artifact_has_a_profile_matching_legacy_tables(self):
        for item in catalog():
            if item["role"] in DOCUMENT_ROLES:
                continue
            profile = profile_for(item)
            kind = LEGACY_KIND.get(item["role"], item["role"])
            self.assertEqual(profile["kind"], kind, item["id"])
            self.assertEqual(profile["detector"], legacy_detector(item["role"]), item["id"])
            self.assertEqual(profile["sheetKind"], LEGACY_SHEET.get(item["role"], f"{kind}-sheet"), item["id"])

    def test_core_refresh_set_is_unchanged_and_catalogued(self):
        self.assertEqual(set(core_artifacts()), LEGACY_CORE)
        ids = {item["id"] for item in catalog()}
        self.assertTrue(set(core_artifacts()) <= ids)

    def test_recipe_schema_detectors_match_the_registry(self):
        schema = json.loads((repo_root() / "spec" / "schema" / "ingest-recipe.schema.json").read_text(encoding="utf-8"))
        self.assertEqual(sorted(schema["$defs"]["profile"]["properties"]["detector"]["enum"]), sorted(DETECTORS))

    def test_recipes_conform_to_schema_and_cover_each_game(self):
        import jsonschema
        schema = json.loads((repo_root() / "spec" / "schema" / "ingest-recipe.schema.json").read_text(encoding="utf-8"))
        for recipe in recipes():
            jsonschema.validate(recipe, schema)
            roles = [profile["role"] for profile in recipe["profiles"]]
            self.assertEqual(len(roles), len(set(roles)), recipe["game"])
        self.assertEqual({recipe["game"] for recipe in recipes()}, {item["game"] for item in catalog()})

    def test_unknown_role_fails_closed(self):
        with self.assertRaises(ValueError):
            profile_for({"id": "x", "game": "speedrunners", "role": "rulebook"})


if __name__ == "__main__":
    unittest.main()
