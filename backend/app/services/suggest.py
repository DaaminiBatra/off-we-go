"""'Help me pick cities': a sensible multi-city route for a country + number of days."""

from __future__ import annotations

from ..data.catalog import ORIGINS, country_by_code
from .geo import haversine_km


def suggest_route(country_code: str, days: int, themes: dict[str, int], origin: str | None) -> dict:
    country = country_by_code(country_code)
    if not country:
        raise ValueError("Unknown country")
    cities = [{**c, "region": r["name"]} for r in country["regions"] for c in r["cities"]]
    total_w = sum(themes.values()) or 1

    def fit(c):
        prof = c.get("profile", {})
        s = sum(w * prof.get(k, 0) for k, w in themes.items()) / total_w if themes else 0.5
        return s + (0.15 if c.get("demo") else 0)  # demo cities work without keys

    # ~2.5 days per city feels right; fewer cities for short trips
    n = max(1, min(len(cities), round(days / 2.5)))
    ranked = sorted(cities, key=fit, reverse=True)
    picked = [ranked[0]]
    # prefer cities that are near what's already picked (keeps travel days short)
    while len(picked) < n:
        best = max((c for c in ranked if c not in picked),
                   key=lambda c: fit(c) - min(haversine_km(c["lat"], c["lng"], p["lat"], p["lng"]) for p in picked) / 900)
        picked.append(best)
    # order as a path starting nearest to the origin
    start = ORIGINS.get(origin or "", {"lat": picked[0]["lat"], "lng": picked[0]["lng"]})
    route, pos = [], (start["lat"], start["lng"])
    remaining = picked[:]
    while remaining:
        nxt = min(remaining, key=lambda c: haversine_km(pos[0], pos[1], c["lat"], c["lng"]))
        route.append(nxt)
        remaining.remove(nxt)
        pos = (nxt["lat"], nxt["lng"])
    reasons = []
    for c in route:
        prof = c.get("profile", {})
        best = sorted(prof.items(), key=lambda kv: -kv[1] * themes.get(kv[0], 1))[:2]
        reasons.append({"id": c["id"], "name": c["name"], "region": c["region"], "demo": c.get("demo", False),
                        "why": "Great for " + " & ".join(k.replace("_", " ") for k, _ in best)})
    return {"country": country_code, "days": days, "cities": reasons}
