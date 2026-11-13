import datetime as dt

import pytest

from app.providers.fx import convert, round_money
from app.schemas import Overrides, TripRequest
from app.services.intercity import arrival_local, leg_estimate
from app.services.maps_links import route_urls
from app.services.planner import PlanError, allocate_days, plan_trip


def test_allocate_days_minimum_one_each():
    assert allocate_days(5, [3.0, 1.0]) == [4, 1] or allocate_days(5, [3.0, 1.0]) == [3, 2]
    assert sum(allocate_days(7, [1, 1, 1])) == 7
    with pytest.raises(PlanError):
        allocate_days(1, [1, 1])


def test_currency_convert_and_rounding():
    rates = {"INR": 1.0, "THB": 0.4, "JPY": 1.75}
    assert convert(1000, "INR", "THB", rates) == pytest.approx(400)
    assert convert(400, "THB", "INR", rates) == pytest.approx(1000)
    assert round_money(1234.6, "JPY") == 1230
    assert round_money(7.4, "INR") == 7


def test_timezone_arrival():
    dep = dt.datetime(2027, 1, 14, 7, 30)
    arr = arrival_local(dep, 240, "Asia/Kolkata", "Asia/Bangkok")
    assert (arr.hour, arr.minute) == (13, 0)  # 07:30 IST + 4h = 11:30 IST = 13:00 ICT


def test_flight_chosen_abroad():
    a = {"name": "Delhi", "lat": 28.6, "lng": 77.2, "country": "IN"}
    b = {"name": "Bangkok", "lat": 13.75, "lng": 100.5, "country": "TH"}
    leg = leg_estimate(a, b, "cab", 4)
    assert leg["mode"] == "flight" and leg["estimate"]


def test_maps_links_split_long_days():
    pts = [(10 + i * 0.01, 70.0) for i in range(20)]
    urls = route_urls(pts, "walking")
    assert len(urls) == 3
    assert all("travelmode=walking" in u for u in urls)
    assert route_urls(pts[:1], "cab") == []


@pytest.mark.asyncio
async def test_multi_city_plan_shape():
    req = TripRequest(cities=["rishikesh", "mussoorie"], days=4, themes={"nature": 5, "adventure": 4},
                      start_date=dt.date(2027, 3, 5), budget_max=30000, food_pref="veg")
    plan = await plan_trip(req)
    assert len(plan["days"]) == 4
    assert [c["days"] for c in plan["cities"]] and sum(c["days"] for c in plan["cities"]) == 4
    assert plan["legs"][0]["from"] == "New Delhi"
    for d in plan["days"]:
        for it in d["items"]:
            if it["type"] == "meal":
                assert it["restaurant"]["veg"] in ("pure_veg", "veg_friendly", "unknown")


@pytest.mark.asyncio
async def test_budget_too_low_explains_why():
    req = TripRequest(cities=["bangkok"], country="TH", days=3, budget_max=3000)
    plan = await plan_trip(req)
    assert plan["status"] == "budget_too_low"
    assert plan["budget"]["notes"]


@pytest.mark.asyncio
async def test_edits_exclude_pin_and_order():
    base = dict(cities=["jaipur"], days=2, start_date=dt.date(2027, 2, 2), budget_max=20000,
                themes={"history": 5})
    plan = await plan_trip(TripRequest(**base))
    first = next(i for i in plan["days"][0]["items"] if i["type"] == "place")["place"]["id"]
    ov = Overrides(excluded=[first], pinned={1: ["jpr-patrika-gate"]})
    plan2 = await plan_trip(TripRequest(**base, overrides=ov))
    ids = [[i["place"]["id"] for i in d["items"] if i["type"] == "place"] for d in plan2["days"]]
    assert first not in ids[0] + ids[1]
    assert "jpr-patrika-gate" in ids[1]
    order = ["jpr-albert-hall", "jpr-hawa-mahal"]
    plan3 = await plan_trip(TripRequest(**base, overrides=Overrides(day_orders={0: order})))
    got = [i["place"]["id"] for i in plan3["days"][0]["items"] if i["type"] == "place"]
    assert got == order and plan3["days"][0]["frozen"]


def test_long_road_trips_become_flights_or_trains():
    a = {"name": "Delhi", "lat": 28.61, "lng": 77.21, "country": "IN"}
    b = {"name": "Udaipur", "lat": 24.58, "lng": 73.71, "country": "IN"}
    assert leg_estimate(a, b, "cab", 4)["mode"] == "flight"
    assert leg_estimate(a, b, "public", 4)["mode"] == "train"


@pytest.mark.asyncio
async def test_overnight_arrival_day_does_not_crash():
    # Delhi -> Bangkok by flight leaving 07:30; a 1-day trip with a late start must still plan
    req = TripRequest(cities=["bangkok"], country="TH", days=1, budget_max=80000, pace="relaxed",
                      start_date=dt.date(2027, 1, 15))
    plan = await plan_trip(req)
    assert len(plan["days"]) == 1
