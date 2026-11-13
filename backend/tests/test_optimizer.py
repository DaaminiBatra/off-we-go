import copy

from app.data.demo_places import BANGKOK_FOOD, BANGKOK_PLACES, JAIPUR_FOOD, JAIPUR_PLACES
from app.providers.routing import leg_minutes_estimate
from app.services.hours import intervals_on, parse_opening_hours
from app.services.optimizer import HIGH_EFFORT, Candidate, DayContext, solve_city
from app.services.scoring import preference_score

MEALS = [("lunch", (750, 900)), ("dinner", (1170, 1320))]


def day(i, weekday, cond="clear", cap=5000, max_act=5, start=540, end=1290):
    return DayContext(index=i, trip_day=i, weekday=weekday, weather={"condition": cond, "tmax": 25},
                      sunrise=400, sunset=1090, start=start, end=end, max_activities=max_act,
                      meals=list(MEALS), budget_cap=cap, max_high_effort=1)


def run(places, food, days, weights=None, city="jaipur"):
    weights = weights or {"history": 5, "photography": 3, "markets": 3}
    cands = [Candidate(p, preference_score(p, weights)) for p in copy.deepcopy(places)]
    hotel = (13.75, 100.51) if city == "bangkok" else (30.12, 78.31) if city == "rishikesh" else (26.92, 75.82)
    return solve_city(cands, food, days, hotel,
                      lambda a, b: leg_minutes_estimate(a, b, "cab", city), time_limit_s=2)


def test_visits_respect_opening_hours_and_meal_windows():
    days = [day(0, 0), day(1, 1)]
    for r, d in zip(run(JAIPUR_PLACES, JAIPUR_FOOD, days), days):
        for v in r.visits:
            week = parse_opening_hours(v.ref.get("hours"))
            dur = v.ref.get("duration", 60) if v.kind == "place" else 45
            assert any(s <= v.arrive and v.arrive + dur <= e for s, e in intervals_on(week, d.weekday, default=(0, 1440))), v.ref["name"]
            if v.kind == "meal":
                lo, hi = dict(MEALS)[v.meal]
                assert lo <= v.arrive <= hi
        assert not r.missed_meals


def test_closed_day_is_respected():
    # Anokhi museum is closed on Mondays: on a Monday-only trip it must not appear
    res = run(JAIPUR_PLACES, JAIPUR_FOOD, [day(0, 0)], weights={"art": 5, "hidden_gems": 5})
    assert "jpr-anokhi-museum" not in {v.ref["id"] for v in res[0].visits}


def test_weekend_market_only_on_weekend():
    res = run(BANGKOK_PLACES, BANGKOK_FOOD, [day(0, 2), day(1, 5)], weights={"markets": 5}, city="bangkok")
    assert "bkk-chatuchak" not in {v.ref["id"] for v in res[0].visits}
    assert "bkk-chatuchak" in {v.ref["id"] for v in res[1].visits}


def test_rain_keeps_to_indoor_places():
    res = run(JAIPUR_PLACES, JAIPUR_FOOD, [day(0, 2, cond="rain")])
    assert all(v.ref.get("indoor") for v in res[0].visits if v.kind == "place")


def test_daily_budget_and_pace_caps():
    res = run(JAIPUR_PLACES, JAIPUR_FOOD, [day(0, 2, cap=800, max_act=3)])
    places = [v for v in res[0].visits if v.kind == "place"]
    assert len(places) <= 3
    assert sum(v.ref.get("cost", 0) for v in res[0].visits) <= 800


def test_at_most_one_high_effort_activity_per_day():
    from app.data.demo_places import RISHIKESH_FOOD, RISHIKESH_PLACES
    res = run(RISHIKESH_PLACES, RISHIKESH_FOOD, [day(0, 5), day(1, 6)], weights={"adventure": 5}, city="rishikesh")
    for r in res:
        assert sum(1 for v in r.visits if v.kind == "place" and v.ref.get("effort", 0) >= HIGH_EFFORT) <= 1


def test_mandatory_place_is_included():
    weights = {"food": 5}
    cands = [Candidate(p, preference_score(p, weights), mandatory=p["id"] == "jpr-jantar-mantar") for p in JAIPUR_PLACES]
    res = solve_city(cands, JAIPUR_FOOD, [day(0, 2)], (26.92, 75.82),
                     lambda a, b: leg_minutes_estimate(a, b, "cab", "jaipur"), time_limit_s=2)
    assert "jpr-jantar-mantar" in {v.ref["id"] for v in res[0].visits}
