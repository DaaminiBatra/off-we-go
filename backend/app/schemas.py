"""Request/response models."""

from __future__ import annotations

import datetime as dt
from typing import Literal

from pydantic import BaseModel, Field, field_validator

Pace = Literal["relaxed", "balanced", "packed"]
FoodPref = Literal["veg", "jain", "nonveg", "local"]
Transport = Literal["walking", "public", "cab", "car"]
Travellers = Literal["solo", "couple", "friends", "family_kids", "family_elders"]
Tier = Literal["budget", "mid", "nice"]
Meal = Literal["breakfast", "lunch", "dinner", "cafe"]


class DoneItem(BaseModel):
    id: str
    start: int   # minutes after midnight (local)
    end: int


class LiveState(BaseModel):
    """'We're on the trip right now' adjustments for one day."""
    now: str = "13:00"            # local time HH:MM
    late: int = Field(default=0, ge=0, le=600)   # running this many minutes late
    tired: bool = False           # take it easy for the rest of the day
    rain: bool = False            # it's raining now: indoor only
    done: list[DoneItem] = Field(default_factory=list)   # stops already visited today


class Overrides(BaseModel):
    """User edits applied on top of the optimizer."""
    excluded: list[str] = Field(default_factory=list)          # removed place ids
    must_include: list[str] = Field(default_factory=list)      # added place ids (any day)
    pinned: dict[int, list[str]] = Field(default_factory=dict)  # trip day -> place ids locked to it
    day_orders: dict[int, list[str]] = Field(default_factory=dict)  # trip day -> manual order (frozen)
    meals_by_day: dict[int, list[Meal]] = Field(default_factory=dict)
    swap_restaurants: dict[str, str] = Field(default_factory=dict)  # "day:meal" -> restaurant id
    live: dict[int, LiveState] = Field(default_factory=dict)  # trip day -> live replanning state


class TripRequest(BaseModel):
    country: str = "IN"
    cities: list[str] = Field(min_length=1, max_length=8)
    start_date: dt.date | None = None
    season_month: int | None = Field(default=None, ge=1, le=12)
    days: int = Field(default=3, ge=1, le=21)
    origin: str | None = "delhi"
    budget_min: float = Field(default=0, ge=0)
    budget_max: float = Field(default=15000, gt=0)
    currency: str = "INR"
    travellers: Travellers = "friends"
    group_size: int | None = Field(default=None, ge=1, le=30)
    themes: dict[str, int] = Field(default_factory=dict)
    avoid: list[str] = Field(default_factory=list)
    niche: float = Field(default=0.4, ge=0, le=1)
    pace: Pace = "balanced"
    morning_person: bool = False
    food_pref: FoodPref = "local"
    transport: Transport = "cab"
    meals_default: list[Meal] = Field(default_factory=lambda: ["lunch", "dinner"])
    meal_tier: Tier = "mid"
    stay_tier: Tier = "mid"
    overrides: Overrides = Field(default_factory=Overrides)

    @field_validator("themes")
    @classmethod
    def _clip_themes(cls, v: dict[str, int]) -> dict[str, int]:
        return {k: max(0, min(5, int(w))) for k, w in v.items()}

    @field_validator("currency")
    @classmethod
    def _upper(cls, v: str) -> str:
        return v.upper()


class SuggestRouteRequest(BaseModel):
    country: str
    days: int = Field(ge=1, le=21)
    themes: dict[str, int] = Field(default_factory=dict)
    origin: str | None = "delhi"
