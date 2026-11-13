"""Run the evaluation: Off We Go vs an LLM-only planner on the same 50 trips.

    python -m app.eval.run --out results.json        # needs GEMINI_API_KEY for the baseline
    python -m app.eval.run --limit 5 --no-llm        # quick check of the Off We Go side only

Travel times and weather are taken offline (distance model, climate normals) so
the run is reproducible and uses no routing quota; both planners are judged
with that same model.
"""

from __future__ import annotations

import argparse
import asyncio
import datetime as dt
import json
import logging
import time
from typing import Any, Callable

from ..config import OFFLINE
from ..data.catalog import city_by_id, country_by_code
from ..providers import fx as fxp
from ..providers.llm import get_llm
from ..providers.places import get_city_places
from ..services.planner import _with_prices, plan_trip
from .baseline import build_prompt, parse_reply
from .cases import make_cases
from .validator import CATEGORIES, CORE, CityData, Context, EvalDay, Item, check, parse_hhmm

log = logging.getLogger(__name__)


async def build_context(req, plan: dict) -> tuple[Context, list[EvalDay], dict[str, str], dict]:
    cities: dict[str, CityData] = {}
    names: dict[str, str] = {}
    meal_times: dict = {}
    for cid in dict.fromkeys(req.cities):
        c = city_by_id(cid)
        country = country_by_code(c["country"])
        places, rests, _ = await get_city_places(cid)
        rests = _with_prices(rests, country["currency"], req.meal_tier)
        cities[cid] = CityData(cid, country["currency"], {p["id"]: p for p in places},
                               {r["id"]: r for r in rests}, country["local_km"])
        names[cid] = c["name"]
        meal_times = country["meal_times"]
    pp = plan["budget"]["per_person"]
    rates, _ = await fxp.rates_per_inr()
    ctx = Context(req=req, cities=cities, rates=rates,
                  fixed_home=float(pp.get("intercity", 0)) + float(pp.get("stay", 0)), group=plan["group_size"])
    skeleton = [EvalDay(d["day"], d["city_id"], dt.date.fromisoformat(d["date"]), parse_hhmm(d["start"]), parse_hhmm(d["end"]))
                for d in plan["days"]]
    return ctx, skeleton, names, meal_times


def offwego_days(plan: dict) -> list[EvalDay]:
    out = []
    for d in plan["days"]:
        ed = EvalDay(d["day"], d["city_id"], dt.date.fromisoformat(d["date"]), parse_hhmm(d["start"]), parse_hhmm(d["end"]))
        for it in d["items"]:
            if it["type"] == "place":
                ed.items.append(Item("place", it["place"]["id"], parse_hhmm(it["start"]), parse_hhmm(it["end"])))
            elif it["type"] == "meal":
                ed.items.append(Item("meal", it["restaurant"]["id"], parse_hhmm(it["start"]), parse_hhmm(it["end"]), it["meal"]))
        out.append(ed)
    return out


def summarise(rows: list[dict], key: str) -> dict:
    ok = [r[key] for r in rows if r.get(key)]
    n = len(ok) or 1
    mean = lambda f: round(sum(f(r) for r in ok) / n, 3)  # noqa: E731
    return {
        "n": len(ok),
        "any": mean(lambda r: r["any"]),
        "any_core": mean(lambda r: r["any_core"]),
        "rates": {c: mean(lambda r, c=c: r["flags"][c]) for c in CATEGORIES},
        "violations_per_trip": mean(lambda r: sum(len(m) for m in r["violations"].values())),
        "pref_satisfaction": mean(lambda r: r["metrics"]["pref_satisfaction"]),
        "mean_match": mean(lambda r: r["metrics"]["mean_match"]),
        "places_per_day": mean(lambda r: r["metrics"]["per_day"]),
    }


async def run(limit: int | None = None, use_llm: bool = True, pause: float = 4.5,
              progress: Callable[[int, int], Any] | None = None) -> dict:
    token = OFFLINE.set(True)
    llm = get_llm() if use_llm else None
    cases = make_cases()[:limit] if limit else make_cases()
    rows = []
    t0 = time.time()
    try:
        for i, (cid, req) in enumerate(cases):
            plan = await plan_trip(req)
            ctx, skeleton, names, meal_times = await build_context(req, plan)
            row: dict[str, Any] = {"id": cid, "cities": [names[c] for c in dict.fromkeys(req.cities)],
                                   "days": req.days, "pace": req.pace, "food": req.food_pref,
                                   "transport": req.transport, "budget": req.budget_max,
                                   "international": req.country != "IN",
                                   "budget_status": plan["status"],
                                   "offwego": check(offwego_days(plan), ctx)}
            if llm is not None and getattr(llm, "available", False):
                prompt = build_prompt(req, skeleton, ctx.cities, names, meal_times, ctx.fixed_home)
                try:
                    reply = await llm.generate_json(prompt)
                    row["llm"] = check(parse_reply(reply, skeleton), ctx)
                except Exception as exc:  # rate limit / malformed JSON: recorded, not hidden
                    log.warning("baseline failed on %s: %s", cid, exc)
                    row["llm_error"] = str(exc)[:200]
                if pause and i < len(cases) - 1:
                    await asyncio.sleep(pause)
            rows.append(row)
            await asyncio.sleep(0.2)  # let the web server answer real users between solves
            if progress:
                progress(i + 1, len(cases))
    finally:
        OFFLINE.reset(token)

    paired = [r for r in rows if r.get("llm")]
    examples: list[dict] = []
    for cat in CATEGORIES:  # one real example per category, for the results page
        for r in paired:
            msgs = r["llm"]["violations"][cat]
            if msgs:
                examples.append({"trip": r["id"], "cities": r["cities"], "category": cat, "message": msgs[0]})
                break
    return {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "model": getattr(llm, "last_model", None) if llm else None,
        "seconds": round(time.time() - t0),
        "n_cases": len(rows), "n_paired": len(paired),
        "llm_failures": sum(1 for r in rows if r.get("llm_error")),
        "categories": CATEGORIES, "core": CORE,
        "offwego": summarise(paired or rows, "offwego"),
        "offwego_all": summarise(rows, "offwego"),
        "llm": summarise(paired, "llm") if paired else None,
        "examples": examples,
        "cases": [{k: v for k, v in r.items()} for r in rows],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="eval_results.json")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--no-llm", action="store_true")
    a = ap.parse_args()
    res = asyncio.run(run(a.limit, not a.no_llm, progress=lambda i, n: print(f"{i}/{n}", flush=True)))
    with open(a.out, "w") as f:
        json.dump(res, f, indent=1, ensure_ascii=False)
    print(json.dumps({k: res[k] for k in ("n_cases", "n_paired", "offwego", "llm")}, indent=1))


if __name__ == "__main__":
    main()
