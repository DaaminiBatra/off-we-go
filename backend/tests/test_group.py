import datetime as dt

from fastapi.testclient import TestClient

from app.main import app
from app.services import group as G


def M(i, themes, budget=None, vote=None, dates=None, **kw):
    ans = {"done": True, "themes": themes, "budget_max": budget, **kw}
    if dates:
        ans["dates"] = dates
    return G.Member(id=f"m{i}", name=f"P{i}", answers=ans, vote=vote)


def test_combined_preferences_rules():
    ms = [M(1, {"adventure": 5}, 20000, food_pref="veg", avoid=["crowds"], pace="packed"),
          M(2, {"history": 4, "adventure": 1}, 9000, food_pref="local", pace="relaxed"),
          M(3, {"food": 5}, 15000, food_pref="jain", pace="balanced", avoid=["late_nights"])]
    p = G.combined_preferences(ms)
    assert p["budget_max"] == 9000                         # everyone can afford it
    assert p["food_pref"] == "jain"                       # strictest food rule wins
    assert p["avoid"] == ["crowds", "late_nights"]         # every avoid respected
    assert p["pace"] == "balanced"                         # median pace
    assert set(p["themes"]) >= {"adventure", "food"}


def test_three_distinct_options():
    ms = [M(1, {"adventure": 5, "nature": 4}, 30000), M(2, {"history": 5, "food": 4}, 30000)]
    opts = G.propose_options(ms, days=3, origin="delhi", scope="any", demo_only=True)
    assert len(opts) == 3
    assert len({o["cities"][0]["id"] for o in opts}) == 3
    assert len({o["flavour"] for o in opts}) == 3


def test_budget_filter_prefers_affordable():
    ms = [M(i, {"food": 5, "nightlife": 5, "markets": 4}, 15000) for i in range(4)]
    opts = G.propose_options(ms, days=3, origin="delhi", scope="any", demo_only=True)
    assert opts[0]["fits_budget"]                          # Bangkok loves food & nights but is too pricey
    assert all(o["cities"][0]["id"] != "bangkok" or not o["fits_budget"] for o in opts)


def test_maximin_protects_the_least_happy_person():
    a = {"id": "a", "profile": {k: 0.0 for k in G.THEMES} | {"adventure": 1.0}, "cost_pp_inr": 5000}
    b = {"id": "b", "profile": {k: 0.4 for k in G.THEMES}, "cost_pp_inr": 5000}
    # Two adrenaline fans vote A, one history lover votes B; B is OK for everyone
    ms = [M(1, {"adventure": 5}, vote="a"), M(2, {"adventure": 5}, vote="a"), M(3, {"history": 5}, vote="b")]
    winner, table = G.pick_winner(ms, [a, b])
    assert table["a"]["votes"] == 2
    assert winner["id"] == "b"                              # fairness beats a 2-1 majority here
    assert table["b"]["min"] > table["a"]["min"]


def test_ties_fall_back_to_votes():
    same = {k: 0.5 for k in G.THEMES}
    a = {"id": "a", "profile": same, "cost_pp_inr": 1}
    b = {"id": "b", "profile": same, "cost_pp_inr": 1}
    ms = [M(1, {"history": 3}), M(2, {"history": 3})]       # nobody voted -> equal
    winner, _ = G.pick_winner(ms, [a, b])
    assert winner["id"] in ("a", "b")


def test_best_dates_intersection_and_missing():
    w = G.date_window(dt.date(2026, 12, 1), dt.date(2026, 12, 10))
    ms = [M(1, {}, dates=["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]),
          M(2, {}, dates=["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08"]),
          M(3, {})]  # no dates marked = flexible
    r = G.best_dates(ms, w, 3)
    assert r == {"start": "2026-12-05", "end": "2026-12-07", "everyone": True, "missing": []}
    ms.append(M(4, {}, dates=["2026-12-01"]))
    r2 = G.best_dates(ms, w, 3)
    assert not r2["everyone"] and r2["missing"] == ["P4"]


def test_group_flow_end_to_end_with_privacy_and_live_updates():
    with TestClient(app) as c:
        g = c.post("/api/groups", json={"organiser_name": "Daamini", "origin": "delhi", "days": 2,
                                        "window_start": "2026-12-01", "window_end": "2026-12-10",
                                        "scope": "IN"}).json()
        gid, org, me = g["id"], g["organiser_token"], g["member_token"]
        b = c.post(f"/api/groups/{gid}/members", json={"name": "Riya"}).json()
        k = c.post(f"/api/groups/{gid}/members", json={"name": "Kabir"}).json()
        with c.websocket_connect(f"/api/groups/{gid}/ws") as ws:
            for tok, themes, budget in [(me, {"nature": 5}, 20000), (b["member_token"], {"history": 5}, 12000),
                                        (k["member_token"], {"adventure": 4}, 25000)]:
                r = c.put(f"/api/groups/{gid}/me", headers={"x-member-token": tok},
                          json={"themes": themes, "budget_max": budget, "dates": ["2026-12-05", "2026-12-06"]})
                assert r.status_code == 200
            assert ws.receive_json()["event"] == "answered"
        # someone else's view never contains budgets
        view = c.get(f"/api/groups/{gid}", headers={"x-member-token": b["member_token"]}).json()
        assert "20000" not in str(view["members"]) and view["me"]["answers"]["budget_max"] == 12000
        assert all("answers" not in m for m in view["members"])
        assert c.post(f"/api/groups/{gid}/options", headers={"x-organiser-token": "nope"}).status_code == 403
        assert c.post(f"/api/groups/{gid}/options", headers={"x-organiser-token": org}).status_code == 200
        view = c.get(f"/api/groups/{gid}", headers={"x-member-token": me}).json()
        assert view["status"] == "voting" and len(view["options"]) == 3
        assert "profile" not in view["options"][0]
        opt = view["options"][0]["id"]
        for tok in (me, b["member_token"], k["member_token"]):  # last vote auto-locks
            assert c.post(f"/api/groups/{gid}/vote", headers={"x-member-token": tok},
                          json={"option_id": opt}).status_code == 200
        view = c.get(f"/api/groups/{gid}").json()
        assert view["status"] == "locked"
        res = view["result"]
        assert res["dates"]["start"] == "2026-12-05" and res["dates"]["everyone"]
        assert res["reason"]
        trip = c.get(f"/api/trips/{res['trip_id']}").json()
        assert trip["request"]["budget_max"] == 12000 and trip["request"]["group_size"] == 3
        assert c.post(f"/api/groups/{gid}/members", json={"name": "Late"}).status_code == 409
