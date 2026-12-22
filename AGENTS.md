<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Radar Apê BH

Private hub to **buy** an apartment in Belo Horizonte: authorized listing sources (sales only) consolidated daily, deduplication, price history, a grade by the owner's criteria, walking location, MapLibre map with risk layers, cash budget, tracking of the hunt (stages, visits), notifications. Scope and acceptance criteria: `PRODUCT.md`. Owner guide (pt-BR): `README.md`, `docs/deploy.md`.

## Stack

| Area | Choice |
|---|---|
| Framework | Next.js 16.4 (App Router, `src/proxy.ts`), React 19.3, TypeScript strict |
| UI | Tailwind 4, shadcn/ui (radix, `components.json`), lucide-react, sonner |
| Map | MapLibre GL 6 with OpenFreeMap (OSM) vector tiles |
| Data | Postgres + PostGIS 3.5 (Neon in production), Drizzle ORM + `pg`, SQL migrations in `drizzle/` |
| Geodata | SGB/CPRM WFS (susceptibility, risk sectors), OpenFreeMap tiles (OSM features), Nominatim (geocoding, regionais), AWS Terrain Tiles (slope), owner GeoJSON imports (PBH/Defesa Civil) |
| Validation, logs | Zod 4, Pino |
| Notifications | Resend or SMTP (nodemailer), Telegram Bot API |
| Tests | Vitest 4 (unit + PostGIS integration), Playwright |
| Tooling | pnpm 10, Node 22 |

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Dev server on port 3700 (`DATABASE_URL` in `.env.local`, a PostGIS database) |
| `pnpm lint` / `pnpm lint:typed` / `pnpm lint:rules` | ESLint (toolkit `next-app` profile), typed async rules, rule self-check |
| `pnpm typecheck` | `next typegen` + `tsc` |
| `pnpm test` | Unit tests (`src/**/*.test.ts`, pure domain, no network) |
| `pnpm test:integration` | PostGIS tests via `TEST_DATABASE_URL` (the schema is reset; local or CI only) |
| `pnpm test:e2e` | Playwright against the production build (`radar_e2e` database, port 3800) |
| `pnpm build` / `pnpm check` | Build / all gates |
| `pnpm db:generate` / `pnpm db:migrate` | SQL from `src/db/schema` / apply (`vercel-build` migrates before building) |

Several local servers can run side by side with `NEXT_DIST_DIR=.next-x pnpm exec next dev -p <port>`.

## Hard rules

