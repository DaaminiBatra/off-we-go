"""App settings, read from environment variables (never hard-code secrets)."""

from __future__ import annotations

import os
from contextvars import ContextVar
from dataclasses import dataclass, field


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


@dataclass(frozen=True)
class Settings:
    gemini_api_key: str = field(default_factory=lambda: _env("GEMINI_API_KEY"))
    gemini_model: str = field(default_factory=lambda: _env("GEMINI_MODEL", "gemini-flash-lite-latest"))
    ors_api_key: str = field(default_factory=lambda: _env("ORS_API_KEY"))
    ors_base_url: str = field(default_factory=lambda: _env("ORS_BASE_URL", "https://api.heigit.org/openrouteservice"))
    database_url: str = field(default_factory=lambda: _env("DATABASE_URL"))
    # Comma-separated list of allowed frontend origins (Vercel URL etc.)
    frontend_origins: str = field(default_factory=lambda: _env("FRONTEND_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"))
    # Contact used in the User-Agent for OSM services, as their usage policy asks
    contact_email: str = field(default_factory=lambda: _env("CONTACT_EMAIL", "offwego-app@users.noreply.github.com"))
    # Force demo data even when keys exist (useful for tests / showcases)
    force_demo: bool = field(default_factory=lambda: _env("FORCE_DEMO", "false").lower() == "true")

    @property
    def live_places(self) -> bool:
        """Live place search needs Gemini for tagging (OSM itself is keyless)."""
        return bool(self.gemini_api_key) and not self.force_demo

    @property
    def live_routing(self) -> bool:
        return bool(self.ors_api_key) and not self.force_demo


settings = Settings()


# Set inside the evaluation harness: use distance-based travel times and climate
# normals instead of live APIs, so runs are fast, reproducible and quota-free.
OFFLINE: ContextVar[bool] = ContextVar("offline", default=False)
