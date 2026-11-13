"""Evaluation endpoints: run the Off We Go vs LLM-only comparison on the server.

The server is the only place the Gemini key lives, so the baseline runs here.
To protect the free quota, one full run is allowed per ~20 hours, and results
are kept in the database.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import logging

from fastapi import APIRouter, HTTPException

from .. import db
from ..eval.run import run

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/eval")
KEY = "eval:results:v1"
COOLDOWN = dt.timedelta(hours=20)
_state: dict = {"running": False, "done": 0, "total": 0, "error": None}


async def _job(limit: int | None):
    try:
        res = await run(limit=limit, progress=lambda i, n: _state.update(done=i, total=n))
        await db.cache_set(KEY, res, ttl_hours=24 * 365)
    except Exception as exc:  # surfaced through GET /api/eval
        log.exception("evaluation failed")
        _state["error"] = str(exc)[:300]
    finally:
        _state["running"] = False


@router.post("/run")
async def start(limit: int | None = None):
    if _state["running"]:
        raise HTTPException(409, f"Already running ({_state['done']}/{_state['total']}).")
    last = await db.cache_get(KEY)
    if last and dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(last["generated_at"]) < COOLDOWN:
        raise HTTPException(429, f"Last run finished at {last['generated_at']}; one run per day keeps the free quota safe.")
    _state.update(running=True, done=0, total=limit or 50, error=None)
    asyncio.get_running_loop().create_task(_job(limit))
    return {"started": True}


@router.get("")
async def status(full: bool = False):
    res = await db.cache_get(KEY)
    if res and not full:
        res = {k: v for k, v in res.items() if k != "cases"}
    return {**_state, "result": res}
