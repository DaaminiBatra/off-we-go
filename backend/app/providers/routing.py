"""Travel times between places.

Live: OpenRouteService matrix + directions (walking / driving).
Fallback & demo: distance-based estimates with per-mode speeds and detour factors.
Public transport is always an estimate (no free global transit router) and is
labelled as such in the UI.
"""

from __future__ import annotations

import hashlib
import json
import logging

from .. import db
from ..config import OFFLINE, settings
from ..services.geo import haversine_km
from .http import UpstreamError, request_json

log = logging.getLogger(__name__)

# effective km/h, road detour factor, fixed overhead minutes per leg
MODES = {
    "walking": (4.5, 1.3, 0),
    "public": (16.0, 1.4, 8),
    "cab": (22.0, 1.35, 4),
    "car": (26.0, 1.35, 5),
}
# Heavy-traffic cities drive slower
TRAFFIC = {"bangkok": 0.75, "jaipur": 0.9, "tokyo": 0.8, "dubai": 1.1}
ORS_PROFILE = {"walking": "foot-walking", "cab": "driving-car", "car": "driving-car"}


def leg_minutes_estimate(a: tuple[float, float], b: tuple[float, float], mode: str, city_id: str = "") -> int:
    if a == b:
        return 0
    km = haversine_km(a[0], a[1], b[0], b[1])
    # Walking more than ~2.5 km isn't realistic: switch to a cab-like estimate
    if mode == "walking" and km * 1.3 > 2.5:
        mode = "cab"
    speed, detour, overhead = MODES.get(mode, MODES["cab"])
    if mode in ("cab", "car"):
        speed *= TRAFFIC.get(city_id, 1.0)
    return max(3, int(round(km * detour / speed * 60 + overhead)))


def effective_mode(a: tuple[float, float], b: tuple[float, float], mode: str) -> str:
    """The mode actually used for a leg (long walks become a short cab ride)."""
    if mode == "walking" and haversine_km(a[0], a[1], b[0], b[1]) * 1.3 > 2.5:
        return "cab"
    return mode


def leg_km(a: tuple[float, float], b: tuple[float, float], mode: str) -> float:
    speed, detour, _ = MODES.get(mode, MODES["cab"])
    return haversine_km(a[0], a[1], b[0], b[1]) * detour


def _key(prefix: str, payload: object) -> str:
    return prefix + hashlib.sha1(json.dumps(payload, sort_keys=True).encode()).hexdigest()


async def _ors(path: str, body: dict) -> dict:
    """Call ORS on the new heigit base URL, falling back to the legacy host."""
    headers = {"Authorization": settings.ors_api_key, "Content-Type": "application/json"}
    bases = [settings.ors_base_url.rstrip("/"), "https://api.openrouteservice.org"]
    last: Exception | None = None
    for base in dict.fromkeys(bases):
        try:
            return await request_json("POST", f"{base}{path}", json=body, headers=headers, retries=2)
        except UpstreamError as exc:
            last = exc
    raise UpstreamError(str(last))


async def travel_matrix(points: list[tuple[float, float]], mode: str, city_id: str = "") -> tuple[list[list[int]], bool]:
    """Minutes matrix and whether it is an estimate."""
    n = len(points)
    est = [[leg_minutes_estimate(points[i], points[j], mode, city_id) for j in range(n)] for i in range(n)]
    profile = ORS_PROFILE.get(mode)
    if not settings.live_routing or OFFLINE.get() or profile is None or n < 2 or n > 50:
        return est, True
    key = _key("orsm:", {"p": [(round(a, 5), round(b, 5)) for a, b in points], "m": profile})
    cached = await db.cache_get(key)
    if cached:
        return cached, False
    try:
        data = await _ors(f"/v2/matrix/{profile}", {
            "locations": [[lng, lat] for lat, lng in points], "metrics": ["duration"]})
        mins = [[int(round((v if v is not None else est[i][j] * 60) / 60)) if i != j else 0
                 for j, v in enumerate(row)] for i, row in enumerate(data["durations"])]
        # ORS returns None for unreachable pairs; we fell back to estimates above.
        if mode == "walking":  # long walks still become (estimated) cab rides
            for i in range(n):
                for j in range(n):
                    if effective_mode(points[i], points[j], "walking") != "walking":
                        mins[i][j] = est[i][j]
        await db.cache_set(key, mins, ttl_hours=24 * 30)
        return mins, False
    except Exception as exc:
        log.warning("ORS matrix failed, using estimates: %s", exc)
        return est, True


async def route_geometry(points: list[tuple[float, float]], mode: str) -> list[list[float]] | None:
    """Road geometry [[lng, lat], ...] for a day's route, or None (UI draws curves)."""
    profile = ORS_PROFILE.get(mode)
    if not settings.live_routing or OFFLINE.get() or profile is None or len(points) < 2:
        return None
    key = _key("orsd:", {"p": [(round(a, 5), round(b, 5)) for a, b in points], "m": profile})
    cached = await db.cache_get(key)
    if cached:
        return cached
    try:
        # radiuses=-1: snap each stop to the nearest road however far (e.g. a palace in a lake)
        data = await _ors(f"/v2/directions/{profile}/geojson",
                          {"coordinates": [[lng, lat] for lat, lng in points],
                           "radiuses": [-1] * len(points)})
        coords = data["features"][0]["geometry"]["coordinates"]
        await db.cache_set(key, coords, ttl_hours=24 * 30)
        return coords
    except Exception as exc:
        log.warning("ORS directions failed: %s", exc)
        return None
