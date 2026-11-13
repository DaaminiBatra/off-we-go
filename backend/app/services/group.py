"""Group decision-making: combine preferences, propose options, pick fairly, match dates.

Everything here is pure (no I/O) so it can be unit-tested. Individual budgets are
only ever used inside these calculations - they are never returned to other members.
"""

from __future__ import annotations

import datetime as dt
import statistics
from dataclasses import dataclass, field

from ..data.catalog import ORIGINS, all_cities, country_by_code
from ..data.demo_places import DEMO_CITIES
from .geo import haversine_km
from .intercity import leg_estimate
from .scoring import THEME_LABELS, THEME_SHORT as SHORT

THEMES = list(THEME_LABELS)

# Option "flavours": which themes define each archetype
ARCHETYPES: dict[str, dict] = {
    "adventure": {"title": "Adventure & outdoors", "emoji": "🏔️",
                  "themes": {"adventure": 1.0, "nature": 0.8, "photography": 0.3}},
    "offbeat": {"title": "Quiet & offbeat", "emoji": "🌿",
                "themes": {"hidden_gems": 1.0, "nature": 0.7, "wellness": 0.7}},
    "heritage": {"title": "Heritage & food", "emoji": "🏛️",
                 "themes": {"history": 1.0, "food": 0.8, "markets": 0.6, "art": 0.3}},
    "city": {"title": "Food, markets & nights", "emoji": "🌃",
             "themes": {"food": 1.0, "nightlife": 0.9, "markets": 0.8, "quirky": 0.4}},
}

THEME_EMOJI = {"adventure": "🧗", "history": "🏛️", "nature": "🌿", "food": "🍜", "art": "🎨",
               "markets": "🛍️", "nightlife": "🎶", "wellness": "🪷", "photography": "📸",
               "quirky": "🎈", "hidden_gems": "💎"}

PER_DAY_EXTRAS_INR = 1600  # meals + tickets + local rides per person per day (rough, mid tier)
STAY_PER_PERSON_INR = {"IN": 1500, "TH": 2200, "JP": 4500, "ID": 2000, "VN": 1700, "AE": 6000}


@dataclass
class Member:
    id: str
    name: str
    answers: dict = field(default_factory=dict)
    vote: str | None = None

    @property
    def answered(self) -> bool:
        return bool(self.answers.get("done"))

    @property
    def weights(self) -> dict[str, int]:
        return {k: int(v) for k, v in (self.answers.get("themes") or {}).items() if k in THEME_LABELS and v}

    @property
    def budget(self) -> float | None:
        b = self.answers.get("budget_max")
        return float(b) if b else None


# ------------------------------------------------------------------ profiles
def city_profile(city: dict, stored_places: list[dict] | None = None) -> dict[str, float]:
    """Theme fingerprint 0..1. Uses real places when we have them, else the catalog profile."""
    places = stored_places or (DEMO_CITIES.get(city["id"], {}).get("places"))
    if places:
        prof = {}
        for k in THEMES:
            top = sorted((p.get("themes", {}).get(k, 0.0) for p in places), reverse=True)[:3]
            prof[k] = sum(top) / 3 if top else 0.0
        return prof
    base = city.get("profile", {})
    return {k: float(base.get(k, 0.15)) for k in THEMES}


def fit(weights: dict[str, int], profile: dict[str, float]) -> float:
    """How well a destination profile matches one person's hearts (0..1)."""
    if not weights:
        return 0.6
    total = sum(weights.values())
    avg = sum(w * profile.get(k, 0) for k, w in weights.items()) / total
    best = max(w / 5 * profile.get(k, 0) for k, w in weights.items())
    return round(min(1.0, 0.55 * avg + 0.45 * best + 0.15), 4)


