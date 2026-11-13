from fastapi.testclient import TestClient

from app.main import app


def test_api_flow():
    with TestClient(app) as c:
        assert c.get("/api/health").json()["ok"]
        meta = c.get("/api/meta").json()
        assert "adventure" in meta["themes"] and any(x["code"] == "TH" for x in meta["countries"])
        body = {"cities": ["jaipur"], "days": 2, "themes": {"history": 5}, "budget_max": 20000,
                "start_date": "2027-02-02"}
        plan = c.post("/api/trips", json=body).json()
        assert plan["days"] and plan["id"]
        got = c.get(f"/api/trips/{plan['id']}").json()
        assert got["plan"]["id"] == plan["id"]
        body["overrides"] = {"meals_by_day": {"0": ["dinner"]}}
        upd = c.put(f"/api/trips/{plan['id']}", json=body).json()
        assert [i["meal"] for i in upd["days"][0]["items"] if i["type"] == "meal"] == ["dinner"]
        assert c.get("/api/trips/nope").status_code == 404
        r = c.post("/api/trips", json={"cities": ["tokyo"], "country": "JP", "days": 2})
        assert r.status_code == 422 and "demo" in r.json()["detail"]
        s = c.post("/api/suggest-route", json={"country": "IN", "days": 6, "themes": {"adventure": 5}}).json()
        assert 1 <= len(s["cities"]) <= 4
