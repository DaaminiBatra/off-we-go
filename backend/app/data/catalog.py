"""Destination catalog: countries -> regions -> cities.

Cities flagged ``demo=True`` have full seeded data (app/data/demo_places.py).
Others work in live mode (OpenStreetMap + Gemini) once API keys are configured.

``profile`` is a rough theme fingerprint used by "help me pick cities".
"""

from __future__ import annotations

COUNTRIES: list[dict] = [
    {
        "code": "IN", "name": "India", "currency": "INR", "tz": "Asia/Kolkata",
        "flag": "🇮🇳",
        # Typical local meal windows (minutes after midnight)
        "meal_times": {"breakfast": (480, 600), "lunch": (750, 900),
                       "dinner": (1170, 1320), "cafe": (960, 1080)},
        # Per-room nightly price by stay tier, local currency
        "stay": {"budget": 1400, "mid": 3000, "nice": 7500},
        # Local transport per km, local currency
        "local_km": {"walking": 0, "public": 3, "cab": 18, "car": 14},
        "regions": [
            {"name": "Uttarakhand", "cities": [
                {"id": "rishikesh", "name": "Rishikesh", "lat": 30.1158, "lng": 78.3001,
                 "demo": True, "profile": {"adventure": 1, "wellness": 1, "nature": .8}},
                {"id": "mussoorie", "name": "Mussoorie", "lat": 30.4598, "lng": 78.0664,
                 "demo": True, "profile": {"nature": 1, "photography": .8, "hidden_gems": .6}},
                {"id": "nainital", "name": "Nainital", "lat": 29.3803, "lng": 79.4636,
                 "demo": False, "profile": {"nature": 1, "photography": .7}},
                {"id": "dehradun", "name": "Dehradun", "lat": 30.3165, "lng": 78.0322,
                 "demo": False, "profile": {"food": .6, "nature": .5}},
            ]},
            {"name": "Rajasthan", "cities": [
                {"id": "jaipur", "name": "Jaipur", "lat": 26.9124, "lng": 75.7873,
                 "demo": True, "profile": {"history": 1, "markets": .9, "photography": .8}},
                {"id": "udaipur", "name": "Udaipur", "lat": 24.5854, "lng": 73.7125,
                 "demo": False, "profile": {"history": .9, "photography": .9, "art": .6}},
                {"id": "jodhpur", "name": "Jodhpur", "lat": 26.2389, "lng": 73.0243,
                 "demo": False, "profile": {"history": 1, "markets": .7}},
            ]},
            {"name": "Himachal Pradesh", "cities": [
                {"id": "manali", "name": "Manali", "lat": 32.2432, "lng": 77.1892,
                 "demo": False, "profile": {"adventure": 1, "nature": 1}},
                {"id": "shimla", "name": "Shimla", "lat": 31.1048, "lng": 77.1734,
                 "demo": False, "profile": {"history": .6, "nature": .8}},
            ]},
            {"name": "Goa", "cities": [
                {"id": "panaji", "name": "Panaji (Goa)", "lat": 15.4909, "lng": 73.8278,
                 "demo": False, "profile": {"nightlife": 1, "food": .8, "nature": .6}},
            ]},
        ],
    },
    {
        "code": "TH", "name": "Thailand", "currency": "THB", "tz": "Asia/Bangkok",
        "flag": "🇹🇭",
        "meal_times": {"breakfast": (450, 570), "lunch": (690, 840),
                       "dinner": (1110, 1260), "cafe": (900, 1020)},
        "stay": {"budget": 900, "mid": 2200, "nice": 5000},
        "local_km": {"walking": 0, "public": 2, "cab": 12, "car": 10},
        "regions": [
            {"name": "Central Thailand", "cities": [
                {"id": "bangkok", "name": "Bangkok", "lat": 13.7563, "lng": 100.5018,
                 "demo": True, "profile": {"food": 1, "markets": 1, "nightlife": .9, "history": .7}},
                {"id": "ayutthaya", "name": "Ayutthaya", "lat": 14.3532, "lng": 100.5689,
                 "demo": False, "profile": {"history": 1, "photography": .7}},
            ]},
            {"name": "Northern Thailand", "cities": [
                {"id": "chiang-mai", "name": "Chiang Mai", "lat": 18.7883, "lng": 98.9853,
                 "demo": False, "profile": {"nature": .8, "wellness": .7, "art": .6}},
            ]},
            {"name": "Southern Thailand", "cities": [
                {"id": "phuket", "name": "Phuket", "lat": 7.8804, "lng": 98.3923,
                 "demo": False, "profile": {"nature": .9, "nightlife": .8, "adventure": .6}},
                {"id": "krabi", "name": "Krabi", "lat": 8.0863, "lng": 98.9063,
                 "demo": False, "profile": {"nature": 1, "adventure": .8}},
            ]},
        ],
    },
    {
        "code": "JP", "name": "Japan", "currency": "JPY", "tz": "Asia/Tokyo", "flag": "🇯🇵",
        "meal_times": {"breakfast": (420, 540), "lunch": (690, 810),
                       "dinner": (1080, 1230), "cafe": (900, 1020)},
        "stay": {"budget": 8000, "mid": 16000, "nice": 40000},
        "local_km": {"walking": 0, "public": 30, "cab": 400, "car": 150},
        "regions": [
            {"name": "Kanto", "cities": [
                {"id": "tokyo", "name": "Tokyo", "lat": 35.6762, "lng": 139.6503,
                 "demo": False, "profile": {"food": 1, "quirky": 1, "nightlife": .8, "art": .8}},
            ]},
            {"name": "Kansai", "cities": [
                {"id": "kyoto", "name": "Kyoto", "lat": 35.0116, "lng": 135.7681,
                 "demo": False, "profile": {"history": 1, "wellness": .7, "photography": .9}},
                {"id": "osaka", "name": "Osaka", "lat": 34.6937, "lng": 135.5023,
                 "demo": False, "profile": {"food": 1, "nightlife": .8, "quirky": .7}},
            ]},
        ],
    },
    {
        "code": "ID", "name": "Indonesia", "currency": "IDR", "tz": "Asia/Makassar", "flag": "🇮🇩",
        "meal_times": {"breakfast": (450, 570), "lunch": (690, 840),
                       "dinner": (1110, 1260), "cafe": (900, 1020)},
        "stay": {"budget": 350000, "mid": 900000, "nice": 2500000},
        "local_km": {"walking": 0, "public": 3000, "cab": 7000, "car": 5000},
        "regions": [
            {"name": "Bali", "cities": [
                {"id": "ubud", "name": "Ubud", "lat": -8.5069, "lng": 115.2625,
                 "demo": False, "profile": {"wellness": 1, "nature": .9, "art": .8}},
                {"id": "seminyak", "name": "Seminyak", "lat": -8.6913, "lng": 115.1682,
                 "demo": False, "profile": {"nightlife": .9, "food": .8, "nature": .6}},
            ]},
        ],
    },
    {
        "code": "VN", "name": "Vietnam", "currency": "VND", "tz": "Asia/Ho_Chi_Minh", "flag": "🇻🇳",
        "meal_times": {"breakfast": (420, 540), "lunch": (690, 810),
                       "dinner": (1080, 1230), "cafe": (900, 1020)},
        "stay": {"budget": 500000, "mid": 1200000, "nice": 3000000},
        "local_km": {"walking": 0, "public": 2000, "cab": 15000, "car": 10000},
        "regions": [
            {"name": "North", "cities": [
                {"id": "hanoi", "name": "Hanoi", "lat": 21.0278, "lng": 105.8342,
                 "demo": False, "profile": {"food": 1, "history": .8, "markets": .8}},
            ]},
            {"name": "Central", "cities": [
                {"id": "hoi-an", "name": "Hoi An", "lat": 15.8801, "lng": 108.3380,
                 "demo": False, "profile": {"history": .9, "photography": 1, "food": .8}},
            ]},
        ],
    },
    {
        "code": "AE", "name": "United Arab Emirates", "currency": "AED", "tz": "Asia/Dubai", "flag": "🇦🇪",
        "meal_times": {"breakfast": (480, 600), "lunch": (750, 900),
                       "dinner": (1170, 1320), "cafe": (960, 1080)},
        "stay": {"budget": 250, "mid": 550, "nice": 1400},
        "local_km": {"walking": 0, "public": 1, "cab": 3, "car": 2},
        "regions": [
            {"name": "Dubai", "cities": [
                {"id": "dubai", "name": "Dubai", "lat": 25.2048, "lng": 55.2708,
                 "demo": False, "profile": {"markets": 1, "quirky": .8, "adventure": .7, "nightlife": .7}},
            ]},
        ],
    },
]

