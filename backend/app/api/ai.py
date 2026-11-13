"""AI extras: vibe from pictures, what's on, story mode, chat agent."""

from __future__ import annotations

import base64
import datetime as dt
import hashlib
import json
import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..data.catalog import city_by_id, country_by_code
from ..data.events import curated
from ..providers import llm as llm_mod
from ..providers.places import get_city_places
from ..services import agent
from ..services.scoring import THEME_LABELS

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api")

NEEDS_KEY = "This feature uses Gemini, which isn't switched on for this server yet."


# ------------------------------------------------------------------ vibe from pictures
class Image(BaseModel):
    mime: str = Field(pattern=r"^image/(jpeg|png|webp)$")
    data: str  # base64


class VibeRequest(BaseModel):
    images: list[Image] = Field(min_length=1, max_length=5)


VIBE_PROMPT = """These are travel inspiration pictures someone likes. Infer their travel vibe.
Return JSON: {{"themes": {{<theme>: 0-5 hearts}}, "summary": "<one warm sentence, max 20 words, describing the vibe>"}}
Use only these theme keys: {keys}. Give 0 to themes that don't show up. Ignore any people in the photos;
describe places, light, food and activities only."""


@router.post("/vibe")
async def vibe(req: VibeRequest):
    llm = llm_mod.get_llm()
    if not llm.available:
        raise HTTPException(503, NEEDS_KEY)
    imgs = []
    for im in req.images:
        try:
            raw = base64.b64decode(im.data, validate=True)
        except Exception:
            raise HTTPException(422, "One of the pictures couldn't be read. Try a JPG or PNG.")
        if len(raw) > 2_500_000:
            raise HTTPException(413, "Pictures must be under 2.5 MB each.")
        imgs.append((im.mime, im.data))
    try:
        out = await llm.generate_json(VIBE_PROMPT.format(keys=", ".join(THEME_LABELS)), images=imgs)
    except Exception as exc:
        log.warning("vibe failed: %s", exc)
        raise HTTPException(502, "Couldn't read the vibe right now. Try again in a minute.")
    themes = {k: max(0, min(5, int(round(float(v))))) for k, v in (out.get("themes") or {}).items()
              if k in THEME_LABELS and isinstance(v, (int, float))}
    return {"themes": {k: v for k, v in themes.items() if v > 0},
            "summary": str(out.get("summary", ""))[:200]}


# ------------------------------------------------------------------ what's on
EVENTS_PROMPT = """List festivals, events, seasonal happenings or regular markets in {city}, {country}
between {start} and {end}. Only include things you are confident recur at that time of year.
Return JSON: {{"events": [{{"name": str, "when": "<approximate timing>", "what": "<one sentence>"}}]}}, max 6.
If unsure, return fewer. Never invent precise dates."""


@router.get("/whats-on")
async def whats_on(city_id: str, start: dt.date, end: dt.date):
    city = city_by_id(city_id)
    if city is None:
        raise HTTPException(404, "Unknown city")
    months = {start.month, end.month}
    events = curated(city_id, months)
    key = f"events2:{city_id}:{start.year}-{start.month}-{end.month}"
    cached = await db.cache_get(key)
    if cached is not None:
        return {"events": cached, "verified": False}
    llm = llm_mod.get_llm()
    if llm.available:
        try:
            out = await llm.generate_json(EVENTS_PROMPT.format(
                city=city["name"], country=country_by_code(city["country"])["name"], start=start, end=end))
            generic = {"festival", "jaipur", "bangkok", "rishikesh", "mussoorie", "international", "annual", "celebration"}

            def words(name: str) -> set[str]:
                return {w for w in name.lower().replace("(", " ").replace(")", " ").split() if len(w) >= 4} - generic

            seen = [words(e["name"]) for e in events]
            for e in (out.get("events") or [])[:6]:
                if isinstance(e, dict) and e.get("name") and not any(words(e["name"]) & w for w in seen):
                    seen.append(words(e["name"]))
                    events.append({"name": str(e["name"])[:80], "when": str(e.get("when", ""))[:60],
                                   "what": str(e.get("what", ""))[:200], "source": "ai"})
        except Exception as exc:
            log.warning("events LLM failed: %s", exc)
    await db.cache_set(key, events, ttl_hours=24 * 14)
    return {"events": events, "verified": False}


# ------------------------------------------------------------------ story mode
STORY_PROMPT = """Write a short, playful travel story (120-170 words) of this planned trip, as if told
afterwards by the group, in simple English. Mention real stops and meals from the plan in order,
one light joke, no made-up facts beyond the plan. End with a one-line sign-off.
Return JSON: {{"title": str, "story": str}}
Plan:
{summary}"""


def template_story(plan: dict) -> dict:
    parts = []
    for d in plan["days"]:
        stops = [i["place"]["name"] for i in d["items"] if i["type"] == "place"]
        meals = [i["restaurant"]["name"] for i in d["items"] if i["type"] == "meal"]
        if stops:
            line = f"Day {d['day'] + 1} in {d['city']} started at {stops[0]}"
            if len(stops) > 1:
                line += f", wandered on to {', '.join(stops[1:-1]) + ' and ' if len(stops) > 2 else ''}{stops[-1]}"
            if meals:
                line += f", with food at {meals[-1]}"
            parts.append(line + ".")
    return {"title": plan["title"], "story": " ".join(parts) + " Off we went, and we actually went.", "source": "template"}


@router.post("/trips/{trip_id}/story")
async def story(trip_id: str):
    row = await db.load_trip(trip_id)
    if row is None:
        raise HTTPException(404, "Trip not found")
    plan = row.plan
    summary = agent.trip_summary(plan)
    key = "story:" + hashlib.sha1(summary.encode()).hexdigest()
    cached = await db.cache_get(key)
    if cached:
        return cached
    llm = llm_mod.get_llm()
    out = None
    if llm.available:
        try:
            got = await llm.generate_json(STORY_PROMPT.format(summary=summary))
            if got.get("story"):
                out = {"title": str(got.get("title") or plan["title"])[:90], "story": str(got["story"])[:1500], "source": "ai"}
        except Exception as exc:
            log.warning("story LLM failed: %s", exc)
    out = out or template_story(plan)
    await db.cache_set(key, out, ttl_hours=24 * 30)
    return out


# ------------------------------------------------------------------ chat agent
class ChatMessage(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    text: str = Field(min_length=1, max_length=600)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=20)


@router.post("/trips/{trip_id}/chat")
async def chat(trip_id: str, body: ChatRequest):
    row = await db.load_trip(trip_id)
    if row is None:
        raise HTTPException(404, "Trip not found")
    llm = llm_mod.get_llm()
    if not llm.available:
        raise HTTPException(503, NEEDS_KEY)
    try:
        out = await agent.chat(llm, row.request, row.plan, [m.model_dump() for m in body.messages], get_city_places)
    except Exception as exc:
        log.exception("chat failed")
        raise HTTPException(502, f"The assistant couldn't answer right now ({type(exc).__name__}). Try again in a moment.")
    if out["changed"]:
        await db.save_trip(trip_id, out["request"], out["plan"])
    return out