# ------------------------------------------------------------------ combining people
def combined_preferences(members: list[Member]) -> dict:
    """Merge everyone's quiz into one TripRequest-shaped preference set.
    Rules: themes averaged, every 'avoid' respected, strictest food rule wins,
    pace = median, budget = what everyone can afford (the minimum)."""
    done = [m for m in members if m.answered] or members
    themes = {}
    for k in THEMES:
        vals = [m.weights.get(k, 0) for m in done]
        avg = sum(vals) / len(vals) if vals else 0
        if avg >= 0.8:
            themes[k] = max(1, min(5, round(avg)))
    avoid = sorted({a for m in done for a in m.answers.get("avoid", [])})
    foods = [m.answers.get("food_pref", "local") for m in done]
    food = "jain" if "jain" in foods else "veg" if "veg" in foods else "local"
    pace_rank = {"relaxed": 0, "balanced": 1, "packed": 2}
    paces = sorted(pace_rank.get(m.answers.get("pace", "balanced"), 1) for m in done)
    pace = ["relaxed", "balanced", "packed"][paces[(len(paces) - 1) // 2]] if paces else "balanced"
    meal_votes = {meal: sum(1 for m in done if meal in m.answers.get("meals", ["lunch", "dinner"]))
                  for meal in ("breakfast", "lunch", "dinner", "cafe")}
    meals = [meal for meal, n in meal_votes.items() if n * 2 >= len(done)] or ["lunch", "dinner"]
    mornings = [bool(m.answers.get("morning_person")) for m in done]
    budgets = [m.budget for m in done if m.budget]
    niches = [float(m.answers.get("niche", 0.4)) for m in done]
    return {
        "themes": themes, "avoid": avoid, "food_pref": food, "pace": pace, "meals_default": meals,
        "morning_person": sum(mornings) * 2 > len(mornings),
        "budget_max": min(budgets) if budgets else None,
        "niche": round(statistics.mean(niches), 2) if niches else 0.4,
    }


# ------------------------------------------------------------------ options
def estimate_cost_inr(cities: list[dict], days: int, origin_id: str | None, group_size: int,
                      transport: str = "cab") -> int:
    """Rough per-person cost: travel legs + stay + daily extras. Used only to rank & filter."""
    stops = []
    if origin_id and origin_id in ORIGINS:
        o = ORIGINS[origin_id]
        stops.append({"name": o["name"], "lat": o["lat"], "lng": o["lng"], "country": o["country"]})
    stops += [{"name": c["name"], "lat": c["lat"], "lng": c["lng"], "country": c["country"]} for c in cities]
    if origin_id and origin_id in ORIGINS:
        stops.append(stops[0])
    travel = sum(leg_estimate(a, b, transport, group_size)["cost_inr"] for a, b in zip(stops, stops[1:]))
    stay = STAY_PER_PERSON_INR.get(cities[0]["country"], 2000) * max(0, days - 1)
    return int(round(travel + stay + PER_DAY_EXTRAS_INR * days, -2))


def candidate_cities(scope: str, demo_only: bool) -> list[dict]:
    out = []
    for c in all_cities():
        if demo_only and not c.get("demo"):
            continue
        if scope == "IN" and c["country"] != "IN":
            continue
        if scope == "abroad" and c["country"] == "IN":
            continue
        out.append(c)
    return out


def _route(base: dict, pool: list[dict], days: int, arche: dict, profiles: dict) -> list[dict]:
    """Long trips get a second nearby city (same country) that also suits the flavour."""
    if days < 5:
        return [base]
    near = [c for c in pool if c["id"] != base["id"] and c["country"] == base["country"]
            and haversine_km(c["lat"], c["lng"], base["lat"], base["lng"]) < 300]
    if not near:
        return [base]
    best = max(near, key=lambda c: sum(w * profiles[c["id"]].get(k, 0) for k, w in arche["themes"].items()))
    return [base, best]


def propose_options(members: list[Member], *, days: int, origin: str | None, scope: str,
                    demo_only: bool, stored: dict[str, list[dict]] | None = None, n: int = 3,
                    transport: str = "cab") -> list[dict]:
    """Three distinct trip options, each a different flavour, ranked for this group."""
    stored = stored or {}
    pool = candidate_cities(scope, demo_only)
    if not pool:
        return []
    profiles = {c["id"]: city_profile(c, stored.get(c["id"])) for c in pool}
    prefs = combined_preferences(members)
    group_w = prefs["themes"]
    feasible = prefs["budget_max"]
    size = max(1, len(members))

    # Which flavours does this group lean towards?
    def arche_pull(a: dict) -> float:
        return sum(group_w.get(k, 0) * w for k, w in a["themes"].items()) + 0.01
    flavours = sorted(ARCHETYPES.items(), key=lambda kv: arche_pull(kv[1]), reverse=True)

    options, used = [], set()
    for key, arche in flavours:
        if len(options) >= n:
            break
        scored = []
        for c in pool:
            if c["id"] in used:
                continue
            route = _route(c, pool, days, arche, profiles)
            prof = {k: statistics.mean(profiles[x["id"]].get(k, 0) for x in route) for k in THEMES}
            flavour = sum(w * prof.get(k, 0) for k, w in arche["themes"].items()) / sum(arche["themes"].values())
            group_fit = statistics.mean(fit(m.weights, prof) for m in members) if members else 0.6
            cost = estimate_cost_inr(route, days, origin, size, transport)
            over = feasible is not None and cost > feasible * 1.05
            score = 0.5 * flavour + 0.5 * group_fit - (1.0 if over else 0)  # affordable always wins
            scored.append((score, c, route, prof, cost, over, group_fit))
        if not scored:
            continue
        scored.sort(key=lambda s: s[0], reverse=True)
        _, c, route, prof, cost, over, group_fit = scored[0]
        used.update(x["id"] for x in route)
        # Name the option after what the place is genuinely strong at (honest titles)
        top = sorted(THEMES, key=lambda k: prof.get(k, 0), reverse=True)[:2]
        title = " & ".join(SHORT[k] for k in top).capitalize()
        emoji = THEME_EMOJI.get(top[0], arche["emoji"])
        options.append({
            "id": f"opt-{key}-{c['id']}",
            "flavour": key, "title": title, "emoji": emoji,
            "cities": [{"id": x["id"], "name": x["name"], "country": x["country"],
                        "region": x.get("region", ""), "lat": x["lat"], "lng": x["lng"]} for x in route],
            "country": route[0]["country"],
            "cost_pp_inr": cost,
            "fits_budget": not over,
            "group_match": round(group_fit, 3),
            "profile": prof,
            "emphasis": list(arche["themes"]),
        })
    options.sort(key=lambda o: (not o["fits_budget"], -o["group_match"]))
    return options


# ------------------------------------------------------------------ fairness
def satisfaction(m: Member, option: dict) -> float:
    """0..1: taste fit, softened if the option is over this person's (private) budget,
    then nudged by how they voted."""
    s = fit(m.weights, option["profile"])
    if m.budget and option["cost_pp_inr"] > m.budget:
        s *= max(0.3, m.budget / option["cost_pp_inr"])
    if m.vote:
        s = 0.6 * s + 0.4 * (1.0 if m.vote == option["id"] else 0.0)
    else:
        s = 0.6 * s + 0.4 * 0.5
    return round(s, 4)


def pick_winner(members: list[Member], options: list[dict]) -> tuple[dict, dict]:
    """Maximin: the option whose least-happy member is happiest. Ties -> more votes -> higher average."""
    if not options:
        raise ValueError("no options")
    table = {}
    for o in options:
        sats = [satisfaction(m, o) for m in members] or [0.5]
        votes = sum(1 for m in members if m.vote == o["id"])
        table[o["id"]] = {"min": min(sats), "mean": statistics.mean(sats), "votes": votes}
    best = max(options, key=lambda o: (round(table[o["id"]]["min"], 3), table[o["id"]]["votes"], table[o["id"]]["mean"]))
    return best, table


# ------------------------------------------------------------------ dates
def date_window(start: dt.date, end: dt.date) -> list[dt.date]:
    return [start + dt.timedelta(days=i) for i in range((end - start).days + 1)]


def best_dates(members: list[Member], window: list[dt.date], days: int) -> dict:
    """Earliest run of `days` consecutive dates that the most people can do.
    Members who didn't mark dates are treated as flexible."""
    if not window:
        raise ValueError("empty window")
    days = max(1, min(days, len(window)))
    avail = {}
    for m in members:
        marked = m.answers.get("dates")
        avail[m.id] = set(window) if not marked else {dt.date.fromisoformat(d) for d in marked}
    best = None
    for i in range(len(window) - days + 1):
        run = window[i:i + days]
        ok = [m for m in members if all(d in avail[m.id] for d in run)]
        if best is None or len(ok) > len(best[1]):
            best = (run, ok)
    run, ok = best
    ok_ids = {m.id for m in ok}
    return {"start": run[0].isoformat(), "end": run[-1].isoformat(),
            "everyone": len(ok) == len(members),
            "missing": [m.name for m in members if m.id not in ok_ids]}


def trip_request_for(group: dict, members: list[Member], option: dict, start: str) -> dict:
    """Build the final TripRequest payload for the winning option."""
    prefs = combined_preferences(members)
    themes = dict(prefs["themes"])
    for k in option.get("emphasis", [])[:2]:  # lean into the option's flavour a little
        themes[k] = min(5, themes.get(k, 2) + 1)
    country = country_by_code(option["country"])
    return {
        "country": option["country"], "cities": [c["id"] for c in option["cities"]],
        "start_date": start, "days": group["days"], "origin": group.get("origin"),
        "budget_min": 0, "budget_max": prefs["budget_max"] or group.get("default_budget", 15000),
        "currency": "INR", "travellers": "friends", "group_size": len(members),
        "themes": themes, "avoid": prefs["avoid"], "niche": prefs["niche"], "pace": prefs["pace"],
        "morning_person": prefs["morning_person"], "food_pref": prefs["food_pref"],
        "transport": group.get("transport", "cab"), "meals_default": prefs["meals_default"],
        "meal_tier": "mid", "stay_tier": group.get("stay_tier", "mid"),
        "_country_name": country["name"] if country else "",
    }
