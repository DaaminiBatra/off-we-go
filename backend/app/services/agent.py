"""Trip chat agent: a small tool-using loop on top of the planner.

The LLM never edits the itinerary directly. It can only call tools; the plan change
always goes through the optimizer (edit_plan), so every answer stays feasible, and
the agent explains trade-offs from what the optimizer actually did.
Protocol (provider-agnostic JSON): each step the model returns either
  {"tool": "<name>", "args": {...}}   or   {"reply": "<message to the traveller>"}
"""

from __future__ import annotations

import json
import logging

from ..providers.llm import LLMProvider
from ..providers.routing import leg_minutes_estimate
from ..schemas import TripRequest
from .planner import plan_trip

log = logging.getLogger(__name__)
MAX_STEPS = 5

TOOLS_DOC = """Tools (call one at a time):
- get_day {"day": int}  -> the stops, meals and times for that day. Day numbers start at 1, like in the app
- weather {"day": int} -> expected weather that day
- find_places {"city": str, "query": str|null, "indoor": bool|null} -> places (ids) NOT yet in the plan.
    query can be a theme (adventure, history, nature, food, art, markets, nightlife, wellness, photography,
    quirky, hidden_gems) or any word like "museum", "temple", "market", "fort"
- travel_time {"from_id": str, "to_id": str} -> minutes between two places in the plan
- edit_plan {"ops": [ ... ]} -> re-plans with the optimizer and returns what changed. Ops:
    {"op":"remove","place_id":..} | {"op":"add","place_id":..,"day":n} | {"op":"move","place_id":..,"day":n}
    {"op":"meals","day":n,"meals":["lunch","dinner",...]} | {"op":"swap_restaurant","day":n,"meal":"lunch","restaurant_id":..}
    {"op":"late","day":n,"now":"HH:MM","minutes":m} | {"op":"tired","day":n,"now":"HH:MM"} | {"op":"rain","day":n,"now":"HH:MM"}
"""

PROMPT = """You are Off We Go's trip assistant. Be warm, brief (max 70 words), concrete.
Only use facts from tool results or the trip summary; never invent places, prices or hours.
When the traveller asks to change the plan, call edit_plan, then explain the trade-off using
the result (what moved, what got dropped and why). Ask one short question if the request is unclear.

{tools}
Trip summary:
{summary}

Conversation so far:
{conversation}

Tool results so far in this turn:
{results}

Respond with JSON only: {{"tool": ..., "args": ...}} or {{"reply": ...}}"""


def trip_summary(plan: dict) -> str:
    lines = [f"{plan['title']}, {plan['dates']['start']} to {plan['dates']['end']}, "
             f"budget {plan['budget']['currency']} {plan['budget']['total']} of {plan['budget']['max']} per person."]
    for d in plan["days"]:
        stops = ", ".join(f"{i['start']} {i['place']['name']} [{i['place']['id']}]" for i in d["items"] if i["type"] == "place")
        lines.append(f"Day {d['day'] + 1} ({d['weekday']}, {d['city']}, {d['weather']['condition']}): {stops or 'free day'}")
    return "\n".join(lines)


def _scrub(o: dict, pid: str) -> None:
    o["excluded"] = [x for x in o.get("excluded", []) if x != pid]
    o["must_include"] = [x for x in o.get("must_include", []) if x != pid]
    for key in ("pinned", "day_orders"):
        o[key] = {k: [x for x in v if x != pid] for k, v in o.get(key, {}).items()}


def apply_ops(request: dict, ops: list[dict]) -> dict:
    """Translate agent ops into the same overrides the UI uses."""
    req = json.loads(json.dumps(request))
    o = req.setdefault("overrides", {})
    for op in ops:
        kind = op.get("op")
        day = str(int(op.get("day", 0)))
        if kind == "remove":
            _scrub(o, op["place_id"])
            o.setdefault("excluded", []).append(op["place_id"])
        elif kind in ("add", "move"):
            _scrub(o, op["place_id"])
            o.setdefault("pinned", {}).setdefault(day, []).append(op["place_id"])
            o.get("day_orders", {}).pop(day, None)
        elif kind == "meals":
            o.setdefault("meals_by_day", {})[day] = [m for m in op.get("meals", []) if m in ("breakfast", "lunch", "dinner", "cafe")]
        elif kind == "swap_restaurant":
            o.setdefault("swap_restaurants", {})[f"{day}:{op['meal']}"] = op["restaurant_id"]
        elif kind in ("late", "tired", "rain"):
            live = o.setdefault("live", {}).setdefault(day, {"now": op.get("now", "13:00")})
            live["now"] = op.get("now", live.get("now", "13:00"))
            if kind == "late":
                live["late"] = int(op.get("minutes", 60))
            else:
                live[kind] = True
        else:
            raise ValueError(f"unknown op {kind}")
    return req


def diff(before: dict, after: dict) -> dict:
    def ids(p):
        return {(d["day"], i["place"]["id"]): i["place"]["name"] for d in p["days"] for i in d["items"] if i["type"] == "place"}
    b, a = ids(before), ids(after)
    names_b = {pid: n for (_, pid), n in b.items()}
    names_a = {pid: n for (_, pid), n in a.items()}
    return {
        "added": sorted({names_a[p] for (_, p) in a if p not in names_b}),
        "removed": sorted({names_b[p] for (_, p) in b if p not in names_a}),
        "moved": sorted({names_a[p] for (d, p) in a if p in names_b and (d, p) not in b}),
        "unplaced": [u["name"] + ": " + u["reason"] for d in after["days"] for u in d.get("unplaced", [])],
        "budget_total": after["budget"]["total"], "status": after["status"],
    }


