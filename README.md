# Off We Go ✈️

**Your group chat said "let's go". Off We Go makes sure you actually do.**

A trip planner that turns a vague "we should go somewhere" into a day-by-day itinerary that is
*guaranteed to be feasible*: places are open when you arrive, travel times are real, meals land at
sensible hours, the weather is respected and the whole thing fits your budget, for trips in India
and abroad.

![Landing page](docs/screenshots/landing.png)

## The problem

Group trips among friends often never happen. It isn't a lack of interest - it's that nobody wants
to coordinate budgets, preferences and decisions. We roughly know our budget but not how to split it
across days, we can't choose between popular and niche places, and the plan dies in the WhatsApp
group. Solo travellers face the same planning overload, and AI planners that just "write an
itinerary" often produce plans that don't work on the ground: a museum that's closed on Mondays,
two places 90 minutes apart scheduled 30 minutes apart, a budget that quietly doubles.

## The idea: the LLM understands, the optimizer schedules

| Layer | What it does |
|---|---|
| **Data** | OpenStreetMap places, OpenRouteService travel times, Open-Meteo weather, Frankfurter exchange rates, Wikipedia/Wikimedia photos. All free. |
| **Tagging (AI)** | Gemini tags each place with theme scores, visit duration, effort, crowd level, indoor/outdoor and entry cost. Cached, so each place is tagged once. |
| **Scoring** | Your themes (with 1-5 hearts), avoid filters, popular-vs-niche slider and who's travelling become a preference score per place. |
| **Optimizer** | A multi-day **Team Orienteering Problem with Time Windows** solved with Google OR-Tools. |
| **Explanations** | Every stop and day comes with "why this?" reasons taken from the optimizer's actual constraints. |

### The optimizer model

* One vehicle per day; time is absolute minutes across the trip.
* Each place gets a copy per day it can be visited (open that weekday, weather-appropriate). Copies
  form a disjunction - visit at most once, dropping it costs its preference score - so the solver
  **maximises how much you'll enjoy the trip**.
* Meals are disjunction groups of restaurant copies restricted to the local meal window.
* Constraints: opening hours (including weekly closing days and split hours), travel times, day
  length by pace, golden hour for photo spots, heat (outdoor stops kept to mornings/evenings), rain
  (indoor only), variety (max 2 of a kind per day), fatigue (no back-to-back high-effort
  activities, extra rest time) and a **daily spend cap** - your budget split across the days.
* Multi-city trips: days are first allocated to cities by how much each city offers you, then each
  block is optimised. Travel between cities/countries handles time zones.

## Features (Phase 1)

- Destination picker: country, then regions, then cities, plus **"help me pick cities"** route suggestions
- Dates or just a month, days, travellers, budget per person in any currency, stay tier
- Illustrated vibe cards with hearts, avoid filters, popular-vs-niche slider
- Pace, early-bird or not, veg/Jain/non-veg/local food, transport mode
- **Meals per day** (skip breakfast, add a café break) with restaurant suggestions and cost per person
- Day-by-day timeline with travel legs, a map with numbered sticker pins and route arrows
- Budget panel per person by category, in your currency or the local one
- **Open in Google Maps** for every stop and "Navigate today's route" (auto-split for long days)
- Fully editable: drag to reorder, move between days, lock, remove, add from "more ideas", swap
  restaurants, toggle meals - with undo. Only the affected days are re-optimised.
- Shareable trip links, friendly "waking up" screen for the free server tier

### Group mode (Phase 2)

- An organiser starts a trip in under 30 seconds and shares one link (WhatsApp button + link preview)
- Friends join with just a name and take a 2-minute tap quiz: vibe, pace, food, meals, **private budget**, free dates
- Budgets never leave the server: other members only see who has answered, never what
- The planner proposes **three distinct options**, each named after what the place is genuinely good at, with cost per person, group match, your own match and whether it fits everyone's budget
- **Live voting over WebSockets**; the winner is chosen by **maximin fairness** (the option whose least-happy member is happiest), so a 2-1 vote can't send someone on a trip they hate or can't afford, and the result explains why
- Dates: the earliest run of consecutive days the most people can make; anyone who can't is named
- Combined preferences: themes averaged, every "skip" respected, strictest food rule wins, median pace, budget = what everyone can afford
- Nudges: progress bars, deadline countdown and a "nudge the slowpokes" WhatsApp message; voting auto-locks when everyone has voted

