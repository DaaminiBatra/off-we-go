"""Travel between cities/countries: mode choice, duration and cost estimates.

There is no free global train/flight API, so these are transparent estimates
(always labelled "estimate" in the UI). Costs are per person, in INR, and are
converted to the trip's currencies by the planner.
"""

from __future__ import annotations

import datetime as dt
from zoneinfo import ZoneInfo

from .geo import haversine_km

MODE_ICON = {"flight": "✈️", "train": "🚆", "bus": "🚌", "car": "🚗", "cab": "🚕"}


def choose_mode(km: float, same_country: bool, transport_pref: str) -> str:
    if not same_country or km > 1200:
        return "flight"
    road_hours = km * 1.35 / 48
    if road_hours > 9:  # nobody wants a 10+ hour cab ride: train for public-transport fans, else fly
        return "train" if transport_pref in ("public", "walking") else "flight"
    if km > 600:
        return "train" if transport_pref in ("public", "walking") else "flight"
    if transport_pref == "car":
        return "car"
    if transport_pref == "cab":
        return "cab"
    return "train" if km > 250 else "bus"


def leg_estimate(a: dict, b: dict, transport_pref: str, group_size: int) -> dict:
    """a/b: {name, lat, lng, country, tz}. Duration minutes and per-person INR cost."""
    km = haversine_km(a["lat"], a["lng"], b["lat"], b["lng"])
    mode = choose_mode(km, a["country"] == b["country"], transport_pref)
    road_km = km * 1.35
    if mode == "flight":
        minutes = int(km / 750 * 60 + 150)  # +2.5h airport transfers, security, boarding
        cost = 2500 + 4.0 * km if a["country"] == b["country"] else 4000 + 3.2 * km
    elif mode == "train":
        minutes = int(km * 1.2 / 55 * 60 + 30)
        cost = 1.6 * km * 1.2
    elif mode == "bus":
        minutes = int(road_km / 42 * 60 + 20)
        cost = 1.9 * road_km
    else:  # car / cab: cost is per vehicle, split across the group (max 4 per car)
        minutes = int(road_km / 48 * 60 + 15)
        per_vehicle = (16 if mode == "cab" else 11) * road_km
        cost = per_vehicle / max(1, min(group_size, 4))
    return {"mode": mode, "icon": MODE_ICON[mode], "km": round(km if mode == "flight" else road_km),
            "minutes": minutes, "cost_inr": round(cost), "estimate": True,
            "from": a["name"], "to": b["name"]}


def arrival_local(depart_local: dt.datetime, minutes: int, from_tz: str, to_tz: str) -> dt.datetime:
    """Convert a local departure + duration into local arrival time (handles time zones)."""
    dep = depart_local.replace(tzinfo=ZoneInfo(from_tz))
    arr = dep + dt.timedelta(minutes=minutes)
    return arr.astimezone(ZoneInfo(to_tz)).replace(tzinfo=None)
