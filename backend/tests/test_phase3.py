import base64
import datetime as dt

from fastapi.testclient import TestClient

import app.api.ai as ai
from app.main import app
from app.schemas import DoneItem, LiveState, Overrides, TripRequest
from app.services.agent import apply_ops
from app.services.planner import plan_trip


class ScriptedLLM:
    """Plays back canned JSON responses, recording prompts."""
    available = True

    def __init__(self, responses):
        self.responses, self.prompts = list(responses), []

    async def generate_json(self, prompt, *, images=None):
        self.prompts.append((prompt, len(images or [])))
        r = self.responses.pop(0)
        return r(prompt) if callable(r) else r


BASE = dict(cities=["jaipur"], days=2, themes={"history": 5, "photography": 4}, budget_max=20000,
            start_date=dt.date(2027, 2, 2))


async def test_surprise_planb_and_alternatives():
    plan = await plan_trip(TripRequest(**BASE))
    day = plan["days"][1]
    planned = {i["place"]["id"] for d in plan["days"] for i in d["items"] if i["type"] == "place"}
    assert day["surprise"] and day["surprise"]["place"]["id"] not in planned
    assert day["plan_b"]["items"] and all(it["type"] in ("place", "meal") for it in day["plan_b"]["items"])
    first = next(i for i in day["items"] if i["type"] == "place")
    assert first["alternatives"] and all(a["id"] not in planned for a in first["alternatives"])


async def test_live_replan_keeps_done_and_respects_rain():
    plan = await plan_trip(TripRequest(**BASE))
    first = next(i for i in plan["days"][0]["items"] if i["type"] == "place")
    ov = Overrides(live={0: LiveState(now="15:00", rain=True,
                                      done=[DoneItem(id=first["place"]["id"], start=first["start_min"], end=first["start_min"] + 45)])})
    p2 = await plan_trip(TripRequest(**BASE, overrides=ov))
    items = [i for i in p2["days"][0]["items"] if i["type"] == "place"]
    assert items[0]["place"]["id"] == first["place"]["id"] and items[0]["done"]
    assert all(i["place"]["indoor"] for i in items[1:])
    assert all(i["start_min"] >= 900 for i in items[1:])
    later = [i["place"]["id"] for d in p2["days"][1:] for i in d["items"] if i["type"] == "place"]
    assert first["place"]["id"] not in later


def test_apply_ops_matches_ui_overrides():
    req = {"cities": ["jaipur"], "overrides": {"pinned": {"0": ["a"]}, "excluded": []}}
    out = apply_ops(req, [{"op": "move", "place_id": "a", "day": 1}, {"op": "remove", "place_id": "b"},
                          {"op": "late", "day": 0, "now": "11:00", "minutes": 90}, {"op": "meals", "day": 1, "meals": ["dinner", "pizza"]}])
    o = out["overrides"]
    assert o["pinned"] == {"0": [], "1": ["a"]} and o["excluded"] == ["b"]
    assert o["live"]["0"] == {"now": "11:00", "late": 90} and o["meals_by_day"]["1"] == ["dinner"]


def test_ai_endpoints(monkeypatch):
    with TestClient(app) as c:
        # without a key: friendly 503s, curated events and a template story still work
        img = {"mime": "image/jpeg", "data": base64.b64encode(b"fakejpeg").decode()}
        assert c.post("/api/vibe", json={"images": [img]}).status_code == 503
        ev = c.get("/api/whats-on", params={"city_id": "jaipur", "start": "2027-01-10", "end": "2027-01-15"}).json()
        assert any("Literature" in e["name"] for e in ev["events"]) and ev["verified"] is False
        plan = c.post("/api/trips", json={**BASE, "start_date": "2027-02-02"}).json()
        st = c.post(f"/api/trips/{plan['id']}/story").json()
        assert st["source"] == "template" and plan["days"][0]["city"] in st["story"]

        # with a (scripted) LLM
        fake = ScriptedLLM([{"themes": {"nature": 4.6, "photography": 3, "bogus": 5}, "summary": "Misty hills and quiet cafes."}])
        monkeypatch.setattr(ai.llm_mod, "get_llm", lambda: fake)
        v = c.post("/api/vibe", json={"images": [img, img]}).json()
        assert v["themes"] == {"nature": 5, "photography": 3} and fake.prompts[0][1] == 2

        first = next(i for i in plan["days"][0]["items"] if i["type"] == "place")["place"]
        agent_llm = ScriptedLLM([
            {"tool": "get_day", "args": {"day": 1}},
            {"tool": "edit_plan", "args": {"ops": [{"op": "remove", "place_id": first["id"]}]}},
            lambda prompt: {"reply": "Done - removed it and the day was re-optimised." if "removed" in prompt else "?"},
        ])
        monkeypatch.setattr(ai.llm_mod, "get_llm", lambda: agent_llm)
        r = c.post(f"/api/trips/{plan['id']}/chat", json={"messages": [{"role": "user", "text": f"skip {first['name']}"}]}).json()
        assert r["changed"] and r["reply"].startswith("Done") and r["tools_used"] == ["get_day", "edit_plan"]
        saved = c.get(f"/api/trips/{plan['id']}").json()
        assert first["id"] in saved["request"]["overrides"]["excluded"]
        assert first["id"] not in {i["place"]["id"] for d in saved["plan"]["days"] for i in d["items"] if i["type"] == "place"}
