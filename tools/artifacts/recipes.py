"""Ingest recipes: spec/ingest/<game>.recipe.json is the single source for how a
catalogued printable role is cut, analyzed and promoted. See
DOCS/artifacts/ingestion.md."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path


def repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


@lru_cache(maxsize=None)
def recipes(root: Path | None = None) -> tuple[dict, ...]:
    base = (root or repo_root()) / "spec" / "ingest"
    loaded = []
    for path in sorted(base.glob("*.recipe.json")):
        recipe = json.loads(path.read_text(encoding="utf-8"))
        if recipe.get("game") != path.name.removesuffix(".recipe.json"):
            raise ValueError(f"{path.name}: game must match the file name")
        loaded.append(recipe)
    return tuple(loaded)


def recipe_for_game(game: str) -> dict:
    for recipe in recipes():
        if recipe["game"] == game:
            return recipe
    raise ValueError(f"no ingest recipe for game {game!r}; add spec/ingest/{game}.recipe.json")


def profile_for(item: dict) -> dict:
    """The recipe profile for a source-catalog item (by its game and role)."""
    for profile in recipe_for_game(item["game"])["profiles"]:
        if profile["role"] == item["role"]:
            return profile
    raise ValueError(f"role {item['role']!r} of {item['id']} has no profile in spec/ingest/{item['game']}.recipe.json")


def role_profile(role: str) -> dict:
    """The profile for a role in any recipe (role profiles agree across games)."""
    for recipe in recipes():
        for profile in recipe["profiles"]:
            if profile["role"] == role:
                return profile
    raise ValueError(f"role {role!r} has no profile in spec/ingest/*.recipe.json")


def core_artifacts() -> tuple[str, ...]:
    return tuple(artifact for recipe in recipes() for artifact in recipe["core"])
