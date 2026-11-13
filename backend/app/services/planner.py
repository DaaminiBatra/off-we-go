"""Orchestrates a whole trip plan.

data (places, weather, fx, travel times) -> scoring -> optimizer per city block
-> timeline with travel legs & meals -> budget -> explanations -> maps links.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import logging
import math
import secrets
from zoneinfo import ZoneInfo

from astral import Observer
from astral.sun import sun

from ..data.catalog import ORIGINS, city_by_id, country_by_code
from ..providers import fx as fxp
from ..providers.places import get_city_places
from ..providers.routing import (effective_mode, leg_km, leg_minutes_estimate,
                                 route_geometry, travel_matrix)
from ..providers.weather import daily_weather
from ..schemas import TripRequest
from .geo import haversine_km
from .hours import fmt_minutes, intervals_on, parse_opening_hours
from .intercity import arrival_local, leg_estimate
from .maps_links import place_url, restaurants_near_url, route_urls
from .optimizer import (HIGH_EFFORT, MEAL_SERVICE, Candidate, DayContext, DayResult,
                        Visit, consecutive_high_effort, solve_city)
from .scoring import THEME_LABELS, avoided, preference_score, top_matching_themes

log = logging.getLogger(__name__)

PACE = {  # day start, day end, max activities, max high-effort
    "relaxed": (570, 1200, 3, 1),
    "balanced": (540, 1290, 5, 1),
    "packed": (480, 1350, 7, 2),
}
GROUP_DEFAULT = {"solo": 1, "couple": 2, "friends": 4, "family_kids": 4, "family_elders": 4}
ROOM_SHARE = {"solo": 1, "couple": 2, "friends": 2, "family_kids": 3, "family_elders": 2}
MEAL_PRICE = {  # per person, local currency, by tier (fallback when a restaurant has no price)
    "INR": {"budget": 250, "mid": 600, "nice": 1500},
    "THB": {"budget": 150, "mid": 400, "nice": 1200},
    "JPY": {"budget": 1200, "mid": 2500, "nice": 6000},
    "IDR": {"budget": 60000, "mid": 150000, "nice": 400000},
    "VND": {"budget": 60000, "mid": 180000, "nice": 500000},
    "AED": {"budget": 40, "mid": 90, "nice": 250},
}
TIER_ALLOWED = {"budget": ["budget"], "mid": ["budget", "mid"], "nice": ["mid", "nice"]}
MEAL_LABEL = {"breakfast": "Breakfast", "lunch": "Lunch", "dinner": "Dinner", "cafe": "Café break"}


class PlanError(ValueError):
    """User-facing planning problem (bad input, unknown city...)."""


# --------------------------------------------------------------------- helpers
def trip_dates(req: TripRequest) -> tuple[list[dt.date], bool]:
    """Concrete dates; flexible=True when only a season was given."""
    if req.start_date:
        start = req.start_date
        flexible = False
    else:
        today = dt.date.today()
        month = req.season_month or ((today.month % 12) + 1)
        year = today.year if month > today.month else today.year + 1
        start = dt.date(year, month, 12)
        # start on a Friday so weekend-only places (e.g. Chatuchak) are reachable
        start += dt.timedelta(days=(4 - start.weekday()) % 7)
        flexible = True
    return [start + dt.timedelta(days=i) for i in range(req.days)], flexible


def sun_times(lat: float, lng: float, date: dt.date, tz: str) -> tuple[int, int]:
    try:
        s = sun(Observer(lat, lng), date=date, tzinfo=ZoneInfo(tz))
        rise, sset = s["sunrise"], s["sunset"]
        return rise.hour * 60 + rise.minute, sset.hour * 60 + sset.minute
    except Exception:  # polar day/night or astral edge cases
        return 6 * 60 + 30, 18 * 60 + 30


def allocate_days(n_days: int, weights: list[float]) -> list[int]:
    """At least one day per city, the rest proportional to how much each city offers."""
    k = len(weights)
    if n_days < k:
        raise PlanError(f"{n_days} day(s) isn't enough for {k} cities - add days or drop a city.")
    alloc = [1] * k
    rest = n_days - k
    total = sum(weights) or k
    shares = [w / total * rest for w in weights]
    for i, s in enumerate(shares):
        alloc[i] += int(math.floor(s))
    left = n_days - sum(alloc)
    order = sorted(range(k), key=lambda i: shares[i] - math.floor(shares[i]), reverse=True)
    for i in order[:left]:
        alloc[i] += 1
    return alloc


def diet_ok(r: dict, food_pref: str) -> bool:
    veg = r.get("veg", "unknown")
    if food_pref == "veg":
        return veg in ("pure_veg", "veg_friendly", "unknown")
    if food_pref == "jain":
        return veg == "pure_veg"
    return True


def restaurant_filter(rests: list[dict], food_pref: str, tier: str) -> list[dict]:
    """Diet is a hard rule; price tier is a preference that relaxes if options run thin."""
    strict = [r for r in rests if diet_ok(r, food_pref)]
    if food_pref == "jain" and sum(1 for r in strict if r.get("jain_ok")) >= 2:
        strict = [r for r in strict if r.get("jain_ok")]
    allowed_tiers = TIER_ALLOWED[tier]
    tiered = [r for r in strict if r.get("tier", "mid") in allowed_tiers or r.get("tier") == "any"]
    if len(tiered) >= 2:
        return tiered
    if strict:
        return strict  # fewer options, but never food the traveller can't eat
    # nothing at all fits (very rare): fall back to vegetarian-friendly, then anything
    return [r for r in rests if diet_ok(r, "veg")] or rests


def _with_prices(rests: list[dict], currency: str, tier: str = "mid") -> list[dict]:
    table = MEAL_PRICE.get(currency, MEAL_PRICE["INR"])
    for r in rests:
        if not r.get("cost"):
            r["cost"] = table[tier if r.get("tier") in (None, "any") else r["tier"]]
            r["cost_estimated"] = True
    return rests


# --------------------------------------------------------------------- main
async def plan_trip(req: TripRequest, trip_id: str | None = None) -> dict:
    cities = []
    for cid in req.cities:
        c = city_by_id(cid)
        if c is None:
            raise PlanError(f"Unknown city '{cid}'.")
        country = country_by_code(c["country"])
        cities.append({**c, "currency": country["currency"], "tz": country["tz"], "cinfo": country})
    origin = None
    if req.origin and req.origin in ORIGINS:
        o = ORIGINS[req.origin]
        origin = {**o, "tz": country_by_code(o["country"])["tz"]}
    group = req.group_size or GROUP_DEFAULT[req.travellers]
    dates, flexible = trip_dates(req)
    rates, fx_source = await fxp.rates_per_inr()
    home = req.currency if req.currency in rates else "INR"
    weights = {k: v for k, v in req.themes.items() if k in THEME_LABELS}
    ov = req.overrides

    # ---- places for every city, fetched concurrently
    fetched = await asyncio.gather(*(get_city_places(c["id"]) for c in cities))
    city_data = []
    for c, (places, rests, source) in zip(cities, fetched):
        scored = []
        dropped_by_avoid = []
        for p in places:
            if p["id"] in ov.excluded:
                continue
            why_not = avoided(p, req.avoid)
            if why_not and p["id"] not in ov.must_include:
                dropped_by_avoid.append(p["id"])
                continue
            p["score"] = preference_score(p, weights, req.niche, req.travellers)
            scored.append(p)
        scored.sort(key=lambda p: p["score"], reverse=True)
        rests = _with_prices(restaurant_filter(rests, req.food_pref, req.meal_tier), c["currency"], req.meal_tier)
        city_data.append({"city": c, "places": scored, "rests": rests, "source": source,
                          "avoided": dropped_by_avoid})

    # ---- days per city (pinned/frozen days don't change the split)
    w = [sum(p["score"] for p in cd["places"][:10]) + 0.5 for cd in city_data]
    alloc = allocate_days(req.days, w)

    # ---- intercity legs
    legs = []
    stops = ([origin] if origin else []) + cities + ([origin] if origin else [])
    for a, b in zip(stops, stops[1:]):
        legs.append(leg_estimate(a, b, req.transport, group))

    # ---- money: fixed costs first (per person, home currency)
    def to_home(amount: float, cur: str) -> float:
        return fxp.convert(amount, cur, home, rates)

    intercity_home = sum(to_home(l["cost_inr"], "INR") for l in legs)
    nights = max(0, req.days - 1)
    stay_home = 0.0
    night_plan = []
    day_cursor = 0
    for cd, n_days in zip(city_data, alloc):
        c = cd["city"]
        city_nights = n_days if day_cursor + n_days < req.days else n_days - 1
        city_nights = max(0, city_nights)
        per_room = c["cinfo"]["stay"][req.stay_tier]
        per_person = per_room / ROOM_SHARE[req.travellers]
        stay_home += to_home(per_person * city_nights, c["currency"])
        night_plan.append(city_nights)
        day_cursor += n_days
    min_meal_home = 0.0
    for cd, n_days in zip(city_data, alloc):
        cheapest = min((r["cost"] for r in cd["rests"]), default=0)
        min_meal_home += to_home(cheapest * len(req.meals_default) * n_days, cd["city"]["currency"])
    budget_max_home = req.budget_max
    fixed_home = intercity_home + stay_home
    flexible_home = budget_max_home - fixed_home
    status = "ok"
    budget_notes: list[str] = []
    if flexible_home < min_meal_home:
        status = "budget_too_low"
        budget_notes = _budget_suggestions(req, intercity_home, stay_home, min_meal_home, home)

    # ---- per-city optimisation
    done_ids = {di.id for lv in ov.live.values() for di in lv.done}
    days_out: list[dict] = []
    left_out: list[dict] = []
    trip_day = 0
    pace_start, pace_end, max_act, max_hi = PACE[req.pace]
    if weights.get("nightlife", 0) >= 3:
        pace_end = max(pace_end, 1410)  # night owls: keep evenings open till ~23:30
    if req.morning_person:
        pace_start -= 60
    elif req.pace != "packed":
        pace_start += 30
    first_leg_idx = 0 if origin else None

    for ci, (cd, n_days) in enumerate(zip(city_data, alloc)):
        c = cd["city"]
        cur = c["currency"]
        block_dates = dates[trip_day:trip_day + n_days]
        wx = await daily_weather(c["id"], c["lat"], c["lng"], block_dates)
        top = cd["places"][:10] or cd["places"]
        hotel = (sum(p["lat"] for p in top) / len(top), sum(p["lng"] for p in top) / len(top)) if top else (c["lat"], c["lng"])

        # arrival on the first day of this city
        arrive_leg = legs[ci] if origin else (legs[ci - 1] if ci > 0 else None)
        arrival_min = None
        if arrive_leg:
            from_tz = (origin["tz"] if (origin and ci == 0) else cities[ci - 1]["tz"])
            depart = dt.datetime.combine(block_dates[0], dt.time(7, 30))
            arr = arrival_local(depart, arrive_leg["minutes"], from_tz, c["tz"])
            if arr.date() > block_dates[0]:
                arrival_min = 24 * 60  # overnight travel: nothing planned on day 1
            else:
                arrival_min = arr.hour * 60 + arr.minute + 30  # check-in buffer
            arrive_leg["depart_local"] = depart.strftime("%a %d %b, %H:%M")
            arrive_leg["arrive_local"] = arr.strftime("%a %d %b, %H:%M")
            arrive_leg["day"] = trip_day
        # return trip after the final city
        return_leg = legs[-1] if (origin and ci == len(cities) - 1) else None

        flex_local_per_day = fxp.convert(max(flexible_home, min_meal_home), home, cur, rates) / max(1, req.days)
        local_transport_reserve = c["cinfo"]["local_km"].get(req.transport, 10) * 15 / max(1, min(group, 4))
        day_ctxs = []
        frozen: dict[int, list[str]] = {}
        for k, d in enumerate(block_dates):
            td = trip_day + k
            rise, sset = sun_times(c["lat"], c["lng"], d, c["tz"])
            start, end = pace_start, pace_end
            if k == 0 and arrival_min is not None:
                start = max(start, arrival_min)
            if return_leg and k == n_days - 1:
                # head home in the evening; long journeys home end the last day earlier
                end = min(end, 1110 if return_leg["minutes"] > 360 else 1260)
                return_leg["day"] = td
                dep = dt.datetime.combine(d, dt.time(end // 60, end % 60))
                arr = arrival_local(dep, return_leg["minutes"], c["tz"], origin["tz"])
                return_leg["depart_local"] = dep.strftime("%a %d %b, %H:%M")
                return_leg["arrive_local"] = arr.strftime("%a %d %b, %H:%M")
            live = ov.live.get(td)
            day_wx = wx[k]
            day_max_act, day_max_hi = max_act, max_hi
            if live:
                hh, mm = (int(x) for x in live.now.split(":")[:2])
                last_done = max((di.end for di in live.done), default=0)
                start = max(start, hh * 60 + mm + live.late, last_done)
                if live.rain:
                    day_wx = {**wx[k], "condition": "rain", "source": "live"}
                if live.tired:
                    day_max_act, day_max_hi = 1, 0
            if start >= end:  # e.g. arriving late at night: nothing to plan that day
                start = end
            meals = ov.meals_by_day.get(td, req.meals_default)
            meal_windows = [(m, c["cinfo"]["meal_times"][m]) for m in meals
                            if c["cinfo"]["meal_times"][m][1] >= start and c["cinfo"]["meal_times"][m][0] <= end]
            ctx = DayContext(index=k, trip_day=td, weekday=d.weekday(), weather=day_wx,
                             sunrise=rise, sunset=sset, start=start, end=end,
                             max_activities=day_max_act if start < end - 120 else 0,
                             meals=meal_windows,
                             budget_cap=max(0.0, flex_local_per_day - local_transport_reserve),
                             max_high_effort=day_max_hi)
            day_ctxs.append(ctx)
            if td in ov.day_orders:
                frozen[k] = ov.day_orders[td]

        # candidates: top places + anything the user added/pinned
        pinned_map = {pid: td for td, ids in ov.pinned.items() for pid in ids}
        frozen_ids = {pid for ids in frozen.values() for pid in ids}
        by_id = {p["id"]: p for p in cd["places"]}
        block_days = {ctx.trip_day for ctx in day_ctxs}
        cand_places = [p for p in cd["places"][:28] if p["score"] >= 0.06 and p["id"] not in done_ids]
        for pid in list(ov.must_include) + list(pinned_map):
            if pid in by_id and by_id[pid] not in cand_places:
                cand_places.append(by_id[pid])
        cands = []
        for p in cand_places:
            if p["id"] in frozen_ids:
                continue
            pd = pinned_map.get(p["id"])
            if pd is not None and pd not in block_days:
                continue  # pinned to a day in another city block
            cands.append(Candidate(p, p["score"], mandatory=p["id"] in ov.must_include, pinned_day=pd))

        # travel-time lookup (one matrix call for the block)
        pts = [hotel] + [(p["lat"], p["lng"]) for p in cand_places] + [(r["lat"], r["lng"]) for r in cd["rests"]]
        pts = list(dict.fromkeys(pts))
        matrix, approx = await travel_matrix(pts, req.transport, c["id"])
        pidx = {pt: i for i, pt in enumerate(pts)}

        def travel_fn(a, b, _m=matrix, _i=pidx, _cid=c["id"]):
            if a in _i and b in _i:
                return _m[_i[a]][_i[b]]
            return leg_minutes_estimate(a, b, req.transport, _cid)

        solve_days = [ctx for ctx in day_ctxs if ctx.index not in frozen]
        # re-index vehicles for the solver
        remap = []
        for v, ctx in enumerate(solve_days):
            remap.append(ctx.index)
            ctx.index = v
        photo_focus = weights.get("photography", 0) >= 3
        results = solve_city(cands, cd["rests"], solve_days, hotel, travel_fn,
                             photo_focus=photo_focus, morning_person=req.morning_person)
        if req.pace == "packed" and any(consecutive_high_effort(r) for r in results):
            for ctx in solve_days:
                ctx.max_high_effort = 1
            results = solve_city(cands, cd["rests"], solve_days, hotel, travel_fn,
                                 photo_focus=photo_focus, morning_person=req.morning_person)
        for ctx, orig in zip(solve_days, remap):
            ctx.index = orig
        res_by_day = {r.trip_day: r for r in results}

        # frozen (manually ordered) days: simulate the user's order as-is
        all_rests = {r["id"]: r for r in cd["rests"]}
        for k, ids in frozen.items():
            ctx = day_ctxs[k]
            res_by_day[ctx.trip_day] = _simulate_manual_day(
                ctx, [by_id[i] for i in ids if i in by_id], cd["rests"], hotel, travel_fn)

        _diversify_restaurants([res_by_day[ctx.trip_day] for ctx in day_ctxs], cd["rests"],
                               day_ctxs, travel_fn, ov.swap_restaurants, all_rests)

        # live days: stops already done stay at the top of the day, greyed out
        for ctx in day_ctxs:
            lv = ov.live.get(ctx.trip_day)
            if lv and lv.done:
                past = [Visit("place", by_id[di.id], di.start, di.end) for di in lv.done if di.id in by_id]
                res_by_day[ctx.trip_day].visits = past + res_by_day[ctx.trip_day].visits

        planned_now = {v.ref["id"] for r in res_by_day.values() for v in r.visits if v.kind == "place"}
        pool = [p for p in cd["places"] if p["id"] not in planned_now and p["id"] not in done_ids]
        planned_ids = set()
        for ctx in day_ctxs:
            r = res_by_day[ctx.trip_day]
            day = await _build_day(ctx, r, c, req, weights, hotel, travel_fn, rates, home,
                                   approx, arrive_leg if ctx.index == 0 else None,
                                   return_leg if ctx.index == n_days - 1 else None,
                                   frozen=ctx.index in frozen, group=group,
                                   date=block_dates[ctx.index], done_ids=done_ids)
            day_places = [v.ref for v in res_by_day[ctx.trip_day].visits if v.kind == "place"]
            for it in day["items"]:
                if it["type"] == "place":
                    it["alternatives"] = [_public_place(a, weights, c) for a in
                                          _alternatives(by_id.get(it["place"]["id"], {}), pool, ctx)]
            sp = _surprise(day_places, pool, ctx, weights)
            day["surprise"] = sp and {"place": _public_place(sp, weights, c),
                                      "reason": _surprise_reason(sp, weights)}
            other_days = planned_now - {p["id"] for p in day_places}
            day["plan_b"] = _plan_b(ctx, cand_places + pool, other_days, cd["rests"], hotel, travel_fn)
            planned_ids.update(s["place"]["id"] for s in day["items"] if s["type"] == "place")
            day["unplaced"] = []
            for pid in ov.pinned.get(ctx.trip_day, []):
                if pid in by_id and pid not in planned_now:
                    day["unplaced"].append({"id": pid, "name": by_id[pid]["name"],
                                            "reason": _left_out_reason(by_id[pid], [ctx]) if not parse_opening_hours(by_id[pid].get("hours")) or not intervals_on(parse_opening_hours(by_id[pid].get("hours")), ctx.weekday)
                                            else f"Its opening hours don't overlap your time in {c['name']} that day ({fmt_minutes(ctx.start)}-{fmt_minutes(ctx.end)}). Try another day."})
            days_out.append(day)

        for p in cd["places"][:24]:
            if p["id"] in planned_ids:
                continue
            left_out.append({"place": _public_place(p, weights, c), "city": c["name"],
                             "reason": _left_out_reason(p, day_ctxs)})
        trip_day += n_days

    # ---- budget roll-up (per person)
    cats = {"intercity": intercity_home, "stay": stay_home, "food": 0.0,
            "activities": 0.0, "local_transport": 0.0}
    for d in days_out:
        for k in ("food", "activities", "local_transport"):
            cats[k] += d["spend_home"][k]
    total = sum(cats.values())
    if status == "ok" and total > budget_max_home * 1.02:
        status = "over_budget"
        budget_notes = _budget_suggestions(req, intercity_home, stay_home, min_meal_home, home)

    local_currencies = sorted({c["currency"] for c in cities})
    plan = {
        "id": trip_id or secrets.token_urlsafe(6),
        "status": status,
        "title": _title(cities, req),
        "dates": {"start": dates[0].isoformat(), "end": dates[-1].isoformat(), "flexible": flexible},
        "travellers": req.travellers, "group_size": group,
        "home_currency": home, "local_currencies": local_currencies,
        "fx": {"source": fx_source, "rates": {c: round(fxp.convert(1, home, c, rates), 6) for c in local_currencies}},
        "cities": [{"id": c["id"], "name": c["name"], "country": c["country"], "lat": c["lat"],
                    "lng": c["lng"], "days": n, "nights": nn, "source": cd["source"]}
                   for c, n, nn, cd in zip(cities, alloc, night_plan, city_data)],
        "origin": origin and {"name": origin["name"], "lat": origin["lat"], "lng": origin["lng"]},
        "legs": legs,
        "days": days_out,
        "budget": {
            "currency": home, "min": req.budget_min, "max": req.budget_max,
            "per_person": {k: fxp.round_money(v, home) for k, v in cats.items()},
            "total": fxp.round_money(total, home), "nights": nights,
            "stay_tier": req.stay_tier, "notes": budget_notes,
            "per_day_flexible": fxp.round_money(max(0.0, flexible_home) / max(1, req.days), home),
        },
        "left_out": left_out[:30],
        "summary": _trip_summary(req, weights, days_out, cities, alloc),
    }
    return plan


# --------------------------------------------------------------------- pieces
def _title(cities: list[dict], req: TripRequest) -> str:
    names = " → ".join(c["name"] for c in cities)
    return f"{req.days} day{'s' if req.days > 1 else ''} in {names}"


def _public_place(p: dict, weights: dict, city: dict) -> dict:
    return {
        "id": p["id"], "name": p["name"], "lat": p["lat"], "lng": p["lng"],
        "category": p.get("category", "sight"), "blurb": p.get("blurb", ""),
        "wiki": p.get("wiki"), "cost": p.get("cost", 0), "currency": city["currency"],
        "duration": p.get("duration", 60), "indoor": p.get("indoor", False),
        "effort": p.get("effort", 0.3), "score": p.get("score", 0),
        "themes": [k for k, v in sorted(p.get("themes", {}).items(), key=lambda kv: -kv[1]) if v >= 0.6][:3],
        "hours": p.get("hours"), "hours_verified": p.get("hours_verified", True),
        "maps_url": place_url(p["name"], p["lat"], p["lng"]),
        "matches": top_matching_themes(p, weights),
    }


def _left_out_reason(p: dict, days: list[DayContext]) -> str:
    week = parse_opening_hours(p.get("hours"))
    if all(not intervals_on(week, d.weekday) for d in days):
        names = ", ".join(sorted({dt.date(2024, 1, 1 + d.weekday).strftime('%A') for d in days}))
        return f"Closed on your days here ({names})."
    if all(d.weather.get("condition") == "rain" for d in days) and not p.get("indoor"):
        return "Outdoors, and rain is likely on your days."
    cap = max((d.budget_cap for d in days), default=0)
    if (p.get("cost") or 0) > cap:
        return "Pricier than your daily spend allows - add it if you'd like to splurge."
    if p.get("score", 0) < 0.2:
        return "Weaker match for your vibe."
    return "Didn't fit in the time or budget - add it and we'll make room."


def _simulate_manual_day(ctx: DayContext, places: list[dict], rests: list[dict], hotel, travel_fn) -> DayResult:
    """User-ordered day: keep their order, compute times, slot meals in sensible gaps."""
    res = DayResult(ctx.trip_day)
    t = ctx.start
    pos = hotel
    meals = list(ctx.meals)
    for p in places:
        # insert a meal before this place if we're inside its window
        while meals and t + travel_fn(pos, (p["lat"], p["lng"])) >= meals[0][1][0]:
            m, (lo, hi) = meals.pop(0)
            r = min(rests, key=lambda r: travel_fn(pos, (r["lat"], r["lng"])), default=None)
            if r is None:
                res.missed_meals.append(m)
                continue
            t = max(t + travel_fn(pos, (r["lat"], r["lng"])), lo)
            res.visits.append(Visit("meal", r, t, t + MEAL_SERVICE[m], m))
            t += MEAL_SERVICE[m]
            pos = (r["lat"], r["lng"])
        t += travel_fn(pos, (p["lat"], p["lng"]))
        week = parse_opening_hours(p.get("hours"))
        opens = [s for s, e in intervals_on(week, ctx.weekday) if e >= t]
        if opens and opens[0] > t:
            t = opens[0]
        res.visits.append(Visit("place", p, t, t + int(p.get("duration", 60))))
        t += int(p.get("duration", 60))
        pos = (p["lat"], p["lng"])
    for m, (lo, hi) in meals:
        r = min(rests, key=lambda r: travel_fn(pos, (r["lat"], r["lng"])), default=None)
        if r is None:
            res.missed_meals.append(m)
            continue
        t = max(t + travel_fn(pos, (r["lat"], r["lng"])), lo)
        res.visits.append(Visit("meal", r, t, t + MEAL_SERVICE[m], m))
        t += MEAL_SERVICE[m]
        pos = (r["lat"], r["lng"])
    return res


def _diversify_restaurants(results: list[DayResult], rests: list[dict], ctxs: list[DayContext],
                           travel_fn, swaps: dict[str, str], all_rests: dict[str, dict]) -> None:
    """Avoid eating at the same place twice: swap repeats for a nearby alternative
    that is open, serves that meal and adds at most ~12 minutes of travel."""
    used: set[str] = set()
    for res, ctx in zip(results, ctxs):
        for i, v in enumerate(res.visits):
            if v.kind != "meal":
                continue
            key = f"{ctx.trip_day}:{v.meal}"
            if key in swaps and swaps[key] in all_rests:
                v.ref = all_rests[swaps[key]]
                used.add(v.ref["id"])
                continue
            if v.ref["id"] not in used:
                used.add(v.ref["id"])
                continue
            prev = res.visits[i - 1].ref if i > 0 else None
            nxt = res.visits[i + 1].ref if i + 1 < len(res.visits) else None

            def detour(r):
                pt = (r["lat"], r["lng"])
                d = 0
                if prev:
                    d += travel_fn((prev["lat"], prev["lng"]), pt)
                if nxt:
                    d += travel_fn(pt, (nxt["lat"], nxt["lng"]))
                return d

            base = detour(v.ref)
            week_ok = []
            for r in rests:
                if r["id"] in used or v.meal not in r.get("meals", ["lunch", "dinner"]):
                    continue
                week = parse_opening_hours(r.get("hours"))
                if not any(s <= v.arrive and v.arrive + MEAL_SERVICE[v.meal] <= e
                           for s, e in intervals_on(week, ctx.weekday, default=(480, 1320))):
                    continue
                week_ok.append((detour(r) - base, r))
            week_ok.sort(key=lambda x: x[0])
            if week_ok and week_ok[0][0] <= 20:
                v.ref = week_ok[0][1]
            used.add(v.ref["id"])


async def _build_day(ctx: DayContext, res: DayResult, city: dict, req: TripRequest, weights: dict,
                     hotel, travel_fn, rates, home, approx: bool, arrive_leg, return_leg, *,
                     frozen: bool, group: int, date: dt.date, done_ids: set[str] = frozenset()) -> dict:
    cur = city["currency"]
    items: list[dict] = []
    spend_local = {"food": 0.0, "activities": 0.0, "local_transport": 0.0}
    pos = hotel
    t_prev_end = None
    route_pts = [hotel]
    per_km = city["cinfo"]["local_km"]
    # Recompute times sequentially from the solver's order so a swapped restaurant
    # or a manual order always yields a consistent, honest timeline.
    for v in res.visits:
        pt = (v.ref["lat"], v.ref["lng"])
        tmin = travel_fn(pos, pt)
        mode = effective_mode(pos, pt, req.transport)
        if t_prev_end is None:
            arrive = v.arrive
            depart_from = arrive - tmin
        else:
            depart_from = t_prev_end
            arrive = max(v.arrive if not frozen else 0, t_prev_end + tmin)
        stay = (int(v.ref.get("duration", 60)) if v.kind == "place" else MEAL_SERVICE[v.meal])
        week = parse_opening_hours(v.ref.get("hours"))
        shortened = False
        if v.kind == "place" and not frozen and v.ref["id"] not in done_ids:
            # Recomputed times can drift from the solver's (e.g. after a restaurant swap).
            # Never leave a stop running past closing: wait a little for opening,
            # trim the visit if most of it still fits, otherwise drop it.
            ivs = intervals_on(week, ctx.weekday, default=(0, 1440))
            cur_iv = next(((a, b) for a, b in ivs if a <= arrive < b), None)
            if cur_iv is None:
                later = next(((a, b) for a, b in ivs if a > arrive), None)
                if later and later[0] - arrive <= 45:
                    arrive, cur_iv = later[0], later
            if cur_iv and arrive + stay > cur_iv[1]:
                if cur_iv[1] - arrive >= 0.6 * stay:
                    stay, shortened = cur_iv[1] - arrive, True
                else:
                    cur_iv = None
            if cur_iv is None:
                continue  # dropped: it shows up under "more places" instead
        km = leg_km(pos, pt, mode)
        fare = per_km.get(mode, 0) * km / (max(1, min(group, 4)) if mode in ("cab", "car") else 1)
        if tmin > 0:
            items.append({"type": "travel", "mode": mode, "minutes": tmin, "km": round(km, 1),
                          "start": fmt_minutes(depart_from), "estimate": approx or mode == "public",
                          "cost": fxp.round_money(fare, cur)})
            spend_local["local_transport"] += fare
        warnings = ["Shortened a little so you're out before it closes."] if shortened else []
        if not any(s <= arrive and arrive + stay <= e for s, e in intervals_on(week, ctx.weekday, default=(0, 1440))):
            warnings.append("Might be closed at this time - check before you go.")
        if v.kind == "place":
            p = v.ref
            spend_local["activities"] += float(p.get("cost") or 0)
            items.append({"type": "place", "start": fmt_minutes(arrive), "end": fmt_minutes(arrive + stay),
                          "start_min": arrive, "place": _public_place(p, weights, city),
                          "done": p["id"] in done_ids,
                          "why": _why_place(p, arrive, ctx, weights, req, tmin, frozen),
                          "warnings": warnings})
        else:
            r = v.ref
            spend_local["food"] += float(r.get("cost") or 0)
            items.append({"type": "meal", "meal": v.meal, "label": MEAL_LABEL[v.meal],
                          "start": fmt_minutes(arrive), "end": fmt_minutes(arrive + stay), "start_min": arrive,
                          "restaurant": {"id": r["id"], "name": r["name"], "lat": r["lat"], "lng": r["lng"],
                                         "cuisine": r.get("cuisine", ""), "veg": r.get("veg", "unknown"),
                                         "tier": r.get("tier", "mid"), "cost": r.get("cost", 0),
                                         "cost_estimated": r.get("cost_estimated", False),
                                         "currency": cur, "blurb": r.get("blurb", ""),
                                         "generic": bool(r.get("generic")),
                                         "maps_url": restaurants_near_url(r["lat"], r["lng"]) if r.get("generic")
                                         else place_url(r["name"], r["lat"], r["lng"])},
                          "warnings": warnings})
        t_prev_end = arrive + stay
        pos = pt
        route_pts.append(pt)
    places = [i for i in items if i["type"] == "place"]
    geometry = await route_geometry(route_pts, req.transport) if len(route_pts) > 2 else None
    spend_home = {k: fxp.convert(v, cur, home, rates) for k, v in spend_local.items()}
    wx = ctx.weather
    return {
        "day": ctx.trip_day, "date": date.isoformat(), "weekday": date.strftime("%A"),
        "city": city["name"], "city_id": city["id"], "currency": cur, "tz": city["tz"],
        "weather": wx, "sunrise": fmt_minutes(ctx.sunrise), "sunset": fmt_minutes(ctx.sunset),
        "start": fmt_minutes(ctx.start), "end": fmt_minutes(ctx.end),
        "frozen": frozen, "meals": [m for m, _ in ctx.meals],
        "missed_meals": res.missed_meals,
        "arrival": arrive_leg, "departure": return_leg,
        "items": items, "hotel": {"lat": hotel[0], "lng": hotel[1]},
        "geometry": geometry, "route_estimated": geometry is None,
        "maps_route_urls": route_urls(route_pts[1:], req.transport),
        "spend_local": {k: fxp.round_money(v, cur) for k, v in spend_local.items()},
        "spend_home": {k: round(v, 2) for k, v in spend_home.items()},
        "why": _why_day(ctx, places, weights, req, arrive_leg, frozen, cur),
    }


def _why_place(p: dict, arrive: int, ctx: DayContext, weights: dict, req: TripRequest,
               travel: int, frozen: bool) -> list[str]:
    out = []
    matches = top_matching_themes(p, weights)
    if matches:
        out.append("Matches your love of " + " and ".join(matches) + ".")
    pop = p.get("popularity", 0.5)
    if req.niche >= 0.6 and pop <= 0.45:
        out.append("A lesser-known spot, as you asked for niche picks.")
    elif req.niche <= 0.35 and pop >= 0.85:
        out.append("A must-see classic for first-timers.")
    golden = p.get("golden")
    if golden == "sunset" and abs((arrive + p.get("duration", 60)) - ctx.sunset) <= 60:
        out.append(f"Timed for golden hour - sunset is at {fmt_minutes(ctx.sunset)}.")
    if golden == "sunrise" and abs(arrive - ctx.sunrise) <= 45:
        out.append(f"Catches the sunrise at {fmt_minutes(ctx.sunrise)}.")
    week = parse_opening_hours(p.get("hours"))
    closed_days = [d for d in range(7) if week is not None and not week.get(d)]
    if closed_days:
        names = ", ".join(dt.date(2024, 1, 1 + d).strftime("%A") for d in closed_days)
        out.append(f"Closed on {names}, so it's placed on a day it's open.")
    ivs = intervals_on(week, ctx.weekday)
    if ivs and week is not None and ivs != [(0, 1440)] and arrive - ivs[0][0] <= 30 and p.get("crowd", 0) >= 0.7:
        out.append(f"Arriving close to opening ({fmt_minutes(ivs[0][0])}) to beat the crowds.")
    if ctx.weather.get("condition") == "rain" and p.get("indoor"):
        out.append("Indoors - rain is likely today.")
    if ctx.weather.get("condition") == "heat" and not p.get("indoor") and (arrive < 660 or arrive > 990):
        out.append("Outdoors, so it's kept out of the midday heat.")
    if p.get("effort", 0) >= HIGH_EFFORT:
        out.append("Energetic! The plan keeps the next stop easy and adds rest time.")
    if 0 < travel <= 10:
        out.append(f"Only {travel} min from the previous stop.")
    if frozen:
        out.insert(0, "You set this order yourself.")
    if not out:
        out.append("A good fit for the time and place in your day.")
    return out[:4]


def _why_day(ctx: DayContext, places: list[dict], weights: dict, req: TripRequest,
             arrive_leg, frozen: bool, cur: str = "INR") -> list[str]:
    out = []
    cond = ctx.weather.get("condition")
    tmax = ctx.weather.get("tmax")
    src = ctx.weather.get("source")
    label = {"forecast": "forecast", "last-year": "based on last year", "climate": "typical for the season"}.get(src, "")
    if cond == "rain":
        out.append(f"Rain likely ({label}) - indoor picks take priority.")
    elif cond == "heat":
        out.append(f"Hot day (~{round(tmax)}°C, {label}) - outdoor stops are early or late.")
    elif tmax is not None:
        out.append(f"Pleasant weather expected (~{round(tmax)}°C, {label}).")
    if arrive_leg:
        out.append(f"Starts after you arrive ({arrive_leg['icon']} ~{arrive_leg['minutes'] // 60}h {arrive_leg['minutes'] % 60}m from {arrive_leg['from']}).")
    out.append({"relaxed": "Relaxed pace: up to 3 stops with breathing room.",
                "balanced": "Balanced pace: a full day without rushing.",
                "packed": "Packed pace: see as much as possible."}[req.pace])
    if ctx.budget_cap > 0:
        out.append(f"Spend for food, tickets & rides is capped near {cur} {fxp.round_money(ctx.budget_cap, cur):,} "
                   "per person today - your budget split across the trip.")
    if frozen:
        out.append("Your custom order is kept exactly; times are recalculated around it.")
    return out


def _trip_summary(req: TripRequest, weights: dict, days: list[dict], cities: list[dict], alloc: list[int]) -> list[str]:
    loved = [THEME_LABELS[k] for k, v in sorted(weights.items(), key=lambda kv: -kv[1]) if v >= 4][:3]
    n_places = sum(1 for d in days for i in d["items"] if i["type"] == "place")
    lines = [f"{n_places} stops across {len(days)} days, built around " + (", ".join(loved).lower() if loved else "a bit of everything") + "."]
    if len(cities) > 1:
        lines.append("Days split by how much each city offers you: " +
                     ", ".join(f"{c['name']} {n}d" for c, n in zip(cities, alloc)) + ".")
    return lines


def _budget_suggestions(req: TripRequest, intercity: float, stay: float, min_food: float, cur: str) -> list[str]:
    need = intercity + stay + min_food
    tips = [f"Travel + stay + basic meals come to about {cur} {fxp.round_money(need, cur):,} per person, "
            f"above your max of {cur} {int(req.budget_max):,}."]
    if req.stay_tier != "budget" and stay > 0:
        tips.append("Switch your stay to 'budget' - it's the biggest saver.")
    if intercity > 0.4 * req.budget_max:
        tips.append("Getting there is a big chunk - try a closer destination or train/bus instead of flights.")
    if req.days > 2:
        tips.append(f"Try {req.days - 1} days instead of {req.days}.")
    tips.append(f"Or raise the budget to about {cur} {fxp.round_money(need * 1.15, cur):,}.")
    return tips


# --------------------------------------------------------------------- Phase 3 extras
def _open_on(p: dict, weekday: int) -> bool:
    return bool(intervals_on(parse_opening_hours(p.get("hours")), weekday))


def _alternatives(p: dict, pool: list[dict], ctx: DayContext, n: int = 3) -> list[dict]:
    """Swap candidates: similar kind of place, open that day, not too far away."""
    if not p:
        return []
    top = {k for k, v in p.get("themes", {}).items() if v >= 0.6}

    def key(x):
        shared = len(top & {k for k, v in x.get("themes", {}).items() if v >= 0.6})
        same_cat = x.get("category") == p.get("category")
        km = haversine_km(p["lat"], p["lng"], x["lat"], x["lng"])
        return (-(shared + same_cat), km, -x.get("score", 0))

    ok = [x for x in pool if _open_on(x, ctx.weekday) and haversine_km(p["lat"], p["lng"], x["lat"], x["lng"]) < 25]
    return sorted(ok, key=key)[:n]


def _surprise(day_places: list[dict], pool: list[dict], ctx: DayContext, weights: dict) -> dict | None:
    """One optional wildcard from OUTSIDE the themes you picked - a nudge to try something new."""
    if not day_places:
        return None
    loved = {k for k, w in weights.items() if w >= 3}
    clat = sum(p["lat"] for p in day_places) / len(day_places)
    clng = sum(p["lng"] for p in day_places) / len(day_places)
    picks = []
    for x in pool:
        themes = x.get("themes", {})
        main = max(themes, key=themes.get) if themes else ""
        if main in loved or not _open_on(x, ctx.weekday):
            continue
        if ctx.weather.get("condition") == "rain" and not x.get("indoor"):
            continue
        km = haversine_km(clat, clng, x["lat"], x["lng"])
        picks.append((km - 3 * x.get("popularity", 0.5), x))
    return min(picks, key=lambda t: t[0])[1] if picks else None


def _surprise_reason(p: dict, weights: dict) -> str:
    themes = p.get("themes", {})
    main = max(themes, key=themes.get) if themes else "quirky"
    from .scoring import THEME_SHORT
    return f"Not your usual pick: a dose of {THEME_SHORT.get(main, main)}, close to today's route. Totally optional."


def _plan_b(ctx: DayContext, candidates: list[dict], used_elsewhere: set[str], rests: list[dict],
            hotel, travel_fn) -> dict | None:
    """A complete indoor backup for the same day, in case of rain (or a scorcher)."""
    if ctx.weather.get("condition") == "rain" or ctx.max_activities == 0:
        return None
    seen, indoor = set(), []
    for p in candidates:
        if p.get("indoor") and p["id"] not in used_elsewhere and p["id"] not in seen:
            seen.add(p["id"])
            indoor.append(Candidate(p, max(p.get("score", 0.1), 0.1)))
    if not indoor:
        return {"kind": "rain", "items": [], "note": "Few indoor sights here - a café-hopping, slow day is your Plan B."}
    import copy as _copy
    bctx = _copy.copy(ctx)
    bctx.index, bctx.weather = 0, {**ctx.weather, "condition": "rain"}
    res = solve_city(indoor, rests, [bctx], hotel, travel_fn, time_limit_s=1.0)[0]
    items = [{"start": fmt_minutes(v.arrive), "end": fmt_minutes(v.depart), "type": v.kind,
              "id": v.ref["id"], "name": v.ref["name"], "meal": v.meal} for v in res.visits]
    return {"kind": "rain", "items": items,
            "note": "If it pours, swap to this all-indoor version of the day."}
