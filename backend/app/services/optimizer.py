"""Multi-day Team Orienteering Problem with Time Windows (TOPTW), solved with OR-Tools.

Model
-----
* One vehicle per day. Time is absolute minutes: day d spans [d*1440 + start, d*1440 + end].
* Every candidate place gets one *copy* per day on which it can be visited (open that
  weekday, weather-appropriate, not excluded). Copies of the same place form a
  disjunction: visit at most one, and dropping the place costs its preference score.
  -> the solver maximises total preference ("orienteering").
* Meals are disjunction groups of restaurant copies restricted to that day and the
  local meal window; dropping a meal is very expensive, so one is always picked.
* Constraints as dimensions: time (opening hours, golden hour, day length, travel),
  activity count (pace), per-category count (variety), high-effort count (fatigue),
  and spend (daily budget share).
* Objective: maximise preference - travel minutes - idle span (compact days).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

from ortools.constraint_solver import pywrapcp, routing_enums_pb2

from .hours import intervals_on, parse_opening_hours

log = logging.getLogger(__name__)

SCORE_SCALE = 3000
MEAL_DROP_PENALTY = 200_000
MANDATORY_PENALTY = 2_000_000
HIGH_EFFORT = 0.75
MEAL_SERVICE = {"breakfast": 45, "lunch": 60, "dinner": 75, "cafe": 30}


@dataclass
class DayContext:
    index: int                 # position inside this city's block (vehicle id)
    trip_day: int              # day number in the whole trip
    weekday: int               # 0 = Monday
    weather: dict
    sunrise: int               # local minutes
    sunset: int
    start: int                 # local minutes the day may start
    end: int                   # local minutes the day must end
    max_activities: int
    meals: list[tuple[str, tuple[int, int]]]
    budget_cap: float          # local currency for activities + meals
    max_high_effort: int = 1


@dataclass
class Candidate:
    place: dict
    score: float
    mandatory: bool = False
    pinned_day: int | None = None   # trip_day


@dataclass
class Visit:
    kind: str          # "place" | "meal"
    ref: dict
    arrive: int        # local minutes
    depart: int
    meal: str | None = None


@dataclass
class DayResult:
    trip_day: int
    visits: list[Visit] = field(default_factory=list)
    missed_meals: list[str] = field(default_factory=list)


@dataclass
class Node:
    kind: str
    ref: dict
    day: int            # vehicle index
    service: int
    windows: list[tuple[int, int]]   # local arrival windows
    cost: float
    category: str = ""
    high_effort: bool = False
    meal: str | None = None


def _intersect(a: list[tuple[int, int]], lo: int, hi: int) -> list[tuple[int, int]]:
    out = []
    for s, e in a:
        s2, e2 = max(s, lo), min(e, hi)
        if e2 >= s2:
            out.append((s2, e2))
    return out


def place_windows(place: dict, day: DayContext, *, photo_focus: bool, morning_person: bool) -> list[tuple[int, int]]:
    """Arrival windows for a place on a given day (empty = can't visit)."""
    week = parse_opening_hours(place.get("hours"))
    dur = int(place.get("duration", 60))
    wins = []
    for s, e in intervals_on(week, day.weekday):
        if e - s >= dur:
            wins.append((s, e - dur))
    wins = _intersect(wins, day.start, day.end - dur)
    golden = place.get("golden")
    if photo_focus and golden == "sunset":
        g = _intersect(wins, day.sunset - 100, day.sunset - 20)
        wins = g or wins
    elif golden == "sunrise" and morning_person:
        g = _intersect(wins, day.sunrise - 40, day.sunrise + 20)
        wins = g or wins
    # Extreme heat: keep outdoor visits to the morning or late afternoon
    if day.weather.get("condition") == "heat" and not place.get("indoor"):
        cool = _intersect(wins, 0, 11 * 60 - dur) + _intersect(wins, 16 * 60 + 30, 1440)
        wins = cool
    return wins


def weather_ok(place: dict, day: DayContext) -> bool:
    if day.weather.get("condition") == "rain" and not place.get("indoor"):
        return False
    return True


def solve_city(
    candidates: list[Candidate],
    restaurants: list[dict],
    days: list[DayContext],
    hotel: tuple[float, float],
    travel_fn,                      # (from_latlng, to_latlng) -> minutes
    *,
    photo_focus: bool = False,
    morning_person: bool = False,
    variety_cap: int = 2,
    time_limit_s: float | None = None,
) -> list[DayResult]:
    """Solve the TOPTW for a block of consecutive days in one city."""
    if not days:
        return []
    nodes: list[Node] = []
    place_groups: list[tuple[list[int], Candidate]] = []
    meal_groups: list[tuple[list[int], DayContext, str]] = []

    for cand in candidates:
        p = cand.place
        copies = []
        for d in days:
            if cand.pinned_day is not None and d.trip_day != cand.pinned_day:
                continue
            if not weather_ok(p, d) and not (cand.mandatory or cand.pinned_day is not None):
                continue
            wins = place_windows(p, d, photo_focus=photo_focus, morning_person=morning_person)
            if not wins:
                continue
            extra_rest = 30 if p.get("effort", 0) >= HIGH_EFFORT else 0
            copies.append(len(nodes))
            nodes.append(Node("place", p, d.index, int(p.get("duration", 60)) + extra_rest, wins,
                              float(p.get("cost") or 0), p.get("category", "sight"),
                              p.get("effort", 0) >= HIGH_EFFORT))
        if copies:
            place_groups.append((copies, cand))

    for d in days:
        for meal, (lo, hi) in d.meals:
            copies = []
            for r in restaurants:
                if meal not in r.get("meals", ["lunch", "dinner"]):
                    continue
                week = parse_opening_hours(r.get("hours"))
                service = MEAL_SERVICE.get(meal, 60)
                wins = []
                for s, e in intervals_on(week, d.weekday, default=(480, 1320)):
                    if e - s >= service:
                        wins.append((s, e - service))
                wins = _intersect(_intersect(wins, lo, hi), d.start, d.end - service)
                if not wins:
                    continue
                copies.append(len(nodes))
                nodes.append(Node("meal", r, d.index, service, wins, float(r.get("cost") or 0),
                                  meal=meal))
            meal_groups.append((copies, d, meal))

    n = len(nodes) + 1  # +1 depot
    manager = pywrapcp.RoutingIndexManager(n, len(days), 0)
    routing = pywrapcp.RoutingModel(manager)

    coords = [hotel] + [(nd.ref["lat"], nd.ref["lng"]) for nd in nodes]
    travel = [[0] * n for _ in range(n)]
    for i in range(n):
        for j in range(n):
            if i != j:
                travel[i][j] = int(travel_fn(coords[i], coords[j]))
    service = [0] + [nd.service for nd in nodes]

    def time_cb(fi, ti):
        i, j = manager.IndexToNode(fi), manager.IndexToNode(ti)
        return service[i] + travel[i][j]

    def travel_cb(fi, ti):
        return travel[manager.IndexToNode(fi)][manager.IndexToNode(ti)]

    t_idx = routing.RegisterTransitCallback(time_cb)
    c_idx = routing.RegisterTransitCallback(travel_cb)
    routing.SetArcCostEvaluatorOfAllVehicles(c_idx)

    horizon = 1440 * (len(days) + 1)
    routing.AddDimension(t_idx, 24 * 60, horizon, False, "Time")
    time_dim = routing.GetDimensionOrDie("Time")
    time_dim.SetSpanCostCoefficientForAllVehicles(1)

    for v, d in enumerate(days):
        base = v * 1440
        lo, hi = base + min(d.start, d.end), base + d.end
        time_dim.CumulVar(routing.Start(v)).SetRange(lo, hi)
        time_dim.CumulVar(routing.End(v)).SetRange(lo, hi)
        routing.AddVariableMinimizedByFinalizer(time_dim.CumulVar(routing.Start(v)))

    for k, nd in enumerate(nodes):
        idx = manager.NodeToIndex(k + 1)
        base = nd.day * 1440
        lo = base + min(w[0] for w in nd.windows)
        hi = base + max(w[1] for w in nd.windows)
        cv = time_dim.CumulVar(idx)
        cv.SetRange(lo, hi)
        ws = sorted(nd.windows)
        for (s1, e1), (s2, e2) in zip(ws, ws[1:]):
            if s2 > e1 + 1:
                cv.RemoveInterval(base + e1 + 1, base + s2 - 1)
        routing.VehicleVar(idx).SetValues([-1, nd.day])

    # Unary dimensions with per-day capacities
    def unary(values: list[int], caps: list[int], name: str):
        cb = routing.RegisterUnaryTransitCallback(lambda fi: values[manager.IndexToNode(fi)])
        routing.AddDimensionWithVehicleCapacity(cb, 0, caps, True, name)

    unary([0] + [1 if nd.kind == "place" else 0 for nd in nodes],
          [d.max_activities for d in days], "Count")
    unary([0] + [1 if nd.high_effort else 0 for nd in nodes],
          [d.max_high_effort for d in days], "Effort")
    unary([0] + [int(round(nd.cost)) for nd in nodes],
          [max(0, int(d.budget_cap)) for d in days], "Spend")
    for cat in sorted({nd.category for nd in nodes if nd.kind == "place"}):
        unary([0] + [1 if (nd.kind == "place" and nd.category == cat) else 0 for nd in nodes],
              [variety_cap] * len(days), f"Cat_{cat}")

    for copies, cand in place_groups:
        idxs = [manager.NodeToIndex(k + 1) for k in copies]
        penalty = MANDATORY_PENALTY if (cand.mandatory or cand.pinned_day is not None) \
            else 30 + int(cand.score * SCORE_SCALE)
        routing.AddDisjunction(idxs, penalty, 1)
    for copies, d, meal in meal_groups:
        if copies:
            routing.AddDisjunction([manager.NodeToIndex(k + 1) for k in copies], MEAL_DROP_PENALTY, 1)

    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PARALLEL_CHEAPEST_INSERTION
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    limit = time_limit_s if time_limit_s is not None else min(6.0, 1.0 + 0.03 * n)
    params.time_limit.FromMilliseconds(int(limit * 1000))

    sol = routing.SolveWithParameters(params)
    results = [DayResult(d.trip_day) for d in days]
    if sol is None:
        log.warning("No solution found for city block (%d nodes)", n)
        for r, d in zip(results, days):
            r.missed_meals = [m for m, _ in d.meals]
        return results

    for v, d in enumerate(days):
        idx = routing.Start(v)
        got_meals = set()
        while not routing.IsEnd(idx):
            node = manager.IndexToNode(idx)
            if node != 0:
                nd = nodes[node - 1]
                arrive = sol.Min(time_dim.CumulVar(idx)) - v * 1440
                results[v].visits.append(Visit(nd.kind, nd.ref, arrive, arrive + (
                    int(nd.ref.get("duration", 60)) if nd.kind == "place" else nd.service), nd.meal))
                if nd.meal:
                    got_meals.add(nd.meal)
            idx = sol.Value(routing.NextVar(idx))
        results[v].missed_meals = [m for m, _ in d.meals if m not in got_meals]
    return results


def consecutive_high_effort(day: DayResult) -> bool:
    prev = False
    for v in day.visits:
        hi = v.kind == "place" and v.ref.get("effort", 0) >= HIGH_EFFORT
        if hi and prev:
            return True
        prev = hi if v.kind == "place" else False
    return False
