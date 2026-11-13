"""Turn raw OpenStreetMap features into tagged, plannable places.

1. Heuristic tags from OSM keys (always available, used as fallback).
2. Gemini refines theme scores, visit duration, effort, crowd, cost and a blurb.
Results are cached per place so the free-tier LLM is called once per place.
"""

from __future__ import annotations

import logging

from .. import db
from ..providers.llm import get_llm

log = logging.getLogger(__name__)

THEMES = ["adventure", "history", "nature", "food", "art", "markets",
          "nightlife", "wellness", "photography", "quirky", "hidden_gems"]

# osm (key, value) -> (theme scores, duration, indoor, category)
_RULES: list[tuple[str, str | None, dict[str, float], int, bool, str]] = [
    ("tourism", "museum", {"history": .8, "art": .5}, 90, True, "museum"),
    ("tourism", "gallery", {"art": 1.0}, 60, True, "art"),
    ("tourism", "viewpoint", {"photography": .9, "nature": .5}, 40, False, "viewpoint"),
    ("tourism", "zoo", {"nature": .6, "quirky": .4}, 150, False, "nature"),
    ("tourism", "theme_park", {"adventure": .7, "quirky": .6}, 240, False, "adventure"),
    ("tourism", "aquarium", {"nature": .6, "quirky": .4}, 90, True, "nature"),
    ("tourism", "artwork", {"art": .8, "photography": .5, "hidden_gems": .4}, 20, False, "art"),
    ("tourism", "attraction", {"photography": .5, "history": .3}, 60, False, "sight"),
    ("historic", None, {"history": .9, "photography": .5}, 60, False, "history"),
    ("leisure", "park", {"nature": .7, "wellness": .3}, 60, False, "nature"),
    ("leisure", "nature_reserve", {"nature": 1.0, "adventure": .4}, 150, False, "nature"),
    ("leisure", "garden", {"nature": .7, "photography": .4}, 45, False, "nature"),
    ("natural", "waterfall", {"nature": .9, "photography": .7, "adventure": .3}, 90, False, "nature"),
    ("natural", "beach", {"nature": .8, "wellness": .4}, 120, False, "nature"),
    ("natural", "peak", {"nature": .7, "adventure": .7, "photography": .7}, 180, False, "nature"),
    ("amenity", "place_of_worship", {"history": .6, "wellness": .7}, 40, True, "spiritual"),
    ("amenity", "marketplace", {"markets": 1.0, "food": .5}, 75, False, "market"),
    ("amenity", "theatre", {"art": .8, "nightlife": .5}, 150, True, "art"),
    ("amenity", "nightclub", {"nightlife": 1.0}, 150, True, "nightlife"),
    ("amenity", "bar", {"nightlife": .8}, 90, True, "nightlife"),
    ("shop", "mall", {"markets": .8}, 120, True, "market"),
]


def heuristic_tags(raw: dict) -> dict:
    tags = raw.get("tags", {})
    themes = {t: 0.0 for t in THEMES}
    duration, indoor, category = 60, False, "sight"
    preset = raw.get("preset")
    if preset:  # e.g. Wikipedia fallback already classified the place
        for k, v in preset["themes"].items():
            themes[k] = v
        duration, indoor, category = preset["duration"], preset["indoor"], preset["category"]
    for key, val, scores, dur, ind, cat in ([] if preset else _RULES):
        if key in tags and (val is None or tags[key] == val):
            for k, v in scores.items():
                themes[k] = max(themes[k], v)
            duration, indoor, category = dur, ind, cat
            break
    famous = bool(tags.get("wikidata") or tags.get("wikipedia"))
    popularity = 0.8 if famous else 0.4
    if not famous:
        themes["hidden_gems"] = max(themes["hidden_gems"], 0.5)
    wiki = None
    if tags.get("wikipedia", "").startswith("en:"):
        wiki = tags["wikipedia"][3:]
    fee = tags.get("fee") == "yes"
    return {
        "id": raw["id"], "kind": "attraction", "name": raw["name"], "lat": raw["lat"],
        "lng": raw["lng"], "themes": themes, "duration": duration,
        "hours": tags.get("opening_hours"), "cost": 0, "fee_unknown": fee,
        "effort": 0.6 if category in ("nature", "adventure") else 0.3,
        "crowd": 0.7 if famous else 0.3, "indoor": indoor, "popularity": popularity,
        "golden": "sunset" if category == "viewpoint" else None, "wiki": wiki,
        "blurb": tags.get("description", ""), "category": category,
        "hours_verified": bool(tags.get("opening_hours")),
    }


