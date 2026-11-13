"""50 deterministic test trips for the evaluation.

Mix of single- and multi-city, domestic (India) and international (Bangkok),
1 to 5 days, every pace, transport mode and diet, generous and tight budgets,
and dates spread over a year so weekly closures (e.g. "Mo off") actually bite.
"""

from __future__ import annotations

import datetime as dt
import random

from ..schemas import TripRequest

THEMES = ["adventure", "history", "nature", "food", "art", "markets", "nightlife",
          "wellness", "photography", "quirky", "hidden_gems"]
AVOID = ["crowds", "long_hikes", "monuments", "late_nights", "religious", "extreme_sports"]

ROUTES = [  # (country, cities, possible origins)
    ("IN", ["rishikesh"], ["delhi", None]),
    ("IN", ["mussoorie"], ["delhi", None]),
    ("IN", ["jaipur"], ["delhi", "mumbai", None]),
    ("IN", ["rishikesh", "mussoorie"], ["delhi", None]),
    ("IN", ["mussoorie", "rishikesh"], [None]),
    ("IN", ["jaipur", "rishikesh"], ["delhi"]),
    ("TH", ["bangkok"], ["delhi", "mumbai", None]),
]


def make_cases(n: int = 50, seed: int = 2027) -> list[tuple[str, TripRequest]]:
    rng = random.Random(seed)
    out = []
    for i in range(n):
        country, cities, origins = ROUTES[i % len(ROUTES)]
        days = rng.randint(len(cities), len(cities) + 2) + (1 if rng.random() < 0.3 else 0)
        travellers = rng.choice(["solo", "couple", "friends", "friends", "family_kids", "family_elders"])
        themes = {t: rng.randint(2, 5) for t in rng.sample(THEMES, rng.randint(2, 4))}
        start = dt.date(2027, 1, 4) + dt.timedelta(days=rng.randint(0, 360))
        per_day = rng.choice([1800, 2500, 3500, 5000, 8000])  # INR per person per day, excl. travel
        flights = 25000 if country == "TH" else 6000
        budget_max = per_day * days + (flights if origins[0] else 0) + rng.choice([0, 3000])
        req = TripRequest(
            country=country, cities=cities, start_date=start, season_month=None, days=days,
            origin=rng.choice(origins), budget_min=0, budget_max=budget_max, currency="INR",
            travellers=travellers, group_size=None, themes=themes,
            avoid=rng.sample(AVOID, rng.choice([0, 0, 1, 2])),
            niche=round(rng.random(), 2), pace=rng.choice(["relaxed", "balanced", "packed"]),
            morning_person=rng.random() < 0.4, food_pref=rng.choice(["veg", "veg", "jain", "nonveg", "local"]),
            transport=rng.choice(["walking", "public", "cab", "cab", "car"]),
            meals_default=rng.choice([["lunch", "dinner"], ["breakfast", "lunch", "dinner"], ["lunch", "dinner", "cafe"]]),
            meal_tier=rng.choice(["budget", "mid", "mid", "nice"]), stay_tier=rng.choice(["budget", "mid", "nice"]),
        )
        out.append((f"T{i + 1:02d}", req))
    return out
