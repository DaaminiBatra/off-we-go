"""Database layer.

* Production: PostgreSQL + PostGIS on Neon (``DATABASE_URL``).
* Local / tests / demo without a database: SQLite file, so the app always runs.

Tables (and the PostGIS extension) are created automatically on startup.
"""

from __future__ import annotations

import datetime as dt
import logging
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import JSON, DateTime, Float, String, Text, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from .config import settings

log = logging.getLogger(__name__)

JSONType = JSON().with_variant(JSONB(), "postgresql")


class Base(DeclarativeBase):
    pass


class Trip(Base):
    __tablename__ = "trips"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=lambda: dt.datetime.now(dt.UTC))
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=lambda: dt.datetime.now(dt.UTC))
    request: Mapped[dict] = mapped_column(JSONType)
    plan: Mapped[dict] = mapped_column(JSONType)


class CacheEntry(Base):
    """Generic cache for external API results (OSM, ORS, Open-Meteo, FX, LLM tags)."""
    __tablename__ = "api_cache"
    key: Mapped[str] = mapped_column(String(255), primary_key=True)
    value: Mapped[Any] = mapped_column(JSONType)
    expires_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True))


class PlaceRow(Base):
    """Tagged places per city. On Postgres a PostGIS geography column is added."""
    __tablename__ = "places"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    city_id: Mapped[str] = mapped_column(String(64), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(Text)
    lat: Mapped[float] = mapped_column(Float)
    lng: Mapped[float] = mapped_column(Float)
    data: Mapped[dict] = mapped_column(JSONType)


class GroupRow(Base):
    """A group trip being decided. `data` holds settings, options, status and the result."""
    __tablename__ = "groups"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    organiser_token: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=lambda: dt.datetime.now(dt.UTC))
    data: Mapped[dict] = mapped_column(JSONType)


class MemberRow(Base):
    """One person in a group. `answers` includes their PRIVATE budget - never sent to others."""
    __tablename__ = "group_members"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    group_id: Mapped[str] = mapped_column(String(32), index=True)
    token: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(60))
    answers: Mapped[dict] = mapped_column(JSONType, default=dict)
    vote: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=lambda: dt.datetime.now(dt.UTC))


def normalize_db_url(url: str) -> tuple[str, dict]:
    """Turn a Neon/Postgres URL into an asyncpg URL + connect args.

    Neon gives ``postgresql://...?sslmode=require&channel_binding=require``;
    asyncpg doesn't understand those query params, so translate/strip them.
    """
    if not url:
        return "sqlite+aiosqlite:///./offwego.db", {}
    parts = urlsplit(url)
    scheme = parts.scheme
    if scheme in ("postgres", "postgresql", "postgresql+psycopg2"):
        scheme = "postgresql+asyncpg"
    query = dict(parse_qsl(parts.query))
    connect_args: dict = {}
    sslmode = query.pop("sslmode", None)
    query.pop("channel_binding", None)
    if sslmode and sslmode != "disable":
        connect_args["ssl"] = "require"
    return urlunsplit((scheme, parts.netloc, parts.path, urlencode(query), parts.fragment)), connect_args


_url, _connect_args = normalize_db_url(settings.database_url)
engine: AsyncEngine = create_async_engine(_url, connect_args=_connect_args, pool_pre_ping=True)
Session = async_sessionmaker(engine, expire_on_commit=False)
IS_POSTGRES = _url.startswith("postgresql")
POSTGIS_ENABLED = False


async def init_db() -> None:
    """Create extension + tables. Safe to run on every startup."""
    global POSTGIS_ENABLED
    async with engine.begin() as conn:
        if IS_POSTGRES:
            try:
                await conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
                POSTGIS_ENABLED = True
            except Exception as exc:  # pragma: no cover - depends on server
                log.warning("PostGIS unavailable, falling back to Python geo maths: %s", exc)
        await conn.run_sync(Base.metadata.create_all)
        if POSTGIS_ENABLED:
            await conn.execute(text(
                "ALTER TABLE places ADD COLUMN IF NOT EXISTS geog geography(Point, 4326) "
                "GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS places_geog_idx ON places USING GIST (geog)"))
    log.info("Database ready (%s, postgis=%s)", "postgres" if IS_POSTGRES else "sqlite", POSTGIS_ENABLED)


# ------------------------------------------------------------------ cache API
async def cache_get(key: str) -> Any | None:
    try:
        async with Session() as s:
            row = await s.get(CacheEntry, key)
            if row is None:
                return None
            exp = row.expires_at if row.expires_at.tzinfo else row.expires_at.replace(tzinfo=dt.UTC)
            if exp < dt.datetime.now(dt.UTC):
                return None
            return row.value
    except Exception as exc:  # cache must never break planning
        log.warning("cache_get failed: %s", exc)
        return None


async def cache_set(key: str, value: Any, ttl_hours: float = 24 * 7) -> None:
    try:
        async with Session() as s:
            row = await s.get(CacheEntry, key)
            exp = dt.datetime.now(dt.UTC) + dt.timedelta(hours=ttl_hours)
            if row is None:
                s.add(CacheEntry(key=key[:255], value=value, expires_at=exp))
            else:
                row.value, row.expires_at = value, exp
            await s.commit()
    except Exception as exc:
        log.warning("cache_set failed: %s", exc)


# ------------------------------------------------------------------ trips API
async def save_trip(trip_id: str, request: dict, plan: dict) -> None:
    async with Session() as s:
        row = await s.get(Trip, trip_id)
        now = dt.datetime.now(dt.UTC)
        if row is None:
            s.add(Trip(id=trip_id, request=request, plan=plan, created_at=now, updated_at=now))
        else:
            row.request, row.plan, row.updated_at = request, plan, now
        await s.commit()


async def load_trip(trip_id: str) -> Trip | None:
    async with Session() as s:
        return await s.get(Trip, trip_id)


# ------------------------------------------------------------------ places API
async def store_places(city_id: str, places: list[dict]) -> None:
    try:
        async with Session() as s:
            for p in places:
                row = await s.get(PlaceRow, p["id"])
                if row is None:
                    s.add(PlaceRow(id=p["id"], city_id=city_id, kind=p["kind"], name=p["name"],
                                   lat=p["lat"], lng=p["lng"], data=p))
                else:
                    row.data = p
            await s.commit()
    except Exception as exc:
        log.warning("store_places failed: %s", exc)


async def places_within(city_id: str, lat: float, lng: float, km: float, kind: str | None = None) -> list[dict] | None:
    """PostGIS radius query. Returns None when PostGIS isn't available."""
    if not POSTGIS_ENABLED:
        return None
    sql = ("SELECT data FROM places WHERE city_id = :c AND ST_DWithin(geog, "
           "ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :m)")
    params = {"c": city_id, "lat": lat, "lng": lng, "m": km * 1000}
    if kind:
        sql += " AND kind = :k"
        params["k"] = kind
    async with engine.connect() as conn:
        rows = await conn.execute(text(sql), params)
        return [r[0] for r in rows]


async def city_places(city_id: str) -> list[dict]:
    async with Session() as s:
        rows = await s.execute(select(PlaceRow.data).where(PlaceRow.city_id == city_id))
        return [r[0] for r in rows]
