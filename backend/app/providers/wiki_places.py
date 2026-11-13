"""Fallback attraction source: Wikipedia articles near a city (keyless, CORS-friendly,
reliable from cloud hosts where public Overpass servers are often blocked).

Uses `generator=geosearch` with Wikidata short descriptions ("palace in Udaipur")
to keep real sights and drop stations, schools, districts etc.
"""

from __future__ import annotations

import re

from .http import request_json

API = "https://en.wikipedia.org/w/api.php"

SKIP = re.compile(
    r"\b(railway|station|airport|school|college|university|hospital|district|constituency|"
    r"tehsil|ward|bank|company|stadium|cricket|municipal|road|street|highway|bridge over|"
    r"neighbourhood|neighborhood|suburb|locality|village|town in|city in|census|election|"
    r"newspaper|cinema hall|shopping mall chain|hotel chain|office|court|police)\b", re.I)

# keyword in description/title -> (theme scores, minutes, indoor, category)
KEYS: list[tuple[str, dict[str, float], int, bool, str]] = [
    (r"palace|fort|fortress|castle|citadel|haveli", {"history": .95, "photography": .7, "art": .4}, 90, False, "history"),
    (r"museum", {"history": .7, "art": .7}, 90, True, "museum"),
    (r"gallery|art centre|art center", {"art": 1.0}, 60, True, "art"),
    (r"temple|mosque|church|cathedral|gurdwara|shrine|monastery|dargah|stupa|wat\b", {"history": .6, "wellness": .7, "photography": .4}, 45, True, "spiritual"),
    (r"lake|river|waterfall|falls|beach|island", {"nature": .9, "photography": .7}, 60, False, "nature"),
    (r"garden|park|reserve|sanctuary|forest|zoo", {"nature": .9, "wellness": .3}, 75, False, "nature"),
    (r"hill|peak|mountain|viewpoint|point\b", {"nature": .7, "photography": .9, "adventure": .4}, 60, False, "viewpoint"),
    (r"market|bazaar|bazar", {"markets": 1.0, "food": .5}, 75, False, "market"),
    (r"monument|memorial|tomb|mausoleum|cenotaph|chhatri|step ?well|baori|ruins|archaeolog", {"history": .9, "photography": .6}, 45, False, "history"),
    (r"theatre|theater|opera|concert", {"art": .8, "nightlife": .5}, 120, True, "art"),
]


def _tag(title: str, desc: str) -> tuple[dict[str, float], int, bool, str] | None:
    text = f"{title} {desc}"
    for pat, themes, dur, indoor, cat in KEYS:
        if re.search(pat, text, re.I):
            return themes, dur, indoor, cat
    return None


async def wiki_attractions(lat: float, lng: float, radius_m: int = 10000) -> list[dict]:
    data = await request_json("GET", API, params={
        "action": "query", "format": "json", "formatversion": 2,
        "generator": "geosearch", "ggscoord": f"{lat}|{lng}", "ggsradius": radius_m, "ggslimit": 150,
        "prop": "description|coordinates|pageprops", "ppprop": "wikibase_item",
        "colimit": "max",  # without this Wikipedia only returns coordinates for 10 pages
    }, retries=2)
    pages = data.get("query", {}).get("pages", [])
    out = []
    for p in pages:
        title, desc = p.get("title", ""), p.get("description", "") or ""
        coords = (p.get("coordinates") or [{}])[0]
        if "lat" not in coords or SKIP.search(f"{title} {desc}"):
            continue
        tagged = _tag(title, desc)
        if not tagged:
            continue
        themes, dur, indoor, cat = tagged
        out.append({
            "id": f"wiki-{p['pageid']}", "name": title, "lat": coords["lat"], "lng": coords["lon"],
            # Shape the tags like OSM so the shared tagging pipeline can use them
            "tags": {"wikipedia": f"en:{title}", "wikidata": (p.get("pageprops") or {}).get("wikibase_item", ""),
                     "description": desc},
            "preset": {"themes": themes, "duration": dur, "indoor": indoor, "category": cat},
        })
    return out