| Options and voting | Private budget | Decided |
|---|---|---|
| ![Options](docs/screenshots/group-options.png) | ![Budget](docs/screenshots/group-budget-mobile.png) | ![Locked](docs/screenshots/group-locked.png) |

### Fun and creative features (Phase 3)

- **Surprise slot**: one optional wildcard per day from *outside* your themes, near that day's route
- **Plan B**: a complete indoor version of each day (solved by the same optimizer), one tap to switch
- **Swap**: every stop offers 3 similar, open, nearby alternatives; swapping re-optimises the rest of the day
- **Vibe from pictures**: upload 3-5 photos; Gemini vision turns them into theme hearts you can adjust
- **What's on**: recurring festivals, events and markets in your dates, clearly labelled unverified
- **Live replanning**: "running 2 hours late", "too tired", "it's raining" - finished stops are kept, the rest of the day is re-solved
- **Story mode**: the itinerary as a short, shareable travel story
- **Chat agent**: a tool-using assistant (get_day, weather, find_places, travel_time, edit_plan). It can only change the trip through the optimizer, so every answer stays feasible, and it explains what moved or got dropped

| Extras on a rainy day | Story mode |
|---|---|
| ![Extras](docs/screenshots/extras.png) | ![Story](docs/screenshots/story.png) |

| Planning | Itinerary | Mobile |
|---|---|---|
| ![Vibe step](docs/screenshots/vibe.png) | ![Trip](docs/screenshots/bangkok.png) | ![Mobile](docs/screenshots/trip-mobile.png) |

## Architecture

```mermaid
flowchart LR
  UI[React + TypeScript<br/>Vercel] -->|REST| API[FastAPI<br/>Render]
  API --> P[Places provider<br/>OSM / demo data]
  P --> T[Gemini tagging]
  API --> R[Routing<br/>OpenRouteService]
  API --> W[Weather<br/>Open-Meteo]
  API --> F[FX<br/>Frankfurter]
  API --> S[Scoring] --> O[OR-Tools TOPTW optimizer] --> B[Timeline, budget,<br/>explanations, map links]
  API <--> DB[(Postgres + PostGIS<br/>Neon)]
```

```
backend/app
  data/        demo places, destination catalog, climate normals
  providers/   places (OSM), llm (Gemini), routing (ORS), weather, fx, http retries
  services/    hours parser, tagging, scoring, optimizer, intercity, planner, maps links
  api/         HTTP routes
frontend/src
  pages/       Landing, Plan (wizard), Trip (itinerary), Friends
  components/  doodles, UI kit, trip timeline, map, budget panel
```

## Run it locally

Demo mode needs no keys: Rishikesh, Mussoorie, Jaipur and Bangkok are seeded.

```bash
# backend
cd backend
pip install -r requirements-dev.txt
uvicorn app.main:app --reload          # http://localhost:8000/docs
python -m pytest -q                    # tests

# frontend
cd frontend
npm install
npm run dev                            # http://localhost:5173
npm test
```

## Deploy (all free tiers, no credit card)

**1. Database (Neon)** - create a project named `off-we-go` in the Singapore region and copy the
connection string. Tables and the PostGIS extension are created automatically on first start.

**2. Backend (Render)** - New > Web Service > connect this repo. Root directory `backend`, runtime
Docker, region Singapore, instance type Free. Add environment variables:
`DATABASE_URL`, `GEMINI_API_KEY`, `ORS_API_KEY`, and `FRONTEND_ORIGINS` (your Vercel URL).
(Or use New > Blueprint, which reads `render.yaml`.)

**3. Frontend (Vercel)** - Add New > Project > import this repo. Root directory `frontend`,
framework Vite. Add `VITE_API_URL` = your Render URL. Deploy.

Free-tier notes: Render sleeps after 15 minutes idle (the app shows a "waking up" screen for about a
minute), and Gemini's free tier is rate-limited, so tags are cached in the database.

## Data and credits

Map data © OpenStreetMap contributors. Tiles by OpenFreeMap. Routing by OpenRouteService (HeiGIT).
Weather by Open-Meteo. Exchange rates by Frankfurter (ECB). Photos from Wikimedia Commons via
Wikipedia, credited on each image. Demo data (hours, prices) is hand-curated and approximate.

## Roadmap

- **Phase 4** - cute trip-map posters, "play my day" animation, evaluation harness vs an LLM-only planner

---

Built by **Daamini Batra** · [LinkedIn](https://www.linkedin.com/in/daamini-batra/)
