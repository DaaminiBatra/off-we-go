"""Candidate places per city.

Demo cities -> seeded data. Other cities -> OpenStreetMap (Overpass) + tagging,
stored in the database so each city is fetched only once.
"""

from __future__ import annotations

import asyncio
import copy
import logging

from .. import db
from ..config import settings
from ..data.catalog import city_by_id, country_by_code
from ..data.demo_places import DEMO_CITIES
from ..services.tagging import heuristic_tags, tag_places
from .http import request_json
from .wiki_places import wiki_attractions

log = logging.getLogger(__name__)

OVERPASS_URLS = ["https://overpass-api.de/api/interpreter",
                 "https://overpass.private.coffee/api/interpreter",
                 "https://overpass.kumi.systems/api/interpreter"]
OVERPASS_TIMEOUT_S = 25
_city_locks: dict[str, asyncio.Lock] = {}
_background: set[asyncio.Task] = set()
LAST_OSM_ERRORS: list[str] = []


class NeedsLiveData(RuntimeError):
    """City has no demo data and live data isn't configured."""


class LiveDataUnavailable(RuntimeError):
    """OpenStreetMap couldn't be reached right now (busy public servers)."""


def _overpass_query(lat: float, lng: float, radius_m: int = 8000) -> str:
    a = f"(around:{radius_m},{lat},{lng})"
    return f"""[out:json][timeout:{OVERPASS_TIMEOUT_S}];
(
  nwr["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|theme_park|aquarium|artwork)$"]["name"]{a};
  nwr["historic"~"^(castle|fort|monument|palace|ruins|archaeological_site|city_gate|temple)$"]["name"]{a};
  nwr["leisure"~"^(park|nature_reserve|garden)$"]["name"]["wikidata"]{a};
  nwr["natural"~"^(waterfall|beach|peak)$"]["name"]{a};
  nwr["amenity"="place_of_worship"]["name"]["wikidata"]{a};
  nwr["amenity"="marketplace"]["name"]{a};
  nwr["amenity"~"^(restaurant|cafe)$"]["name"](around:3000,{lat},{lng});
);
out center tags 300;"""


def _veg_from_tags(tags: dict) -> str:
    if tags.get("diet:vegetarian") == "only" or tags.get("diet:vegan") == "only":
        return "pure_veg"
    if tags.get("diet:vegetarian") in ("yes", "limited"):
        return "veg_friendly"
    return "unknown"


async def fetch_osm(city: dict) -> tuple[list[dict], list[dict]]:
    query = _overpass_query(city["lat"], city["lng"])
    last = None
    errors = []
    for url in OVERPASS_URLS:
        try:
            data = await asyncio.wait_for(
                request_json("POST", url, data={"data": query}, retries=1), OVERPASS_TIMEOUT_S + 5)
            break
        except Exception as exc:
            last = exc
            errors.append(f"{url}: {type(exc).__name__} {exc}"[:300])
            log.warning("Overpass mirror failed: %s", errors[-1])
    else:
        LAST_OSM_ERRORS[:] = errors
        raise RuntimeError(f"Overpass unavailable: {last}")
    attractions, food = [], []
    seen = set()
    for el in data.get("elements", []):
        tags = el.get("tags", {})
        name = tags.get("name:en") or tags.get("name")
        lat = el.get("lat") or el.get("center", {}).get("lat")
        lng = el.get("lon") or el.get("center", {}).get("lon")
        if not name or lat is None or name.lower() in seen:
            continue
        seen.add(name.lower())
        pid = f"osm-{el['type'][0]}{el['id']}"
        if tags.get("amenity") in ("restaurant", "cafe"):
            is_cafe = tags.get("amenity") == "cafe"
            food.append({
                "id": pid, "kind": "restaurant", "name": name, "lat": lat, "lng": lng,
                "cuisine": tags.get("cuisine", "local").replace(";", ", ").replace("_", " "),
                "veg": _veg_from_tags(tags), "jain_ok": False,
                "tier": "budget" if is_cafe else "mid", "cost": None,
                "hours": tags.get("opening_hours"),
                "meals": ["breakfast", "cafe"] if is_cafe else ["lunch", "dinner"],
                "blurb": "",
            })
        else:
            attractions.append({"id": pid, "name": name, "lat": lat, "lng": lng, "tags": tags})
    # Famous first, then trim to keep the optimizer and the LLM budget small
    attractions.sort(key=lambda r: (0 if r["tags"].get("wikidata") else 1))
    return attractions[:45], food[:60]