- **350 lines per file** (`quality/max-lines`); split components and modules.
- **No `console.*`** in `src/`; use `@/lib/logger`.
- **Data boundary:** no `@/db` in `.tsx` under `app/` or `components/`; queries live in `src/server/**`. Every API route checks `isAuthenticated()` except `/api/health` and `/api/cron/collect` (bearer `CRON_SECRET`).
- **Server actions** go through `runAction` + `parse` (`src/server/actions/run-action.ts`); only `ActionError` (and the documented `*Error` classes of imports/demo) reach the user verbatim.
- **Money in integer cents**, discounts in basis points; unknown values stay `null`, never 0.
- **Purchase only:** never collect, show, rank or notify rentals (`saleOnly`, `RENT_ONLY`); a rent Apify task is never started nor counted in the budget (`activeSaleTasks`). Accepted types live in `src/domain/property-type.ts` (`classifyType`); anything else is rejected with a counted reason. The rent columns stay in the schema, always empty (`0010_somente_compra` cleared them). Lists of properties start from `onSale` in `src/server/search.ts`.
- **Preset:** `PRESET` in `src/domain/filters.ts` (R$ 450.000 to 700.000, 2+ bedrooms, 2+ parking spaces, 2-bedroom homes without a compensation last) applies wherever the URL says nothing; "0" in the URL removes a criterion. Lists without a filter use `inPreset`. Unknown parking is kept and reachable (`semVaga`). What the owner imported stays in Meus imóveis even outside it. Robot filters: `collect-filters.ts` (defaults: `DEFAULT_BAIRROS`) and `actor-input.ts` (optional fields only when the actor's schema has them).
- **Costs are estimates:** the cash purchase (ITBI 3%, deed and registry by the MG 2026 brackets) lives in `src/domain/purchase.ts`, editable and labelled. No financing. Never present it as an official calculation or an appraisal.
- **Walking location:** `src/domain/location-score.ts` (points in `POINTS`, entorno thresholds in `SURROUNDINGS`), `gyms.ts` (gym tiers), `noise.ts`, `walk.ts`, `region.ts`; computed by the `locais` stage (`src/server/places/refresh.ts`, `analysePoint`) from `src/data/places-bh.json` and `vilas-favelas.json`, seeded by hash. Owner edits win over new files: `places.hidden`, manual places, `settings.profile.gymTiers` (by `ref`), outlines ignored through `areas.kind = 'vila_favela_ignorada'`. Street distances come from the FOSSGIS OSRM table service (`src/server/places/walk.ts`): one request carries a neighbourhood of homes (≤ 100 points), at most one per 10 s, results cached in `walk_routes`; a 429 pauses every caller (state in the `layers` row `rotas_a_pe`) and is never retried early. Meanwhile the straight line × 1.3 is shown as "cerca de" with `routesPending`, and the late `rotas` stage replaces it and regrades. Coordinates rounded to 3 decimals (`isRounded`) are the street (`geo_precision = 'rua'`, refined onto it when the geocoder agrees), or approximate without a street. Approximate positions get no score. The distance to vilas/favelas may enter the grade: word it as a distance and the owner's own criterion, never as crime or danger, and never call a place or its residents dangerous. Noise is an estimate from road type and floor.
- **Evaluation and follow-up:** the offer grade lives in `src/domain/evaluation-buy.ts` (types in `evaluation.ts`; location ~40, size ~20, price, bedrooms, condition, commute, running costs; fewer than 2 parking spaces, or 2 bedrooms without a compensation (`two-bedrooms.ts`), cap it at C; parts, pros, cons, `EVALUATION_NOTE`) and is stored by the `oportunidades` stage (`sale_eval*`). Unknown inputs must stay neutral and lower the confidence, never raise a grade; it is never presented as an appraisal. Price watches (`price_watches`) and favourites are "followed" properties for notifications; `checkPriceTargets` notifies once per price reached. Links to the search use `searchHref` (`/buscar`).
- **Profile and commute:** the owner's decision profile (workplaces with ida/volta times, days, mode, weight; commute costs; finances; grade weights) lives in `settings.profile` and is parsed by `parseProfile` (`src/domain/profile.ts`, defaults on anything invalid). Commutes (`src/domain/commute.ts`) are computed by the `deslocamento` stage (`src/server/commute/refresh.ts`): TomTom Routing with `departAt` when `TOMTOM_API_KEY` is set (car, bike, walk; daily budget counter), otherwise the BH-calibrated model; buses always use the model. Trips are cached in `commute_trips` by signature; the summary goes to `properties.commute`/`commute_minutes`. Every commute shown says its method and is a range. Purchases always use the profile weights (`DEFAULT_WEIGHTS`; weights saved before `localizacao` existed are dropped); with located workplaces the grade gets a `deslocamento` part. The price effect is shrunk by `comparableReliability` (sample size, scope); ≥ 35% below the median is flagged as suspicious (`SUSPICIOUS_BELOW_PCT`), capped and lowers confidence; condo per m² against comparables is the buy running-cost part; with workplaces, a property without commute scores the commute part neutral (`expectCommute`). Saving the profile recomputes in `after()`; the `notificar` stage sends "perfil" notifications (`src/server/notify/profile-alerts.ts`, once per property). Affordability (`affordability.ts`) and region comparison (`regions.ts`) are pure and labelled as estimates; geological and flood risk never enter any grade.
- **Followed homes:** `followedSince()` (`src/server/follow/ids.ts`: funnel except discarded, hearts, price targets) is the only definition. `settle()` (`source-run.ts`) compares each followed home's asking price before and after a collection and `notifyFollowed` raises one notice per drop (same price not repeated for 30 days, no filter applies); state such as `seen`/`dismissed` lives in the notification payload. The same ZAP ad from two sources counts once, by its latest price reading (`src/server/collect/same-ad.ts`). Added links are re-read at most once a day (`follow/reread.ts`), never on portals that refuse servers. Notices are in-app; e-mail and Telegram are optional.
- **`src/domain/**` is pure** (no I/O) and unit-tested; client and server share it.
- **Sources:** official APIs, authorized feeds (VRSync), owner uploads, manual entries and, by explicit owner decision, Apify (`apify` adapter, `APIFY_TOKEN`, mapper in `src/domain/apify.ts`; a task id or `robo:user~name` for a store robot run directly; opt-in per source with a risk confirmation). The app itself never scrapes portals nor bypasses CAPTCHAs/blocks. Portal assessments live in `src/server/sources/assessments.ts` and must be re-checked before any portal adapter is written.
- **Bulk collection:** robots with an adapter (`src/domain/collect-actors.ts`) follow the plan in `src/domain/collect-plan.ts` (sweeps, daily news, never above 90% of the free credit); the state lives under `coleta` in `sources.assessment` (`collect-store.ts`), runs are stored in batches with a resumable offset (`collect/apify-bulk.ts`) and only a complete, non-first sweep marks absences (`collect/missing.ts`).
- **Outbound HTTP** only through `safeFetch` (`src/server/http.ts`): SSRF guard per hop and at connect time, size cap, timeout, identifying User-Agent. Nominatim ≤ 1 request/s with cache.
- **Geography:** never invent data; distinguish mapped risk, susceptibility and historical occurrence; absence of a record is never "no risk" (`NO_RECORD_NOTE`); missing layers are reported as "sem dados".
- **Demo data** is flagged (`is_demo`, "[DEMONSTRAÇÃO]" title, `DemoBadge`), compared only with itself, and removable in one action. Never present it as real.
- **Privacy (LGPD):** raw payloads are scrubbed of contact data (only the agency name stays); IPs are hashed in rate limits; retention in `src/server/collect/retention.ts`.
- **Language:** UI in Brazilian Portuguese; code, comments and technical docs in English; `README.md`, `docs/deploy.md`, `docs/fontes.md` and `docs/analises.md` in pt-BR.

## Map of the code

`docs/architecture.md` (modules and flows), `docs/design.md` (visual system), `docs/security.md` (threats, sources, LGPD), `docs/onboarding.md`, `docs/quality.md`, `docs/setup.md` (toolkit evidence), `docs/deploy.md`, `docs/fontes.md` (sources integrated and pending).
