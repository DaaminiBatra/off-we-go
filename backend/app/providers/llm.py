"""Provider-agnostic LLM wrapper. Default provider: Google Gemini (free tier).

Only place names, OSM tags and public descriptions are ever sent - never user
names, budgets or other personal data.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any, Protocol

from ..config import settings
from .http import UpstreamError, request_json

log = logging.getLogger(__name__)


class LLMProvider(Protocol):
    available: bool

    async def generate_json(self, prompt: str, *, images: list[tuple[str, str]] | None = None) -> Any: ...


class NullProvider:
    available = False

    async def generate_json(self, prompt: str, *, images=None) -> Any:
        raise UpstreamError("No LLM configured")


class GeminiProvider:
    """Gemini via REST. Retries with backoff; walks a list of free-tier models."""

    available = True
    _working: str | None = None  # shared across instances: last model that answered
    last_model: str | None = None
    URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

    def __init__(self, api_key: str, model: str):
        self.api_key = api_key
        self.models = list(dict.fromkeys([model, "gemini-2.5-flash", "gemini-flash-latest",
                                          "gemini-2.5-flash-lite", "gemini-flash-lite-latest"]))
        self._sem = asyncio.Semaphore(2)  # stay well inside free-tier RPM

    async def generate_json(self, prompt: str, *, images: list[tuple[str, str]] | None = None) -> Any:
        parts: list[dict] = [{"text": prompt}]
        for mime, b64 in images or []:
            parts.append({"inline_data": {"mime_type": mime, "data": b64}})
        body = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.3},
        }
        last: Exception | None = None
        async with self._sem:
            # Try the model that worked last time first; fail over quickly (free-tier
            # quotas differ per model, and a refused model shouldn't cost a minute).
            order = sorted(self.models, key=lambda m: m != GeminiProvider._working)
            for model in order:
                try:
                    data = await request_json(
                        "POST", self.URL.format(model=model), json=body,
                        headers={"x-goog-api-key": self.api_key}, retries=1, backoff=1.0)
                    text = data["candidates"][0]["content"]["parts"][0]["text"]
                    GeminiProvider._working = model
                    self.last_model = model
                    return _parse_json(text)
                except (UpstreamError, KeyError, IndexError, ValueError) as exc:
                    last = exc
                    log.warning("Gemini model %s failed: %s", model, exc)
        raise UpstreamError(f"All Gemini models failed: {last}")


def _parse_json(text: str) -> Any:
    text = text.strip()
    text = re.sub(r"^```(?:json)?|```$", "", text, flags=re.M).strip()
    return json.loads(text)


def get_llm() -> LLMProvider:
    if settings.gemini_api_key and not settings.force_demo:
        return GeminiProvider(settings.gemini_api_key, settings.gemini_model)
    return NullProvider()
