"""Hand-picked recurring events for the demo cities (used when no LLM is configured,
and as grounding for the LLM). Dates of festivals shift every year - always shown
as 'check before you go'."""

# city -> list of (months, name, what)
EVENTS: dict[str, list[tuple[list[int], str, str]]] = {
    "rishikesh": [
        ([3], "International Yoga Festival", "A week of classes, talks and music by the Ganga, usually early March."),
        (list(range(1, 13)), "Ganga Aarti", "Every evening at Parmarth Niketan and Triveni Ghat around sunset."),
        ([10, 11], "Dussehra & Diwali on the ghats", "Lamps, fireworks and evening crowds by the river."),
    ],
    "mussoorie": [
        ([12], "Winterline Carnival", "Late-December street festival on Mall Road with music and food stalls."),
        ([5, 6], "Summer festival", "Cultural shows and fairs on Mall Road during peak season."),
    ],
    "jaipur": [
        ([1], "Jaipur Literature Festival", "Big free-to-browse books and ideas festival, usually late January."),
        ([1], "Makar Sankranti kite festival", "14 January: rooftops full of kites, best in the old city."),
        ([3], "Elephant Festival around Holi", "Holi celebrations in the walled city; check if events run this year."),
        ([7, 8], "Teej festival", "Monsoon festival with a colourful procession from the City Palace."),
        (list(range(1, 13)), "Albert Hall at night", "The museum building is lit up every evening."),
    ],
    "bangkok": [
        ([4], "Songkran", "Thai New Year water festival, around 13-15 April. Expect to get soaked."),
        ([11], "Loy Krathong", "Floating lantern-boats on the river on the full moon of November."),
        ([1, 2], "Chinese New Year in Yaowarat", "Chinatown's lanterns, lion dances and food, Jan or Feb."),
        (list(range(1, 13)), "Chatuchak Weekend Market", "Every Saturday and Sunday."),
    ],
}


def curated(city_id: str, months: set[int]) -> list[dict]:
    out = []
    for ms, name, what in EVENTS.get(city_id, []):
        if months & set(ms):
            out.append({"name": name, "when": "every day/week" if len(ms) == 12 else "this season",
                        "what": what, "source": "curated"})
    return out