async def run_tool(name: str, args: dict, state: dict, city_places) -> dict:
    plan = state["plan"]
    def day_index(v) -> int:  # agent speaks 1-based days, like the UI
        i = int(v or 1) - 1
        if not 0 <= i < len(plan["days"]):
            raise ValueError(f"There is no day {v}; the trip has {len(plan['days'])} days.")
        return i

    if name == "get_day":
        d = plan["days"][day_index(args.get("day"))]
        return {"day": d["day"] + 1, "city": d["city"], "items": [
            {"start": i["start"], "type": i["type"], "name": (i.get("place") or i.get("restaurant") or {}).get("name"),
             "id": (i.get("place") or i.get("restaurant") or {}).get("id")} for i in d["items"] if i["type"] != "travel"],
            "meals": d["meals"], "start": d["start"], "end": d["end"]}
    if name == "weather":
        d = plan["days"][day_index(args.get("day"))]
        return {**d["weather"], "day": d["day"] + 1, "sunrise": d["sunrise"], "sunset": d["sunset"]}
    if name == "find_places":
        city = str(args.get("city", "")).lower()
        cid = next((c["id"] for c in plan["cities"] if c["name"].lower() == city or c["id"] == city), plan["cities"][0]["id"])
        places, rests, _ = await city_places(cid)
        planned = {i["place"]["id"] for d in plan["days"] for i in d["items"] if i["type"] == "place"}
        q = str(args.get("query") or args.get("theme") or "").lower().strip()
        q = q[:-1] if q.endswith("s") and len(q) > 4 else q  # museums -> museum

        def matches(p):
            if not q:
                return True
            if p.get("themes", {}).get(q, 0) >= 0.5:
                return True
            text = f"{p.get('name', '')} {p.get('category', '')} {p.get('blurb', '')}".lower()
            return q in text

        free = [p for p in places if p["id"] not in planned
                and (args.get("indoor") is None or bool(p.get("indoor")) == bool(args["indoor"]))]
        out = [p for p in free if matches(p)]
        note = None if out else f"Nothing matched '{q}'; here are other places not in the plan."
        out = out or free
        return {"note": note, "places": [{"id": p["id"], "name": p["name"], "category": p.get("category"),
                            "indoor": p.get("indoor"), "hours": p.get("hours")} for p in out[:8]],
                "restaurants": [{"id": r["id"], "name": r["name"], "meals": r.get("meals")} for r in rests[:6]]}
    if name == "travel_time":
        pts = {i["place"]["id"]: (i["place"]["lat"], i["place"]["lng"]) for d in plan["days"]
               for i in d["items"] if i["type"] == "place"}
        a, b = pts.get(args.get("from_id")), pts.get(args.get("to_id"))
        if not a or not b:
            return {"error": "Both places must be in the plan."}
        return {"minutes": leg_minutes_estimate(a, b, state["request"].get("transport", "cab")), "estimate": True}
    if name == "edit_plan":
        ops = [dict(op, day=day_index(op["day"])) if "day" in op else op for op in args.get("ops", [])]
        new_req = apply_ops(state["request"], ops)
        new_plan = await plan_trip(TripRequest(**new_req), plan["id"])
        change = diff(plan, new_plan)
        state.update(request=new_req, plan=new_plan, changed=True)
        return change
    return {"error": f"unknown tool {name}"}


async def chat(llm: LLMProvider, request: dict, plan: dict, messages: list[dict], city_places) -> dict:
    state = {"request": request, "plan": plan, "changed": False}
    convo = "\n".join(f"{m['role']}: {m['text']}" for m in messages[-8:])
    results: list[str] = []
    last_error = None
    for _ in range(MAX_STEPS):
        prompt = PROMPT.format(tools=TOOLS_DOC, summary=trip_summary(state["plan"]),
                               conversation=convo, results="\n".join(results) or "(none)")
        out = None
        for _attempt in range(2):  # one retry: free-tier models occasionally return broken JSON
            try:
                out = await llm.generate_json(prompt)
                break
            except Exception as exc:
                last_error = f"{type(exc).__name__}: {str(exc)[:160]}"
                log.warning("agent LLM step failed: %s", last_error)
        if out is None:
            break
        if isinstance(out, dict) and out.get("reply"):
            return {"reply": str(out["reply"])[:800], "changed": state["changed"],
                    "plan": state["plan"] if state["changed"] else None,
                    "request": state["request"] if state["changed"] else None,
                    "tools_used": [r.split(" ", 1)[0] for r in results]}
        if not isinstance(out, dict) or "tool" not in out:
            break
        try:
            res = await run_tool(out["tool"], out.get("args") or {}, state, city_places)
        except Exception as exc:  # bad ids, impossible ops - tell the model and let it recover
            res = {"error": str(exc)[:200]}
        results.append(f"{out['tool']} {json.dumps(out.get('args'))[:200]} -> {json.dumps(res)[:1500]}")
    reply = ("I made the change, but lost my train of thought explaining it - have a look at the plan."
             if state["changed"] else "Sorry, I got a bit lost there. Could you say that another way?")
    return {"reply": reply, "changed": state["changed"], "error": last_error,
            "plan": state["plan"] if state["changed"] else None,
            "request": state["request"] if state["changed"] else None, "tools_used": []}
