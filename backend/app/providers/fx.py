"""Exchange rates (Frankfurter API, free & keyless) with offline fallback."""

from __future__ import annotations

import logging

from .. import db
from ..config import settings
from ..data.catalog import DEMO_FX_PER_INR
from .http import request_json

log = logging.getLogger(__name__)


async def rates_per_inr() -> tuple[dict[str, float], str]:
    """Units of each currency per 1 INR, and the source label."""
    rates = dict(DEMO_FX_PER_INR)
    if settings.force_demo:
        return rates, "demo rates"
    cached = await db.cache_get("fx:INR")
    if cached:
        rates.update(cached)
        return rates, "Frankfurter (ECB)"
    for url in ("https://api.frankfurter.dev/v1/latest", "https://api.frankfurter.app/latest"):
        try:
            data = await request_json("GET", url, params={"base": "INR"}, retries=2)
            live = {k: float(v) for k, v in data.get("rates", {}).items()}
            live["INR"] = 1.0
            await db.cache_set("fx:INR", live, ttl_hours=12)
            rates.update(live)  # currencies ECB lacks (e.g. VND, AED) keep demo values
            return rates, "Frankfurter (ECB)"
        except Exception as exc:
            log.warning("Frankfurter %s failed: %s", url, exc)
    return rates, "demo rates"


def convert(amount: float, from_cur: str, to_cur: str, rates: dict[str, float]) -> float:
    if from_cur == to_cur:
        return amount
    if from_cur not in rates or to_cur not in rates:
        raise ValueError(f"Unsupported currency {from_cur}->{to_cur}")
    inr = amount / rates[from_cur]
    return inr * rates[to_cur]


def round_money(amount: float, currency: str) -> int:
    """Round to a sensible display precision per currency."""
    step = {"IDR": 1000, "VND": 1000, "JPY": 10}.get(currency, 10 if amount >= 100 else 1)
    return int(round(amount / step) * step)
