"""Daily weather for trip dates.

* Dates within the next 15 days: Open-Meteo forecast.
* Further out: the same dates last year from Open-Meteo's archive (a climate proxy).
* Offline/demo: monthly climate normals with a deterministic daily draw.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import logging

from .. import db
from ..config import OFFLINE, settings
from ..data.catalog import CLIMATE
from .http import request_json

log = logging.getLogger(__name__)


def _condition(tmax: float, rain: bool) -> str:
    if rain:
        return "rain"
    if tmax >= 36:
        return "heat"
    if tmax <= 8:
        return "cold"
    return "clear" if tmax >= 18 else "cool"


def _generic_normals(lat: float) -> list[tuple[float, float]]:
    """Very rough fallback climate by latitude when we know nothing else."""
    if abs(lat) < 20:
        return [(31, .3)] * 12
    north = lat > 0
    base = [(12, .15), (14, .15), (18, .15), (23, .15), (27, .2), (30, .3),
            (31, .4), (30, .4), (27, .3), (23, .15), (17, .1), (13, .12)]
    return base if north else base[6:] + base[:6]


def climate_day(city_id: str, lat: float, date: dt.date) -> dict:
    normals = CLIMATE.get(city_id) or _generic_normals(lat)
    tmax, rain_p = normals[date.month - 1]
    h = int(hashlib.md5(f"{city_id}{date.isoformat()}".encode()).hexdigest(), 16)
    roll = (h % 1000) / 1000
    jitter = ((h // 1000) % 7) - 3
    rain = roll < rain_p
    t = tmax + jitter * 0.7
    return {"date": date.isoformat(), "tmax": round(t, 1), "rain_chance": round(rain_p, 2),
            "condition": _condition(t, rain), "source": "climate"}


async def daily_weather(city_id: str, lat: float, lng: float, dates: list[dt.date]) -> list[dict]:
    if not dates:
        return []
    fallback = [climate_day(city_id, lat, d) for d in dates]
    if settings.force_demo or OFFLINE.get():
        return fallback
    key = f"wx:{round(lat, 2)}:{round(lng, 2)}:{dates[0]}:{dates[-1]}"
    cached = await db.cache_get(key)
    if cached:
        return cached
    today = dt.date.today()
    try:
        if (dates[-1] - today).days <= 15 and dates[0] >= today:
            data = await request_json("GET", "https://api.open-meteo.com/v1/forecast", params={
                "latitude": lat, "longitude": lng, "timezone": "auto",
                "daily": "temperature_2m_max,precipitation_probability_max",
                "start_date": dates[0].isoformat(), "end_date": dates[-1].isoformat()}, retries=2)
            daily = data["daily"]
            out = []
            for i, d in enumerate(dates):
                t = daily["temperature_2m_max"][i]
                p = (daily["precipitation_probability_max"][i] or 0) / 100
                out.append({"date": d.isoformat(), "tmax": t, "rain_chance": p,
                            "condition": _condition(t, p >= 0.55), "source": "forecast"})
            await db.cache_set(key, out, ttl_hours=6)
            return out
        # Archive: same calendar dates last year (shifted to avoid Feb 29 issues)
        start = dates[0].replace(year=dates[0].year - 1) if not (dates[0].month == 2 and dates[0].day == 29) else dates[0] - dt.timedelta(days=366)
        end = start + (dates[-1] - dates[0])
        if end >= today:
            return fallback
        data = await request_json("GET", "https://archive-api.open-meteo.com/v1/archive", params={
            "latitude": lat, "longitude": lng, "timezone": "auto",
            "daily": "temperature_2m_max,precipitation_sum",
            "start_date": start.isoformat(), "end_date": end.isoformat()}, retries=2)
        daily = data["daily"]
        out = []
        for i, d in enumerate(dates):
            t = daily["temperature_2m_max"][i]
            mm = daily["precipitation_sum"][i] or 0
            if t is None:
                out.append(fallback[i])
                continue
            out.append({"date": d.isoformat(), "tmax": t, "rain_chance": min(1.0, mm / 10),
                        "condition": _condition(t, mm >= 5), "source": "last-year"})
        await db.cache_set(key, out, ttl_hours=24 * 7)
        return out
    except Exception as exc:
        log.warning("Open-Meteo failed, using climate normals: %s", exc)
        return fallback
