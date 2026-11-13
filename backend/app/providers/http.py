"""Shared HTTP client with polite defaults, retries and exponential backoff."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

import httpx

from ..config import settings

log = logging.getLogger(__name__)

_client: httpx.AsyncClient | None = None


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            timeout=httpx.Timeout(25.0, connect=8.0),
            headers={"User-Agent": f"OffWeGo/1.0 (trip planner; {settings.contact_email})"},
            follow_redirects=True,
        )
    return _client


class UpstreamError(RuntimeError):
    """An external API failed after retries."""


async def request_json(method: str, url: str, *, retries: int = 3, backoff: float = 1.5,
                       **kwargs: Any) -> Any:
    """Request with retry on network errors, 429 and 5xx. Raises UpstreamError."""
    last: Exception | None = None
    for attempt in range(retries):
        try:
            resp = await client().request(method, url, **kwargs)
            if resp.status_code == 429 or resp.status_code >= 500:
                retry_after = resp.headers.get("retry-after")
                wait = float(retry_after) if retry_after and retry_after.isdigit() else backoff * (2 ** attempt)
                last = UpstreamError(f"{resp.status_code} from {url}")
                await asyncio.sleep(min(wait, 12))
                continue
            if resp.status_code >= 400:
                raise UpstreamError(f"{resp.status_code} from {url}: {resp.text[:200]}")
            return resp.json()
        except (httpx.TransportError, ValueError) as exc:
            last = exc
            await asyncio.sleep(backoff * (2 ** attempt))
    raise UpstreamError(str(last))
