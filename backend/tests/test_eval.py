"""Evaluation harness: the checker catches each kind of mistake, and a full
(scripted) run produces a well-formed comparison."""

import asyncio
import datetime as dt
import re

from app.eval import run as runner
from app.eval.baseline import parse_reply
from app.eval.cases import make_cases
from app.eval.validator import CityData, Context, EvalDay, Item, check, parse_hhmm
from app.schemas import TripRequest


def _ctx(**kw):
    places = {
        "a": {"id": "a", "name": "Fort", "lat": 26.98, "lng": 75.85, "hours": "Mo-Su 09:00-17:00", "duration": 120,
              "cost": 500, "effort": 0.4, "themes": {"history": 1.0}, "category": "history", "popularity": 0.9},
        "b": {"id": "b", "name": "Hike", "lat": 26.90, "lng": 75.80, "hours": "Mo-Su 06:00-18:00", "duration": 90,
              "cost": 0, "effort": 0.9, "themes": {"nature": 0.9, "adventure": 0.6}, "category": "nature", "popularity": 0.5},
        "c": {"id": "c", "name": "Climb", "lat": 26.91, "lng": 75.81, "hours": None, "duration": 60,
              "cost": 0, "effort": 0.95, "themes": {"adventure": 1.0}, "category": "adventure", "popularity": 0.4},
    }
    rests = {"r1": {"id": "r1", "name": "Kebab", "lat": 26.92, "lng": 75.82, "veg": "nonveg", "cost": 400, "hours": None},
             "r2": {"id": "r2", "name": "Thali", "lat": 26.92, "lng": 75.82, "veg": "pure_veg", "cost": 300, "hours": None}}
    req = TripRequest(cities=["jaipur"], days=1, budget_max=kw.get("budget", 50000), food_pref=kw.get("food", "veg"),
                      pace="relaxed", transport="cab", themes={"history": 5}, avoid=kw.get("avoid", []))
    city = CityData("jaipur", "INR", places, rests, {"cab": 16})
    return Context(req=req, cities={"jaipur": city}, rates={"INR": 1.0}, fixed_home=1000, group=2)


def _day(items, start=540, end=1260):
    return [EvalDay(0, "jaipur", dt.date(2027, 3, 1), start, end, items)]


def test_clean_plan_passes():
    res = check(_day([Item("place", "a", 600, 720), Item("meal", "r2", 780, 840, "lunch")]), _ctx())
    assert not res["any"], res["violations"]
    assert res["metrics"]["places"] == 1


def test_each_rule_is_caught():
    ctx = _ctx(budget=1200, avoid=["extreme_sports"])
    items = [
        Item("place", "a", 1000, 1100),            # closes 17:00 -> closed; 100 < 0.6*120? no (100>72)
        Item("place", "b", 1105, 1120),            # 5 min gap for ~10 km -> travel; 15 min of 90 -> rushed
        Item("place", "c", 1125, 1185),            # 2nd strenuous on relaxed pace; avoided (extreme sports)
        Item("meal", "r1", 1190, 1240, "dinner"),  # non-veg for a vegetarian
        Item("place", "ghost", 1245, 1250),        # not in the data
        Item("place", "a", 1250, 1255),            # repeat
    ]
    res = check(_day(items), ctx)
    for cat in ["closed", "travel", "overpacked", "diet", "invented", "repeat", "avoid", "budget"]:
        assert res["flags"][cat], (cat, res["violations"])


def test_outside_usable_window_is_travel_violation():
    res = check(_day([Item("place", "a", 560, 680)], start=800), _ctx())
    assert res["flags"]["travel"]


def test_parse_hhmm_and_reply_are_forgiving():
    assert parse_hhmm("9:30 PM") == 21 * 60 + 30 and parse_hhmm("12:05 AM") == 5 and parse_hhmm("bad") is None
    skel = _day([])
    days = parse_reply({"days": [{"day": 1, "items": [{"type": "place", "id": "a", "start": "10:00", "end": "11:00"},
                                                      "junk", {"type": "meal", "id": "r2", "start": None}]},
                                 {"day": 9, "items": []}]}, skel)
    assert [i.id for i in days[0].items] == ["a", "r2"]
    assert parse_reply("not json", skel)[0].items == []


def test_cases_are_deterministic_and_varied():
    a, b = make_cases(), make_cases()
    assert [r.model_dump() for _, r in a] == [r.model_dump() for _, r in b]
    assert len(a) == 50
    assert {r.country for _, r in a} == {"IN", "TH"}
    assert any(len(r.cities) > 1 for _, r in a)


class SloppyLLM:
    """Stands in for the baseline: schedules every candidate back to back from 07:00."""
    available = True
    last_model = "scripted"

    async def generate_json(self, prompt, *, images=None):
        days = re.findall(r"^Day (\d+):", prompt, re.M)
        ids = re.findall(r'"id": "([^"]+)"', prompt)[:4]
        return {"days": [{"day": int(d), "items": [{"type": "place", "id": pid, "start": f"{7 + k}:00", "end": f"{7 + k}:30"}
                                                    for k, pid in enumerate(ids)]} for d in days]}


def test_full_run_compares_both_planners(monkeypatch):
    monkeypatch.setattr(runner, "get_llm", lambda: SloppyLLM())
    res = asyncio.run(runner.run(limit=3, pause=0))
    assert res["n_cases"] == 3 and res["n_paired"] == 3
    assert res["llm"]["any"] > res["offwego"]["any"]
    assert set(res["offwego"]["rates"]) == set(res["categories"])
    assert res["examples"]
