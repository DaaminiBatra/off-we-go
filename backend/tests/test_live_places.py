import asyncio
from types import SimpleNamespace

import app.providers.places as places


async def test_live_city_plans_fast_with_quick_tags(monkeypatch):
    """First visit to a non-demo city returns rule-based tags immediately;
    AI refinement runs in the background."""
    raw = [{"id": "osm-n1", "name": "City Palace", "lat": 24.57, "lng": 73.69,
            "tags": {"tourism": "museum", "wikidata": "Q1", "opening_hours": "Mo-Su 09:00-17:00"}},
           {"id": "osm-n2", "name": "Lake Viewpoint", "lat": 24.58, "lng": 73.68,
            "tags": {"tourism": "viewpoint"}}]
    food = [{"id": "osm-n3", "kind": "restaurant", "name": "Cafe", "lat": 24.57, "lng": 73.69,
             "cuisine": "indian", "veg": "unknown", "tier": "mid", "cost": None,
             "hours": None, "meals": ["lunch", "dinner"], "blurb": ""}]

    async def fake_fetch(city):
        return raw, food

    refined = asyncio.Event()

    async def fake_tag(r, *a):
        refined.set()
        return [places.heuristic_tags(x) for x in r]

    monkeypatch.setattr(places, "settings", SimpleNamespace(live_places=True, force_demo=False))
    monkeypatch.setattr(places, "fetch_osm", fake_fetch)
    monkeypatch.setattr(places, "tag_places", fake_tag)

    async def no_wiki(*a, **k):  # keep the test offline: CI has internet, Wikipedia would answer
        return []
    monkeypatch.setattr(places, "wiki_attractions", no_wiki)
    from app.db import init_db
    await init_db()
    attractions, rests, source = await places.get_city_places("udaipur")
    assert source == "osm" and len(attractions) == 2 and rests
    museum = next(a for a in attractions if a["name"] == "City Palace")
    assert museum["themes"]["history"] > 0.5 and museum["indoor"]
    await asyncio.wait_for(refined.wait(), 2)
    # second call comes straight from the database
    again, _, _ = await places.get_city_places("udaipur")
    assert {a["id"] for a in again} == {"osm-n1", "osm-n2"}