# Starting points users commonly travel from (lat, lng, country code)
ORIGINS: dict[str, dict] = {
    "delhi": {"name": "New Delhi", "lat": 28.6139, "lng": 77.2090, "country": "IN"},
    "mumbai": {"name": "Mumbai", "lat": 19.0760, "lng": 72.8777, "country": "IN"},
    "bengaluru": {"name": "Bengaluru", "lat": 12.9716, "lng": 77.5946, "country": "IN"},
    "kolkata": {"name": "Kolkata", "lat": 22.5726, "lng": 88.3639, "country": "IN"},
    "chennai": {"name": "Chennai", "lat": 13.0827, "lng": 80.2707, "country": "IN"},
    "hyderabad": {"name": "Hyderabad", "lat": 17.3850, "lng": 78.4867, "country": "IN"},
    "pune": {"name": "Pune", "lat": 18.5204, "lng": 73.8567, "country": "IN"},
}

# Monthly climate normals for demo cities: (avg high °C, chance of a rainy day)
CLIMATE: dict[str, list[tuple[float, float]]] = {
    "rishikesh": [(20, .1), (23, .1), (28, .08), (34, .06), (38, .1), (37, .3),
                  (33, .7), (32, .7), (32, .4), (30, .07), (26, .03), (22, .05)],
    "mussoorie": [(10, .2), (12, .2), (16, .15), (21, .1), (24, .15), (24, .5),
                  (21, .85), (20, .85), (20, .5), (19, .1), (15, .05), (12, .1)],
    "jaipur": [(22, .05), (25, .05), (31, .03), (37, .03), (41, .08), (39, .2),
               (34, .45), (32, .45), (33, .2), (33, .03), (29, .02), (24, .03)],
    "bangkok": [(32, .07), (33, .1), (34, .15), (35, .25), (34, .55), (33, .6),
                (33, .6), (33, .65), (32, .7), (32, .5), (32, .2), (31, .07)],
}

# Offline exchange rates for demo mode: units of currency per 1 INR
DEMO_FX_PER_INR: dict[str, float] = {
    "INR": 1.0, "THB": 0.40, "JPY": 1.75, "IDR": 190.0, "VND": 300.0,
    "AED": 0.043, "USD": 0.0117, "EUR": 0.0108, "GBP": 0.0092,
}


def all_cities() -> list[dict]:
    out = []
    for c in COUNTRIES:
        for r in c["regions"]:
            for city in r["cities"]:
                out.append({**city, "region": r["name"], "country": c["code"]})
    return out


def city_by_id(city_id: str) -> dict | None:
    for city in all_cities():
        if city["id"] == city_id:
            return city
    return None


def country_by_code(code: str) -> dict | None:
    return next((c for c in COUNTRIES if c["code"] == code), None)
