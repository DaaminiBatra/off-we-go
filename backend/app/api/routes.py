"""HTTP API."""

from __future__ import annotations

import logging
import secrets

from fastapi import APIRouter, HTTPException

from .. import db
from ..config import settings
from ..data.catalog import COUNTRIES, ORIGINS
from ..providers.places import LiveDataUnavailable, NeedsLiveData, get_city_places
from ..schemas import SuggestRouteRequest, TripRequest
from ..services.planner import PlanError, plan_trip
from ..services.scoring import AVOID_LABELS, THEME_LABELS
from ..services.suggest import suggest_route

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api")


@router.get("/health")
async def health():
    return {"ok": True, "mode": "live" if settings.live_places else "demo",
            "live_routing": settings.live_routing, "db": "postgres" if db.IS_POSTGRES else "sqlite",
            "postgis": db.POSTGIS_ENABLED}


@router.get("/meta")
async def meta():
    """Everything the planner wizard needs to render its choices."""
    return {
        "live": settings.live_places,
        "themes": THEME_LABELS, "avoid": AVOID_LABELS,
        "origins": [{"id": k, "name": v["name"]} for k, v in ORIGINS.items()],
        "countries": [{
            "code": c["code"], "name": c["name"], "flag": c["flag"], "currency": c["currency"],
            "regions": [{"name": r["name"], "cities": [
                {"id": ci["id"], "name": ci["name"], "lat": ci["lat"], "lng": ci["lng"],
                 "demo": ci.get("demo", False),
                 "available": ci.get("demo", False) or settings.live_places}
                for ci in r["cities"]]} for r in c["regions"]],
        } for c in COUNTRIES],
        "currencies": ["INR", "USD", "EUR", "GBP", "THB", "JPY", "IDR", "VND", "AED"],
    }


@router.post("/suggest-route")
async def suggest(req: SuggestRouteRequest):
    try:
        return suggest_route(req.country, req.days, req.themes, req.origin)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


async def _plan(req: TripRequest, trip_id: str | None) -> dict:
    try:
        plan = await plan_trip(req, trip_id)
    except NeedsLiveData as exc:
        raise HTTPException(422, f"We don't have demo data for {exc} yet. Live mode (with API keys) "
                                 "unlocks every city - try Rishikesh, Mussoorie, Jaipur or Bangkok meanwhile.")
    except LiveDataUnavailable as exc:
        raise HTTPException(503, f"The free map servers are busy loading {exc}. Try again in a minute - "
                                 "once a city has loaded it stays fast.")
    except PlanError as exc:
        raise HTTPException(422, str(exc))
    await db.save_trip(plan["id"], req.model_dump(mode="json"), plan)
    return plan


@router.post("/trips")
async def create_trip(req: TripRequest):
    return await _plan(req, secrets.token_urlsafe(6))


@router.put("/trips/{trip_id}")
async def update_trip(trip_id: str, req: TripRequest):
    """Re-plan with the user's edits (overrides). Only unfrozen days are re-optimised."""
    return await _plan(req, trip_id)


@router.get("/trips/{trip_id}")
async def get_trip(trip_id: str):
    row = await db.load_trip(trip_id)
    if row is None:
        raise HTTPException(404, "Trip not found")
    return {"request": row.request, "plan": row.plan}


@router.get("/cities/{city_id}/places")
async def city_places(city_id: str):
    """Candidate places for the 'add a stop' drawer."""
    try:
        places, rests, source = await get_city_places(city_id)
    except NeedsLiveData as exc:
        raise HTTPException(422, f"No data for {exc} in demo mode.")
    except LiveDataUnavailable as exc:
        raise HTTPException(503, f"Couldn't load {exc} right now. Try again in a minute.")
    except KeyError:
        raise HTTPException(404, "Unknown city")
    return {"source": source,
            "places": [{k: p.get(k) for k in ("id", "name", "lat", "lng", "category", "blurb", "wiki",
                                               "duration", "cost", "indoor", "hours")} for p in places],
            "restaurants": [{k: r.get(k) for k in ("id", "name", "lat", "lng", "cuisine", "veg", "tier",
                                                    "cost", "meals", "hours")} for r in rests]}


@router.get("/debug/osm")
async def debug_osm():
    """Diagnostics: can this server reach the public OpenStreetMap (Overpass) mirrors?
    Uses a tiny query and returns no secrets."""
    import asyncio
    import time

    from ..providers import places as pl
    from ..providers.http import client

    q = '[out:json][timeout:10];node["tourism"="museum"](around:2000,26.9124,75.7873);out 3;'
    out = {}
    for url in pl.OVERPASS_URLS:
        t = time.monotonic()
        try:
            r = await asyncio.wait_for(client().post(url, data={"data": q}), 15)
            out[url] = {"status": r.status_code, "secs": round(time.monotonic() - t, 1), "body": r.text[:160]}
        except Exception as exc:
            out[url] = {"error": f"{type(exc).__name__}: {exc}"[:200], "secs": round(time.monotonic() - t, 1)}
    t = time.monotonic()
    try:
        from ..providers.wiki_places import wiki_attractions
        found = await asyncio.wait_for(wiki_attractions(24.5854, 73.7125), 15)
        out["wikipedia"] = {"ok": True, "places": len(found), "secs": round(time.monotonic() - t, 1)}
    except Exception as exc:
        out["wikipedia"] = {"error": f"{type(exc).__name__}: {exc}"[:200]}
    return {"mirrors": out, "last_errors": pl.LAST_OSM_ERRORS}


@router.get("/debug/llm")
async def debug_llm():
    """Diagnostics: does the configured LLM answer? Returns no secrets."""
    import time

    from ..providers.llm import get_llm
    llm = get_llm()
    if not llm.available:
        return {"available": False}
    t = time.monotonic()
    try:
        out = await llm.generate_json('Return JSON {"ok": true, "city": "Udaipur"}')
        return {"available": True, "ok": True, "reply": out, "secs": round(time.monotonic() - t, 1),
                "models": getattr(llm, "models", []),
                "answered_by": getattr(llm, "last_model", None)}
    except Exception as exc:
        return {"available": True, "ok": False, "error": str(exc)[:400], "models": getattr(llm, "models", [])}
