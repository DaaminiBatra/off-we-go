"""Planner-agnostic itinerary checker.

Both planners (Off We Go and the LLM-only baseline) are converted into the same
neutral format and judged by exactly the same rules, data and travel-time model:

  closed      a place or restaurant visited outside its opening hours that weekday
  travel      not enough time to get between two stops, overlapping stops, or
              stops outside the day's usable window (e.g. before you arrive)
  budget      per-person total (stay + intercity + tickets + meals + local rides)
              above the traveller's maximum
  overpacked  more activities or strenuous stops than the chosen pace allows,
              or a visit squeezed to under 60% of its recommended time
  diet        a non-veg restaurant for a vegetarian / Jain traveller
  invented    an id that isn't in the candidate data for that city
  repeat      the same place visited twice in one trip
  avoid       a place that matches something the traveller asked to avoid
"""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field

from ..providers import fx as fxp
from ..providers.routing import effective_mode, leg_km, leg_minutes_estimate
from ..schemas import TripRequest
from ..services.hours import fmt_minutes, intervals_on, parse_opening_hours
from ..services.optimizer import HIGH_EFFORT
from ..services.scoring import avoided, preference_score

CATEGORIES = ["closed", "travel", "budget", "overpacked", "diet", "invented", "repeat", "avoid"]
CORE = ["closed", "travel", "budget", "overpacked"]  # the four the brief asks about
PACE_LIMITS = {"relaxed": (3, 1), "balanced": (5, 1), "packed": (7, 2)}
TRAVEL_SLACK = 5   # minutes of rounding we forgive between two stops
WINDOW_SLACK = 15  # minutes we forgive at the edges of the day


@dataclass
class Item:
    kind: str           # "place" | "meal"
    id: str
    start: int          # minutes after midnight, local time
    end: int
    meal: str | None = None


@dataclass
class EvalDay:
    day: int
    city_id: str
    date: dt.date
    start: int          # usable window (after arrival, before heading home)
    end: int
    items: list[Item] = field(default_factory=list)


@dataclass
class CityData:
    id: str
    currency: str
    places: dict[str, dict]
    restaurants: dict[str, dict]
    local_km: dict[str, float]


@dataclass
class Context:
    req: TripRequest
    cities: dict[str, CityData]
    rates: dict[str, float]
    fixed_home: float   # per person: stay + intercity, identical for both planners
    group: int


def parse_hhmm(v: object) -> int | None:
    """'09:30' / '9:30 AM' / 570 -> minutes; None if unparseable."""
    if isinstance(v, (int, float)):
        return int(v)
    if not isinstance(v, str):
        return None
    s = v.strip().upper()
    pm = s.endswith("PM")
    am = s.endswith("AM")
    s = s.replace("AM", "").replace("PM", "").strip()
    try:
        h, m = (int(x) for x in s.split(":")[:2])
    except ValueError:
        return None
    if pm and h < 12:
        h += 12
    if am and h == 12:
        h = 0
    return h * 60 + m


def _fits_hours(ref: dict, weekday: int, start: int, end: int) -> bool:
    week = parse_opening_hours(ref.get("hours"))
    return any(s <= start and end <= e for s, e in intervals_on(week, weekday, default=(0, 1440)))


def _veg_ok(r: dict, food_pref: str) -> bool:
    veg = r.get("veg", "unknown")
    if food_pref == "veg":
        return veg in ("pure_veg", "veg_friendly", "unknown")
    if food_pref == "jain":
        return veg == "pure_veg"
    return True


