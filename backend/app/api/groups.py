"""Group mode API: create, join, answer the quiz, get options, vote live, lock the plan."""

from __future__ import annotations

import asyncio
import datetime as dt
import logging
import secrets

from fastapi import APIRouter, Header, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import select

from .. import db
from ..config import settings
from ..schemas import TripRequest
from ..services import group as G
from ..services.planner import PlanError, plan_trip

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/groups")


# ------------------------------------------------------------------ live updates
class Hub:
    """In-memory WebSocket fan-out per group (one Render instance is enough here)."""

    def __init__(self):
        self.rooms: dict[str, set[WebSocket]] = {}

    async def join(self, gid: str, ws: WebSocket):
        await ws.accept()
        self.rooms.setdefault(gid, set()).add(ws)

    def leave(self, gid: str, ws: WebSocket):
        self.rooms.get(gid, set()).discard(ws)

    async def ping(self, gid: str, event: str):
        dead = []
        for ws in list(self.rooms.get(gid, ())):
            try:
                await ws.send_json({"event": event})
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.leave(gid, ws)


hub = Hub()


# ------------------------------------------------------------------ schemas
class CreateGroup(BaseModel):
    organiser_name: str = Field(min_length=1, max_length=40)
    title: str = Field(default="", max_length=80)
    origin: str | None = "delhi"
    days: int = Field(default=3, ge=1, le=14)
    window_start: dt.date
    window_end: dt.date
    scope: str = Field(default="IN", pattern="^(IN|abroad|any)$")
    deadline_hours: int = Field(default=48, ge=1, le=24 * 14)
    transport: str = "cab"
    stay_tier: str = "mid"


class JoinGroup(BaseModel):
    name: str = Field(min_length=1, max_length=40)


class Answers(BaseModel):
    themes: dict[str, int] = Field(default_factory=dict)
    avoid: list[str] = Field(default_factory=list)
    pace: str = "balanced"
    food_pref: str = "local"
    meals: list[str] = Field(default_factory=lambda: ["lunch", "dinner"])
    morning_person: bool = False
    niche: float = Field(default=0.4, ge=0, le=1)
    budget_max: float | None = Field(default=None, gt=0)   # PRIVATE
    dates: list[dt.date] = Field(default_factory=list)


class Vote(BaseModel):
    option_id: str


# ------------------------------------------------------------------ helpers
async def _load(gid: str) -> tuple[db.GroupRow, list[db.MemberRow]]:
    async with db.Session() as s:
        g = await s.get(db.GroupRow, gid)
        if g is None:
            raise HTTPException(404, "This group link doesn't exist (or has a typo).")
        rows = (await s.execute(select(db.MemberRow).where(db.MemberRow.group_id == gid)
                                .order_by(db.MemberRow.created_at))).scalars().all()
        return g, list(rows)


def _members(rows: list[db.MemberRow]) -> list[G.Member]:
    return [G.Member(id=r.id, name=r.name, answers=r.answers or {}, vote=r.vote) for r in rows]


def _me(rows: list[db.MemberRow], token: str | None) -> db.MemberRow | None:
    return next((r for r in rows if token and secrets.compare_digest(r.token, token)), None)


def _view(g: db.GroupRow, rows: list[db.MemberRow], token: str | None, organiser: str | None) -> dict:
    """What a person may see: everyone's progress, but only their OWN answers & satisfaction."""
    data = g.data
    me = _me(rows, token)
    is_org = bool(organiser and secrets.compare_digest(g.organiser_token, organiser))
    members = _members(rows)
    options = data.get("options", [])
    me_m = next((m for m in members if me and m.id == me.id), None)
    votes = {o["id"]: sum(1 for m in members if m.vote == o["id"]) for o in options}
    public_opts = []
    for o in options:
        public_opts.append({k: v for k, v in o.items() if k != "profile"} | {
            "votes": votes[o["id"]],
            "my_match": round(G.fit(me_m.weights, o["profile"]), 3) if me_m else None,
        })
    deadline = dt.datetime.fromisoformat(data["deadline"])
    return {
        "id": g.id, "title": data["title"], "status": data["status"], "days": data["days"],
        "origin": data.get("origin"), "scope": data["scope"],
        "window": {"start": data["window_start"], "end": data["window_end"]},
        "deadline": data["deadline"], "deadline_passed": deadline < dt.datetime.now(dt.UTC),
        "organiser_name": data["organiser_name"], "is_organiser": is_org,
        "members": [{"id": r.id, "name": r.name, "answered": bool((r.answers or {}).get("done")),
                     "voted": bool(r.vote), "is_me": bool(me and r.id == me.id)} for r in rows],
        "me": ({"id": me.id, "name": me.name, "answers": me.answers or {}, "vote": me.vote} if me else None),
        "options": public_opts, "options_stale": data.get("options_stale", False),
        "budget_note": data.get("budget_note"),
        "result": data.get("result"),
    }


