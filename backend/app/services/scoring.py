"""How well does a place match this traveller (or group)?"""

from __future__ import annotations

THEME_LABELS = {
    "adventure": "Adventure", "history": "History & heritage", "nature": "Nature & slow travel",
    "food": "Food trail", "art": "Art & creativity", "markets": "Markets & shopping",
    "nightlife": "Nightlife & music", "wellness": "Wellness & spiritual",
    "photography": "Photography", "quirky": "Fun & quirky", "hidden_gems": "Hidden gems",
}

AVOID_LABELS = {
    "monuments": "No monuments", "long_hikes": "No long hikes", "crowds": "No crowded spots",
    "extreme_sports": "No extreme sports", "late_nights": "No late nights", "religious": "No religious sites",
}


def avoided(place: dict, avoid: list[str]) -> str | None:
    """Return the avoid-filter that rules this place out, if any."""
    t = place.get("themes", {})
    cat = place.get("category", "")
    if "monuments" in avoid and (cat in ("history", "landmark") or t.get("history", 0) >= 0.8):
        return "monuments"
    if "long_hikes" in avoid and place.get("effort", 0) >= 0.6 and t.get("nature", 0) >= 0.5:
        return "long_hikes"
    if "crowds" in avoid and place.get("crowd", 0) >= 0.85:
        return "crowds"
    if "extreme_sports" in avoid and t.get("adventure", 0) >= 0.9:
        return "extreme_sports"
    if "late_nights" in avoid and t.get("nightlife", 0) >= 0.8:
        return "late_nights"
    if "religious" in avoid and cat == "spiritual":
        return "religious"
    return None


def preference_score(place: dict, weights: dict[str, int], niche: float = 0.5,
                     travellers: str = "friends") -> float:
    """0..1. Weighted theme match x popular-vs-niche fit x traveller suitability."""
    themes = place.get("themes", {})
    total_w = sum(max(0, w) for w in weights.values())
    if total_w <= 0:
        match = max(themes.values() or [0.3]) * 0.7 + 0.15
    else:
        avg = sum(max(0, w) * themes.get(k, 0.0) for k, w in weights.items()) / total_w
        # Best single hit, scaled by how much the traveller loves that theme (hearts / 5).
        # Picking many themes therefore never dilutes a place that nails one of them.
        best = max((max(0, w) / 5 * themes.get(k, 0.0) for k, w in weights.items()), default=0.0)
        match = min(1.0, 0.7 * best + 0.3 * avg)
    pop = place.get("popularity", 0.5)
    fit = (1 - niche) * pop + niche * (1 - pop)
    score = match * (0.65 + 0.35 * fit)
    # Famous classics keep a small base score so spare time isn't left empty
    score += 0.12 * pop * (1 - niche)
    if travellers == "family_elders" and place.get("effort", 0) > 0.6:
        score *= 0.45
    if travellers == "family_kids":
        if place.get("effort", 0) > 0.8:
            score *= 0.5
        score += 0.08 * themes.get("quirky", 0) + 0.05 * themes.get("nature", 0)
    return round(max(0.0, min(1.0, score)), 4)


THEME_SHORT = {
    "adventure": "adventure", "history": "history", "nature": "nature", "food": "food",
    "art": "art", "markets": "markets", "nightlife": "nightlife", "wellness": "wellness",
    "photography": "photography", "quirky": "quirky finds", "hidden_gems": "hidden gems",
}


def top_matching_themes(place: dict, weights: dict[str, int], n: int = 2) -> list[str]:
    themes = place.get("themes", {})
    ranked = sorted(((themes.get(k, 0) * w, k) for k, w in weights.items() if w > 0), reverse=True)
    return [THEME_SHORT[k] for v, k in ranked[:n] if v >= 0.9]