def check(days: list[EvalDay], ctx: Context) -> dict:
    """Return {violations: {category: [messages]}, metrics: {...}}."""
    req = ctx.req
    v: dict[str, list[str]] = {c: [] for c in CATEGORIES}
    max_act, max_hi = PACE_LIMITS[req.pace]
    weights = {k: w for k, w in req.themes.items()}
    seen: set[str] = set()
    variable_home = 0.0
    visited: list[dict] = []

    for d in days:
        city = ctx.cities[d.city_id]
        wd = d.date.weekday()
        label = f"Day {d.day + 1}"
        n_places = 0
        n_hi = 0
        prev: tuple[Item, dict] | None = None
        spend_local = 0.0
        for it in sorted(d.items, key=lambda x: x.start):
            ref = (city.places if it.kind == "place" else city.restaurants).get(it.id)
            if ref is None:
                v["invented"].append(f"{label}: '{it.id}' is not a known {it.kind} in {city.id}")
                continue
            name = ref["name"]
            if it.end <= it.start:
                v["travel"].append(f"{label}: {name} ends before it starts ({fmt_minutes(it.start)}–{fmt_minutes(it.end)})")
            if not _fits_hours(ref, wd, it.start, it.end):
                v["closed"].append(f"{label} ({d.date:%a}): {name} at {fmt_minutes(it.start)}–{fmt_minutes(it.end)}, but it's open {ref.get('hours') or 'unknown hours'}")
            if it.start < d.start - WINDOW_SLACK or it.end > d.end + WINDOW_SLACK:
                v["travel"].append(f"{label}: {name} at {fmt_minutes(it.start)} is outside the usable day {fmt_minutes(d.start)}–{fmt_minutes(d.end)}")
            if prev:
                pit, pref = prev
                a = (pref["lat"], pref["lng"])
                b = (ref["lat"], ref["lng"])
                need = leg_minutes_estimate(a, b, req.transport, d.city_id)
                gap = it.start - pit.end
                if gap < need - TRAVEL_SLACK:
                    v["travel"].append(f"{label}: {gap} min from {pref['name']} to {name}, but the trip takes ~{need} min")
                mode = effective_mode(a, b, req.transport)
                fare = city.local_km.get(mode, 0) * leg_km(a, b, mode)
                spend_local += fare / (max(1, min(ctx.group, 4)) if mode in ("cab", "car") else 1)
            if it.kind == "place":
                n_places += 1
                if ref.get("effort", 0) >= HIGH_EFFORT:
                    n_hi += 1
                if it.end - it.start < 0.6 * int(ref.get("duration", 60)):
                    v["overpacked"].append(f"{label}: only {it.end - it.start} min at {name} (needs ~{ref.get('duration')} min)")
                if it.id in seen:
                    v["repeat"].append(f"{label}: {name} again")
                seen.add(it.id)
                why = avoided(ref, req.avoid)
                if why:
                    v["avoid"].append(f"{label}: {name} (you asked to avoid {why.replace('_', ' ')})")
                spend_local += float(ref.get("cost") or 0)
                visited.append(ref)
            else:
                if not _veg_ok(ref, req.food_pref):
                    v["diet"].append(f"{label}: {name} isn't suitable for a {req.food_pref} traveller")
                spend_local += float(ref.get("cost") or 0)
            prev = (it, ref)
        if n_places > max_act:
            v["overpacked"].append(f"{label}: {n_places} activities, a {req.pace} pace allows {max_act}")
        if n_hi > max_hi:
            v["overpacked"].append(f"{label}: {n_hi} strenuous stops, a {req.pace} pace allows {max_hi}")
        variable_home += fxp.convert(spend_local, city.currency, req.currency, ctx.rates)

    total = ctx.fixed_home + variable_home
    if total > req.budget_max + 1:
        v["budget"].append(f"About {round(total):,} {req.currency} per person against a {round(req.budget_max):,} limit")

    # ---- preference satisfaction
    all_places = [p for c in ctx.cities.values() for p in c.places.values() if not avoided(p, req.avoid)]
    scores = sorted((preference_score(p, weights, req.niche, req.travellers) for p in all_places), reverse=True)
    slots = max(1, sum(min(max_act, max(1, len(c.places))) for c in [ctx.cities[d.city_id] for d in days]))
    ideal = sum(scores[:slots]) or 1
    got = sum(preference_score(p, weights, req.niche, req.travellers) for p in visited if not avoided(p, req.avoid))
    mean_match = (sum(preference_score(p, weights, req.niche, req.travellers) for p in visited) / len(visited)) if visited else 0
    return {
        "violations": {k: msgs for k, msgs in v.items()},
        "flags": {k: bool(msgs) for k, msgs in v.items()},
        "any": any(v[k] for k in CATEGORIES),
        "any_core": any(v[k] for k in CORE),
        "metrics": {
            "places": len(visited), "per_day": round(len(visited) / max(1, len(days)), 2),
            "pref_satisfaction": round(min(1.0, got / ideal), 3), "mean_match": round(mean_match, 3),
            "cost_per_person": round(total),
        },
    }