async def _save_group(g: db.GroupRow, data: dict):
    async with db.Session() as s:
        row = await s.get(db.GroupRow, g.id)
        row.data = data
        await s.commit()


# ------------------------------------------------------------------ routes
@router.post("")
async def create_group(body: CreateGroup):
    if body.window_end < body.window_start:
        raise HTTPException(422, "The date window ends before it starts.")
    if (body.window_end - body.window_start).days + 1 < body.days:
        raise HTTPException(422, f"Your date window is shorter than a {body.days}-day trip.")
    if (body.window_end - body.window_start).days > 120:
        raise HTTPException(422, "Keep the date window under four months.")
    gid = secrets.token_urlsafe(6)
    org_token = secrets.token_urlsafe(18)
    mem_token = secrets.token_urlsafe(18)
    mid = secrets.token_urlsafe(6)
    deadline = dt.datetime.now(dt.UTC) + dt.timedelta(hours=body.deadline_hours)
    title = body.title.strip() or f"{body.organiser_name.strip()}'s trip"
    data = {"title": title, "organiser_name": body.organiser_name.strip(), "origin": body.origin,
            "days": body.days, "window_start": body.window_start.isoformat(),
            "window_end": body.window_end.isoformat(), "scope": body.scope,
            "deadline": deadline.isoformat(), "transport": body.transport, "stay_tier": body.stay_tier,
            "status": "collecting", "options": []}
    async with db.Session() as s:
        s.add(db.GroupRow(id=gid, organiser_token=org_token, data=data))
        s.add(db.MemberRow(id=mid, group_id=gid, token=mem_token, name=body.organiser_name.strip(), answers={}))
        await s.commit()
    return {"id": gid, "organiser_token": org_token, "member_token": mem_token, "member_id": mid}


@router.get("/{gid}")
async def get_group(gid: str, x_member_token: str | None = Header(default=None),
                    x_organiser_token: str | None = Header(default=None)):
    g, rows = await _load(gid)
    return _view(g, rows, x_member_token, x_organiser_token)


@router.post("/{gid}/members")
async def join(gid: str, body: JoinGroup):
    g, rows = await _load(gid)
    if g.data["status"] == "locked":
        raise HTTPException(409, "This trip is already locked in - ask the organiser to start a new group.")
    if len(rows) >= 30:
        raise HTTPException(409, "This group is full (30 people).")
    name = body.name.strip()
    if any(r.name.lower() == name.lower() for r in rows):
        name = f"{name} {len(rows) + 1}"
    mid, tok = secrets.token_urlsafe(6), secrets.token_urlsafe(18)
    async with db.Session() as s:
        s.add(db.MemberRow(id=mid, group_id=gid, token=tok, name=name, answers={}))
        await s.commit()
    await hub.ping(gid, "joined")
    return {"member_id": mid, "member_token": tok, "name": name}


@router.put("/{gid}/me")
async def save_answers(gid: str, body: Answers, x_member_token: str = Header()):
    g, rows = await _load(gid)
    me = _me(rows, x_member_token)
    if me is None:
        raise HTTPException(403, "We don't recognise you in this group - open the invite link again to join.")
    if g.data["status"] == "locked":
        raise HTTPException(409, "The trip is already locked in.")
    lo, hi = dt.date.fromisoformat(g.data["window_start"]), dt.date.fromisoformat(g.data["window_end"])
    answers = body.model_dump(mode="json")
    answers["dates"] = [d for d in answers["dates"] if lo <= dt.date.fromisoformat(d) <= hi]
    answers["done"] = True
    async with db.Session() as s:
        row = await s.get(db.MemberRow, me.id)
        row.answers = answers
        await s.commit()
    if g.data.get("options"):
        data = dict(g.data)
        data["options_stale"] = True
        await _save_group(g, data)
    await hub.ping(gid, "answered")
    return {"ok": True}


@router.post("/{gid}/options")
async def make_options(gid: str, x_organiser_token: str = Header()):
    g, rows = await _load(gid)
    if not secrets.compare_digest(g.organiser_token, x_organiser_token):
        raise HTTPException(403, "Only the organiser can generate options.")
    members = _members(rows)
    answered = [m for m in members if m.answered]
    if not answered:
        raise HTTPException(422, "Wait for at least one person (you count!) to finish the quiz.")
    stored = {}
    options = G.propose_options(answered, days=g.data["days"], origin=g.data.get("origin"),
                                scope=g.data["scope"], demo_only=not settings.live_places, stored=stored,
                                transport=g.data.get("transport", "cab"))
    if not options:
        raise HTTPException(422, "No destinations match this group's settings yet.")
    data = dict(g.data)
    data.update(options=options, status="voting", options_stale=False)
    fits = [o for o in options if o["fits_budget"]]
    data["budget_note"] = None if len(fits) == len(options) else (
        "Some options are a stretch for at least one person's budget." if fits else
        "Every option is above what at least one person can spend - the plan will keep costs tight.")
    async with db.Session() as s:  # options changed: old votes no longer mean anything
        for r in rows:
            row = await s.get(db.MemberRow, r.id)
            row.vote = None
        await s.commit()
    await _save_group(g, data)
    await hub.ping(gid, "options")
    return {"ok": True}


