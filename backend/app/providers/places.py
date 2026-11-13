"""Candidate places per city.

Demo cities -> seeded data. Other cities -> OpenStreetMap (Overpass) + tagging,
stored in the database so each city is fetched only once.
"""

from __future__ import annotations

import copy
import logging

from .. import db
from ..config import settings
from ..data.catalog import city_by_id, country_by_code
from ..data.demo_places import DEMO_CITIES
from ..services.tagging import tag_places
from .http import request_json

log = logging.getLogger(__name__)

OVERPASS_URLS = ["https://overpass-api.de/api/interpreter",
                 "https://overpass.kumi.systems/api/interpreter"]


class NeedsLiveData(RuntimeError):
    """City has no demo data and live data isn't configured."""


def _overpass_query(lat: float, lng: float, radius_m: int = 12000) -> str:
    a = f"(around:{radius_m},{lat},{lng})"
    return f"""[out:json][timeout:40];
(
  nwr["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|theme_park|aquarium|artwork)$"]["name"]{a};
  nwr["historic"~"^(castle|fort|monument|palace|ruins|archaeological_site|city_gate|temple)$"]["name"]{a};
  nwr["leisure"~"^(park|nature_reserve|garden)$"]["name"]["wikidata"]{a};
  nwr["natural"~"^(waterfall|beach|peak)$"]["name"]{a};
  nwr["amenity"="place_of_worship"]["name"]["wikidata"]{a};
  nwr["amenity"="marketplace"]["name"]{a};
  nwr["amenity"~"^(restaurant|cafe)$"]["name"]{a};
);
out center tags 400;"""


def _veg_from_tags(tags: dict) -> str:
    if tags.get("diet:vegetarian") == "only" or tags.get("diet:vegan") == "only":
        return "pure_veg"
    if tags.get("diet:vegetarian") in ("yes", "limited"):
        return "veg_friendly"
    return "unknown"


async def fetch_osm(city: dict) -> tuple[list[dict], list[dict]]:
    query = _overpass_query(city["lat"], city["lng"])
    last = None
    for url in OVERPASS_URLS:
        try:
            data = await request_json("POST", url, data={"data": query}, retries=2, backoff=3)
            break
        except Exception as exc:
            last = exc
    else:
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
    stored = await db.city_places(city_id)
    if stored:
        return ([p for p in stored if p["kind"] == "attraction"],
                [p for p in stored if p["kind"] == "restaurant"], "osm")
    country = country_by_code(city["country"])
    raw, food = await fetch_osm(city)
    if not raw:
        raise NeedsLiveData(city["name"])
    tagged = await tag_places(raw, city["name"], country["name"], country["currency"])
    await db.store_places(city_id, tagged + food)
    return tagged, food, "osm"
