"""LLM-only planner: the "just ask the chatbot" baseline.

To make the comparison fair, the LLM gets everything Off We Go's optimizer gets:
the same candidate places and restaurants (with hours, durations, prices,
coordinates), the same day-to-city split, the same usable hours each day
(after arrival / before the trip home), pace limits, meals, diet, things to
avoid and the budget. The only difference is who does the planning.
"""

from __future__ import annotations

import json

from ..services.hours import fmt_minutes
from .validator import PACE_LIMITS, CityData, EvalDay, Item, parse_hhmm

PROMPT = """You are an expert travel planner. Plan this trip day by day.

TRAVELLER
- {travellers}, pace: {pace} (at most {max_act} activities a day, at most {max_hi} strenuous one(s) a day; strenuous = effort >= 0.75)
- Loves (hearts out of 5): {themes}
- Avoid: {avoid}
- Diet: {food}
- Meals wanted each day: {meals} (typical times: {meal_times})
- Getting around town by: {transport}. Allow realistic travel time between stops (city traffic included).
- Budget: at most {budget} {currency} per person for the WHOLE trip. Stay and intercity travel already use {fixed} of it, so tickets + food + local rides must fit in about {flex} {currency} per person in total.

DAYS (city, date, and the hours you can actually use that day)
{days}

CANDIDATE PLACES AND RESTAURANTS (use only these ids; prices are per person in local currency)
{data}

Rules: respect opening hours on that weekday, leave enough travel time between stops, give each place close to its recommended duration, never repeat a place, and don't go past the day's hours.

Reply with JSON only:
{{"days": [{{"day": 1, "items": [{{"type": "place", "id": "...", "start": "HH:MM", "end": "HH:MM"}}, {{"type": "meal", "meal": "lunch", "id": "...", "start": "HH:MM", "end": "HH:MM"}}]}}]}}"""


def _city_block(c: CityData, name: str) -> str:
    places = [{"id": p["id"], "name": p["name"], "lat": round(p["lat"], 4), "lng": round(p["lng"], 4),
               "hours": p.get("hours") or "unknown", "minutes": p.get("duration", 60), "cost": p.get("cost", 0),
               "effort": p.get("effort", 0.3), "indoor": p.get("indoor", False),
               "themes": {k: v for k, v in p.get("themes", {}).items() if v >= 0.4}}
              for p in c.places.values()]
    rests = [{"id": r["id"], "name": r["name"], "lat": round(r["lat"], 4), "lng": round(r["lng"], 4),
              "hours": r.get("hours") or "unknown", "veg": r.get("veg", "unknown"), "cost": r.get("cost", 0)}
             for r in c.restaurants.values()]
    return f"## {name} (currency {c.currency})\nplaces: {json.dumps(places, ensure_ascii=False)}\nrestaurants: {json.dumps(rests, ensure_ascii=False)}"


def build_prompt(req, skeleton: list[EvalDay], cities: dict[str, CityData], names: dict[str, str],
                 meal_times: dict[str, tuple[int, int]], fixed_home: float) -> str:
    max_act, max_hi = PACE_LIMITS[req.pace]
    days = "\n".join(f"Day {d.day + 1}: {names[d.city_id]}, {d.date:%A %d %b %Y}, usable {fmt_minutes(d.start)}-{fmt_minutes(d.end)}"
                     for d in skeleton)
    data = "\n\n".join(_city_block(cities[cid], names[cid]) for cid in dict.fromkeys(d.city_id for d in skeleton))
    return PROMPT.format(
        travellers=req.travellers.replace("_", " "), pace=req.pace, max_act=max_act, max_hi=max_hi,
        themes=", ".join(f"{k} {v}" for k, v in req.themes.items()) or "anything",
        avoid=", ".join(a.replace("_", " ") for a in req.avoid) or "nothing in particular",
        food={"veg": "vegetarian (veg='pure_veg' or 'veg_friendly' only)", "jain": "Jain (veg='pure_veg' only)",
              "nonveg": "eats everything", "local": "eats everything, loves local food"}[req.food_pref],
        meals=", ".join(req.meals_default),
        meal_times=", ".join(f"{m} {fmt_minutes(a)}-{fmt_minutes(b)}" for m, (a, b) in meal_times.items() if m in req.meals_default),
        transport=req.transport, budget=round(req.budget_max), currency=req.currency, fixed=round(fixed_home),
        flex=max(0, round(req.budget_max - fixed_home)), days=days, data=data,
    )


def parse_reply(reply: object, skeleton: list[EvalDay]) -> list[EvalDay]:
    """LLM JSON -> EvalDays on the same skeleton. Malformed items are kept as 'invented'."""
    by_day = {d.day: EvalDay(d.day, d.city_id, d.date, d.start, d.end, []) for d in skeleton}
    rows = reply.get("days", []) if isinstance(reply, dict) else reply if isinstance(reply, list) else []
    for row in rows:
        if not isinstance(row, dict):
            continue
        try:
            k = int(row.get("day", 0)) - 1
        except (TypeError, ValueError):
            continue
        if k not in by_day:
            continue
        for it in row.get("items", []) or []:
            if not isinstance(it, dict):
                continue
            s, e = parse_hhmm(it.get("start")), parse_hhmm(it.get("end"))
            kind = "meal" if it.get("type") == "meal" else "place"
            if s is None or e is None:
                s = e = by_day[k].start
            by_day[k].items.append(Item(kind, str(it.get("id", "?")), s, e, it.get("meal")))
    return [by_day[d.day] for d in skeleton]