@router.post("/{gid}/vote")
async def vote(gid: str, body: Vote, x_member_token: str = Header()):
    g, rows = await _load(gid)
    me = _me(rows, x_member_token)
    if me is None:
        raise HTTPException(403, "Join the group before voting.")
    if g.data["status"] != "voting":
        raise HTTPException(409, "Voting isn't open right now.")
    if body.option_id not in {o["id"] for o in g.data["options"]}:
        raise HTTPException(422, "That option no longer exists - refresh to see the latest ones.")
    async with db.Session() as s:
        row = await s.get(db.MemberRow, me.id)
        row.vote = body.option_id
        await s.commit()
    await hub.ping(gid, "voted")
    # Everyone who joined has voted -> lock automatically
    g, rows = await _load(gid)
    if rows and all(r.vote for r in rows):
        try:
            await _lock(g, rows)
        except HTTPException as exc:
            log.warning("auto-lock failed: %s", exc.detail)
    return {"ok": True}


@router.post("/{gid}/lock")
async def lock(gid: str, x_organiser_token: str = Header()):
    g, rows = await _load(gid)
    if not secrets.compare_digest(g.organiser_token, x_organiser_token):
        raise HTTPException(403, "Only the organiser can lock the trip.")
    if g.data["status"] != "voting":
        raise HTTPException(409, "Generate options and vote first.")
    return await _lock(g, rows)


_lock_guard: dict[str, asyncio.Lock] = {}


async def _lock(g: db.GroupRow, rows: list[db.MemberRow]) -> dict:
    async with _lock_guard.setdefault(g.id, asyncio.Lock()):
        g, rows = await _load(g.id)
        if g.data["status"] == "locked":
            return g.data["result"]
        members = _members(rows)
        options = g.data["options"]
        winner, table = G.pick_winner(members, options)
        window = G.date_window(dt.date.fromisoformat(g.data["window_start"]),
                               dt.date.fromisoformat(g.data["window_end"]))
        dates = G.best_dates(members, window, g.data["days"])
        payload = G.trip_request_for(g.data, members, winner, dates["start"])
        payload.pop("_country_name", None)
        try:
            plan = await plan_trip(TripRequest(**payload), secrets.token_urlsafe(6))
        except PlanError as exc:
            raise HTTPException(422, str(exc))
        await db.save_trip(plan["id"], TripRequest(**payload).model_dump(mode="json"), plan)
        most = max(options, key=lambda o: table[o["id"]]["votes"])
        names = lambda o: " + ".join(c["name"] for c in o["cities"])  # noqa: E731
        voters = sum(1 for m in members if m.vote)
        if voters * 2 < len(members):
            reason = (f"Only {voters} of {len(members)} voted, so everyone's quiz answers carried more weight: "
                      f"{names(winner)} suits the whole group best.")
        elif most["id"] != winner["id"] and table[most["id"]]["votes"] > table[winner["id"]]["votes"]:
            reason = (f"{names(most)} got the most votes, but {names(winner)} keeps the whole group happier: "
                      "nobody ends up on a trip they really don't want (or can't afford).")
        elif table[winner["id"]]["votes"]:
            reason = "Most votes, and the fairest pick for everyone's tastes and budgets."
        else:
            reason = "Nobody voted, so we picked the option that suits everyone's answers best."
        result = {"option_id": winner["id"], "title": winner["title"], "emoji": winner["emoji"], "reason": reason,
                  "cities": [c["name"] for c in winner["cities"]], "trip_id": plan["id"],
                  "dates": dates, "fairness": round(table[winner["id"]]["min"], 3),
                  "votes": table[winner["id"]]["votes"], "voters": sum(1 for m in members if m.vote),
                  "locked_at": dt.datetime.now(dt.UTC).isoformat()}
        data = dict(g.data)
        data.update(status="locked", result=result)
        await _save_group(g, data)
        await hub.ping(g.id, "locked")
        return result


@router.websocket("/{gid}/ws")
async def ws(gid: str, websocket: WebSocket):
    await hub.join(gid, websocket)
    try:
        while True:  # keep-alive; clients may send pings
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        hub.leave(gid, websocket)
