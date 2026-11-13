import app.providers.wiki_places as wp
from app.providers.places import nearby_food_slots
from app.services.tagging import heuristic_tags


async def test_wikipedia_fallback_keeps_sights_and_drops_noise(monkeypatch):
    async def fake(method, url, **kw):
        return {"query": {"pages": [
            {"pageid": 1, "title": "City Palace, Udaipur", "description": "palace complex in Udaipur",
             "coordinates": [{"lat": 24.576, "lon": 73.683}], "pageprops": {"wikibase_item": "Q1"}},
            {"pageid": 2, "title": "Udaipur City railway station", "description": "railway station",
             "coordinates": [{"lat": 24.57, "lon": 73.70}]},
            {"pageid": 3, "title": "Lake Pichola", "description": "artificial lake in Udaipur",
             "coordinates": [{"lat": 24.572, "lon": 73.679}]},
            {"pageid": 4, "title": "Some Person", "description": "Indian politician"},
        ]}}
    monkeypatch.setattr(wp, "request_json", fake)
    got = await wp.wiki_attractions(24.58, 73.71)
    assert [g["name"] for g in got] == ["City Palace, Udaipur", "Lake Pichola"]
    palace = heuristic_tags(got[0])
    assert palace["themes"]["history"] > 0.9 and palace["wiki"] == "City Palace, Udaipur"
    assert palace["hours_verified"] is False
    food = nearby_food_slots([palace])
    assert food[0]["generic"] and "near City Palace" in food[0]["name"]
