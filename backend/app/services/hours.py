"""Parser for the common subset of OpenStreetMap ``opening_hours`` syntax.

Supported (covers the vast majority of real OSM values):
  "24/7"
  "Mo-Su 09:00-17:00"
  "Mo-Fr 09:00-12:00,14:00-18:00; Sa 10:00-14:00; Su off"
  "Sa,Su 09:00-18:00"
  "Tu-Su 10:00-20:00"            (Mondays closed)
  "18:00-02:00"                  (overnight; rule without days = every day)
  "Mo-Su 17:00-24:00"

Anything unparseable returns ``None`` -> callers treat hours as unknown and fall
back to a sensible default window (and flag it in the UI as "hours unverified").
"""

from __future__ import annotations

import re

DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
_TIME = re.compile(r"^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})\+?$")

# Intervals are minutes after local midnight; close may exceed 1440 for overnight.
Interval = tuple[int, int]
WeekHours = dict[int, list[Interval]]  # weekday (0=Mon) -> intervals


def _parse_days(spec: str) -> list[int] | None:
    out: list[int] = []
    for part in spec.split(","):
        part = part.strip()
        if "-" in part:
            a, b = part.split("-", 1)
            if a not in DAYS or b not in DAYS:
                return None
            i, j = DAYS.index(a), DAYS.index(b)
            rng = list(range(i, j + 1)) if i <= j else list(range(i, 7)) + list(range(0, j + 1))
            out.extend(rng)
        elif part in DAYS:
            out.append(DAYS.index(part))
        else:
            return None
    return out


def _parse_times(spec: str) -> list[Interval] | None:
    out: list[Interval] = []
    for part in spec.split(","):
        m = _TIME.match(part.strip())
        if not m:
            return None
        h1, m1, h2, m2 = (int(x) for x in m.groups())
        start, end = h1 * 60 + m1, h2 * 60 + m2
        if end <= start:  # overnight, e.g. 18:00-02:00
            end += 1440
        out.append((start, end))
    return out


def parse_opening_hours(value: str | None) -> WeekHours | None:
    if not value:
        return None
    value = value.strip()
    if value == "24/7":
        return {d: [(0, 1440)] for d in range(7)}
    week: WeekHours = {d: [] for d in range(7)}
    for rule in value.split(";"):
        rule = rule.strip()
        if not rule:
            continue
        tokens = rule.split(None, 1)
        if len(tokens) == 1:
            # Either "18:00-02:00" (every day) or "off"
            times = _parse_times(tokens[0])
            if times is None:
                return None
            for d in range(7):
                week[d] = list(times)
            continue
        days = _parse_days(tokens[0])
        if days is None:
            return None
        rest = tokens[1].strip()
        if rest in ("off", "closed"):
            for d in days:
                week[d] = []
            continue
        if rest == "24/7" or rest == "00:00-24:00":
            for d in days:
                week[d] = [(0, 1440)]
            continue
        times = _parse_times(rest)
        if times is None:
            return None
        for d in days:
            week[d] = list(times)  # later rules override earlier ones (OSM semantics)
    return week


def intervals_on(week: WeekHours | None, weekday: int, default: Interval = (540, 1080)) -> list[Interval]:
    """Intervals for a weekday. Unknown hours -> a conservative default window."""
    if week is None:
        return [default]
    return week.get(weekday, [])


def is_open_at(week: WeekHours | None, weekday: int, minute: int, duration: int = 0) -> bool:
    for start, end in intervals_on(week, weekday):
        if start <= minute and minute + duration <= end:
            return True
    return False


def fmt_minutes(m: int) -> str:
    m = int(round(m)) % 1440
    return f"{m // 60:02d}:{m % 60:02d}"