async def get_city_places(city_id: str) -> tuple[list[dict], list[dict], str]:
    """(attractions, restaurants, source)."""
    if city_id in DEMO_CITIES and (settings.force_demo or not settings.live_places):
        d = DEMO_CITIES[city_id]
        return copy.deepcopy(d["places"]), copy.deepcopy(d["food"]), "demo"
    if city_id in DEMO_CITIES:
        # Curated demo data is richer than raw OSM for these cities - use it.
        d = DEMO_CITIES[city_id]
        return copy.deepcopy(d["places"]), copy.deepcopy(d["food"]), "curated"
    city = city_by_id(city_id)
    if city is None:
        raise KeyError(city_id)
    if not settings.live_places:
        raise NeedsLiveData(city["name"])
    lock = _city_locks.setdefault(city_id, asyncio.Lock())
    async with lock:  # one fetch per city, even if several people plan it at once
        stored = await db.city_places(city_id)
        if sum(1 for p in stored if p["kind"] == "attraction") >= 6:  # thin results get refetched
            return ([p for p in stored if p["kind"] == "attraction"],
                    [p for p in stored if p["kind"] == "restaurant"], "osm")
        country = country_by_code(city["country"])
        raw, food = [], []
        try:
            raw, food = await asyncio.wait_for(fetch_osm(city), 14)
        except Exception as exc:
            log.warning("OSM fetch failed for %s, trying Wikipedia: %s", city_id, exc)
        if len(raw) < 6:
            try:
                wiki = await wiki_attractions(city["lat"], city["lng"])
                raw = wiki if len(wiki) > len(raw) else raw  # never throw away what OSM found
            except Exception as exc:
                log.warning("Wikipedia fallback failed for %s: %s", city_id, exc)
        if not raw:
            raise LiveDataUnavailable(city["name"])
        if len(food) < 3:
            food = food + nearby_food_slots(raw)
        # Plan right away with quick rule-based tags; Gemini refines them in the background
        quick = [heuristic_tags(r) for r in raw]
        await db.store_places(city_id, quick + food)
        task = asyncio.create_task(_refine_tags(city_id, raw, food, city["name"], country))
        _background.add(task)
        task.add_done_callback(_background.discard)
        return quick, food, "osm"


def nearby_food_slots(attractions: list[dict], n: int = 8) -> list[dict]:
    """When no restaurant data is available, offer honest 'eat near X' slots that open a
    Google Maps restaurant search around that spot instead of inventing restaurant names."""
    out = []
    for a in attractions[:n]:
        out.append({
            "id": f"near-{a['id']}", "kind": "restaurant", "generic": True,
            "name": f"Local food near {a['name']}", "lat": a["lat"], "lng": a["lng"],
            "cuisine": "Pick any spot nearby", "veg": "unknown", "jain_ok": False, "tier": "any",
            "cost": None, "hours": "Mo-Su 07:00-23:00", "meals": ["breakfast", "lunch", "dinner", "cafe"],
            "blurb": "",
        })
    return out


async def _refine_tags(city_id: str, raw: list[dict], food: list[dict], city_name: str, country: dict) -> None:
    try:
        tagged = await tag_places(raw, city_name, country["name"], country["currency"])
        await db.store_places(city_id, tagged + food)
        log.info("Refined AI tags for %s (%d places)", city_id, len(tagged))
    except Exception as exc:
        log.warning("Background tagging failed for %s: %s", city_id, exc)