PROMPT = """You are tagging tourist places for a trip-planning optimizer.
City: {city}, country: {country}. Local currency: {currency}.
For EACH place below return an object with:
  id (copy exactly), themes (object with keys {themes} each 0..1),
  duration (typical visit minutes, 15-300), effort (0..1 physical effort),
  crowd (0..1), indoor (bool), popularity (0..1 how famous for tourists),
  cost (typical entry fee per adult in {currency}, 0 if free),
  golden ("sunrise" | "sunset" | null - only if it is a classic sunrise/sunset spot),
  hours (typical opening hours in OpenStreetMap opening_hours syntax like "Mo-Su 09:00-17:00", or null if unsure),
  blurb (one friendly sentence, max 18 words, no made-up facts).
Return JSON: {{"places": [ ... ]}}.
Places:
{items}
"""


async def tag_places(raw_places: list[dict], city: str, country: str, currency: str) -> list[dict]:
    """Heuristic tags, refined by the LLM in batches when available."""
    base = {p["id"]: heuristic_tags(p) for p in raw_places}
    llm = get_llm()
    if not llm.available:
        return list(base.values())
    todo = []
    for pid, p in base.items():
        cached = await db.cache_get(f"tag:{pid}")
        if cached:
            p.update(cached)
        else:
            todo.append(raw_places[[r["id"] for r in raw_places].index(pid)])
    for i in range(0, len(todo), 20):
        batch = todo[i:i + 20]
        items = "\n".join(
            f'- id={r["id"]} | {r["name"]} | osm: ' +
            ", ".join(f"{k}={v}" for k, v in r.get("tags", {}).items()
                      if k in ("tourism", "historic", "amenity", "leisure", "natural", "shop", "cuisine", "description"))
            for r in batch)
        try:
            data = await llm.generate_json(PROMPT.format(
                city=city, country=country, currency=currency, themes=", ".join(THEMES), items=items))
            for t in data.get("places", []):
                pid = t.get("id")
                if pid not in base:
                    continue
                clean = _clean(t)
                if base[pid].get("hours_verified"):
                    clean.pop("hours", None)
                base[pid].update(clean)
                await db.cache_set(f"tag:{pid}", clean, ttl_hours=24 * 90)
        except Exception as exc:
            log.warning("LLM tagging failed for a batch, keeping heuristics: %s", exc)
    return list(base.values())


def _clip(v, lo, hi, default):
    try:
        return max(lo, min(hi, float(v)))
    except (TypeError, ValueError):
        return default


def _clean(t: dict) -> dict:
    themes = t.get("themes") or {}
    out = {
        "themes": {k: _clip(themes.get(k), 0, 1, 0.0) for k in THEMES},
        "duration": int(_clip(t.get("duration"), 15, 300, 60)),
        "effort": _clip(t.get("effort"), 0, 1, 0.3),
        "crowd": _clip(t.get("crowd"), 0, 1, 0.5),
        "indoor": bool(t.get("indoor", False)),
        "popularity": _clip(t.get("popularity"), 0, 1, 0.5),
        "cost": _clip(t.get("cost"), 0, 1e7, 0),
        "golden": t.get("golden") if t.get("golden") in ("sunrise", "sunset") else None,
        "ai_tagged": True,
    }
    from .hours import parse_opening_hours
    if isinstance(t.get("hours"), str) and parse_opening_hours(t["hours"]) is not None:
        out["hours"] = t["hours"]  # AI estimate - still shown as "hours unverified"
    if isinstance(t.get("blurb"), str) and t["blurb"].strip():
        out["blurb"] = t["blurb"].strip()[:160]
    return out
