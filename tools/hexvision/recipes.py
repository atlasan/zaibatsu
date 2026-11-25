"""Which hexvision analyzer an artifact uses, read from the ingest recipes
(spec/ingest/<game>.recipe.json) via the source catalog. Kept independent of
tools/artifacts so hexvision stays a standalone consumer. See
DOCS/artifacts/ingestion.md."""

from __future__ import annotations

import json
import os

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _read(path: str) -> dict:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def analyzer_for(artifact_id: str, repo: str = REPO) -> str:
    """The recipe analyzer for a catalogued artifact id, e.g. "block"."""
    catalog = _read(os.path.join(repo, "DOCS", "artifacts", "source-catalog.json"))
    item = next((a for a in catalog["assets"] if a["id"] == artifact_id), None)
    if item is None:
        raise ValueError(f"unknown source artifact {artifact_id!r} (not in DOCS/artifacts/source-catalog.json)")
    recipe_path = os.path.join(repo, "spec", "ingest", f"{item['game']}.recipe.json")
    if not os.path.exists(recipe_path):
        raise ValueError(f"no ingest recipe for game {item['game']!r}: {recipe_path}")
    profile = next((p for p in _read(recipe_path)["profiles"] if p["role"] == item["role"]), None)
    if profile is None or "analyzer" not in profile:
        raise ValueError(f"{artifact_id}: role {item['role']!r} declares no hexvision analyzer in {recipe_path}")
    return profile["analyzer"]
