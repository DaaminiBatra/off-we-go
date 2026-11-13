"""Google Maps URLs (no API key needed).

Docs: https://developers.google.com/maps/documentation/urls/get-started
A directions URL holds an origin, a destination and a limited number of
waypoints (we keep to 8 to stay safe on mobile), so long days are split into
several consecutive links that chain together.
"""

from __future__ import annotations

from urllib.parse import urlencode

MAX_WAYPOINTS = 8
TRAVEL_MODE = {"walking": "walking", "public": "transit", "cab": "driving", "car": "driving"}


def place_url(name: str, lat: float, lng: float) -> str:
    # Coordinates make the pin exact even when names are ambiguous ("Shiv Mandir")
    return "https://www.google.com/maps/search/?" + urlencode({"api": 1, "query": f"{lat},{lng}"})


def route_urls(points: list[tuple[float, float]], mode: str) -> list[str]:
    """Split an ordered list of stops into chained directions links."""
    if len(points) < 2:
        return []
    per_link = MAX_WAYPOINTS + 2
    urls = []
    i = 0
    while i < len(points) - 1:
        chunk = points[i:i + per_link]
        params = {
            "api": 1,
            "origin": f"{chunk[0][0]},{chunk[0][1]}",
            "destination": f"{chunk[-1][0]},{chunk[-1][1]}",
            "travelmode": TRAVEL_MODE.get(mode, "driving"),
        }
        if len(chunk) > 2:
            params["waypoints"] = "|".join(f"{a},{b}" for a, b in chunk[1:-1])
        urls.append("https://www.google.com/maps/dir/?" + urlencode(params))
        i += per_link - 1  # next link starts where this one ended
    return urls


def restaurants_near_url(lat: float, lng: float) -> str:
    return "https://www.google.com/maps/search/?" + urlencode({"api": 1, "query": f"restaurants near {lat},{lng}"})
