import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { layers, walkRoutes } from "@/db/schema";
import { parseOsrmTable, type TablePlan, type Walk } from "@/domain/walk";
import { logger } from "@/lib/logger";
import { safeFetch } from "../http";

/**
 * Street walks from the FOSSGIS OSRM service (OpenStreetMap). It shapes traffic to about one
 * request per 9 s whatever its size and answers 429 after a burst, so each request carries many
 * homes, requests are at least 10 s apart and a refusal pauses every caller. The pace and the
 * pause live in `layers`, shared by all serverless instances.
 */
const TABLE = "https://routing.openstreetmap.de/routed-foot/table/v1/foot";
const STATE_KEY = "rotas_a_pe";
export const PACE_MS = 10_000;
const TIMEOUT_MS = 25_000;
/** Below this there is no point in starting a request; a shorter one that is cut is not a failure. */
const MIN_TIMEOUT_MS = 10_000;
/** Kept after a request to store its results. */
const MARGIN_MS = 4_000;
const REFUSED_PAUSE_MS = 5 * 60_000;
const DOWN_PAUSE_MS = 30 * 60_000;
const MAX_FAILURES = 2;
/** Stored distance of a pair without a walking route, so it is not asked again. */
const NO_ROUTE = -1;

type State = { lastAt: number; resumeAt: number; failures: number };
export type RouteOutcome = "ok" | "sem_tempo" | "pausado" | "falhou";
type Point = { lat: number; lng: number };

export const coordOf = (p: Point) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`;
const pairKey = (origin: string, target: string) => `${origin}>${target}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function readState(): Promise<State> {
  const [row] = await getDb().select({ cursor: layers.cursor }).from(layers).where(eq(layers.key, STATE_KEY));
  return { lastAt: 0, resumeAt: 0, failures: 0, ...(row?.cursor as Partial<State> | null) };
}

async function saveState(state: State, error: string | null): Promise<void> {
  const set = { cursor: state, status: error ? "erro" : "ok", error, refreshedAt: new Date() };
  await getDb()
    .insert(layers)
    .values({ key: STATE_KEY, title: "Rotas a pé (serviço)", category: "infraestrutura", source: "OSRM da FOSSGIS, OpenStreetMap (ODbL)", sourceUrl: "https://routing.openstreetmap.de/", ...set })
    .onConflictDoUpdate({ target: layers.key, set });
}

/** Milliseconds until the service may be asked again after a refusal; 0 when open. */
export async function routesPausedFor(): Promise<number> {
  return Math.max(0, (await readState()).resumeAt - Date.now());
}

/** Retry-After as seconds or a date, between 1 minute and 6 hours; 5 minutes when absent. */
export function retryAfterMs(header: string | null | undefined, now = Date.now()): number {
  if (!header) return REFUSED_PAUSE_MS;
  const ms = /^\d+$/.test(header.trim()) ? Number(header) * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) ? Math.min(6 * 3_600_000, Math.max(60_000, ms)) : REFUSED_PAUSE_MS;
}

/** Walks already measured, by pair: a walk, or null when there is no route. Absent = never asked. */
export async function cachedWalks(pairs: ReadonlyArray<{ origin: string; target: string }>): Promise<Map<string, Walk | null>> {
  const keys = [...new Set(pairs.map((p) => pairKey(p.origin, p.target)))];
  const known = new Map<string, Walk | null>();
  for (let i = 0; i < keys.length; i += 5000) {
    for (const r of await getDb().select().from(walkRoutes).where(inArray(walkRoutes.key, keys.slice(i, i + 5000)))) known.set(r.key, r.distanceM === NO_ROUTE ? null : { distanceM: r.distanceM, durationS: r.durationS });
  }
  return known;
}
export const walkOf = (known: Map<string, Walk | null>, origin: string, target: string) => known.get(pairKey(origin, target));

/** Asks one table, respecting pace, pause and deadline; new walks go to the cache and to `known`. */
export async function requestTable(plan: TablePlan<{ origin: string; missing: readonly string[] }>, known: Map<string, Walk | null>, deadline: number): Promise<RouteOutcome> {
  const state = await readState();
  if (state.resumeAt > Date.now()) return "pausado";
  const pace = Math.max(0, state.lastAt + PACE_MS - Date.now());
  const timeoutMs = Math.min(TIMEOUT_MS, deadline - MARGIN_MS - Date.now() - pace);
  if (timeoutMs < MIN_TIMEOUT_MS) return "sem_tempo";
  if (pace) await wait(pace);
  // Saved before asking: a call that dies midway still counts for the pace.
  await saveState({ ...state, lastAt: Date.now() }, null);
  const { origins, targets } = plan;
  const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i).join(";");
  let refused: number | null = null;
  let problem = "resposta inválida";
  try {
    const url = `${TABLE}/${[...origins, ...targets].join(";")}?sources=${range(0, origins.length)}&destinations=${range(origins.length, targets.length)}&annotations=distance,duration`;
    const res = await safeFetch(url, { timeoutMs, maxBytes: 2 * 1024 * 1024, accept: "application/json" });
    if (res.status === 429) refused = retryAfterMs(res.retryAfter);
    problem = `HTTP ${res.status}`;
    const table = res.status === 200 ? parseOsrmTable(JSON.parse(res.body.toString("utf8")), origins.length, targets.length) : null;
    if (table) {
      await store(plan, table, known);
      if (state.failures) await saveState({ ...state, lastAt: Date.now(), failures: 0 }, null);
      return "ok";
    }
  } catch (err) {
    // A request shortened by the deadline says nothing about the service.
    if (timeoutMs < TIMEOUT_MS && Date.now() >= deadline - MARGIN_MS - 500) return "sem_tempo";
    problem = (err as Error).message.slice(0, 200);
  }
  const failures = state.failures + 1;
  const pause = refused ?? (failures >= MAX_FAILURES ? DOWN_PAUSE_MS : 0);
  await saveState({ lastAt: Date.now(), resumeAt: pause ? Date.now() + pause : 0, failures: pause ? 0 : failures }, problem);
  logger.warn({ problem, pauseS: Math.round(pause / 1000) }, "walking table not answered");
  return pause ? "pausado" : "falhou";
}

/** Only the pairs somebody asked for are kept, not the whole origins × places matrix. */
async function store(plan: TablePlan<{ origin: string; missing: readonly string[] }>, table: Array<Array<Walk | null>>, known: Map<string, Walk | null>): Promise<void> {
  const row = new Map(plan.origins.map((o, i) => [o, i]));
  const column = new Map(plan.targets.map((t, i) => [t, i]));
  const rows = new Map<string, typeof walkRoutes.$inferInsert>();
  for (const h of plan.homes) {
    for (const t of h.missing) {
      const walk = table[row.get(h.origin)!][column.get(t)!];
      const key = pairKey(h.origin, t);
      known.set(key, walk);
      rows.set(key, { key, distanceM: walk?.distanceM ?? NO_ROUTE, durationS: walk?.durationS ?? NO_ROUTE });
    }
  }
  const all = [...rows.values()];
  for (let i = 0; i < all.length; i += 1000) {
    await getDb().insert(walkRoutes).values(all.slice(i, i + 1000)).onConflictDoUpdate({ target: walkRoutes.key, set: { distanceM: sql`excluded.distance_m`, durationS: sql`excluded.duration_s`, createdAt: new Date() } });
  }
}
