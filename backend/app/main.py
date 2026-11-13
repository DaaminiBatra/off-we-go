"""FastAPI entrypoint: `uvicorn app.main:app`."""

from __future__ import annotations

import logging
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from .api.ai import router as ai_router
from .api.evaluation import router as eval_router
from .api.groups import router as groups_router
from .api.routes import router
from .config import settings
from .db import init_db

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield


app = FastAPI(title="Off We Go API", version="1.0.0", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.frontend_origins.split(",") if o.strip()],
    # Vercel preview deployments get unique URLs
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_methods=["*"], allow_headers=["*"],
)
app.include_router(router)
app.include_router(groups_router)
app.include_router(ai_router)
app.include_router(eval_router)

log = logging.getLogger("offwego")


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    """Return a readable JSON error (with CORS headers) instead of a bare 500."""
    log.exception("Unhandled error on %s", request.url.path)
    resp = JSONResponse({"detail": "Something went wrong while planning. Please try again."}, status_code=500)
    origin = request.headers.get("origin", "")
    allowed = [o.strip() for o in settings.frontend_origins.split(",")]
    if origin in allowed or re.fullmatch(r"https://.*\.vercel\.app", origin):
        resp.headers["Access-Control-Allow-Origin"] = origin  # error responses skip the CORS middleware
    return resp


@app.get("/")
async def root():
    return {"name": "Off We Go API", "docs": "/docs", "health": "/api/health"}
