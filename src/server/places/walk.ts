import "server-only";
import { inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { walkRoutes } from "@/db/schema";
import { parseOsrmTable, type Candidate, type Walk } from "@/domain/walk";
import { logger } from "@/lib/logger";
import { politeGap, safeFetch } from "../http";

/** FOSSGIS OSRM on foot (OpenStreetMap streets); its usage policy allows 1 request per second. */
const TABLE = "https://routing.openstreetmap.de/routed-foot/table/v1/foot";
const TIMEOUT_MS = 10_000;
/** Time one property may need, for callers with a deadline. */
export const WALK_BUDGET_MS = TIMEOUT_MS + 2_000;

type Point = { lat: number; lng: number };
/** Shared by one batch: after two failures in a row the rest of the batch uses estimates. */
export type WalkSession = { failures: number };
const MAX_FAILURES = 2;

const coord = (p: Point) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`;
const keyOf = (a: Point, b: Point) => `${coord(a)}>${coord(b)}`;

async function requestTable(origin: Point, targets: Candidate[]): Promise<Array<Walk | null> | null> {
  await politeGap("routing.openstreetmap.de", 1100);
  try {
    const url = `${TABLE}/${[origin, ...targets].map(coord).join(";")}?sources=0&annotations=distance,duration`;
    const res = await safeFetch(url, { timeoutMs: TIMEOUT_MS, maxBytes: 512 * 1024, accept: "application/json" });
    const walks = res.status === 200 ? parseOsrmTable(JSON.parse(res.body.toString("utf8")), targets.length) : null;
    if (!walks) logger.warn({ status: res.status }, "walking table refused");
    return walks;
  } catch (err) {
    logger.warn({ msg: (err as Error).message.slice(0, 200) }, "walking table unavailable");
    return null;
  }
}

/** Street walks from a point to each candidate (cache first); null = no route known, use the estimate. */
export async function walksFrom(origin: Point, candidates: Candidate[], session: WalkSession | null): Promise<Array<Walk | null>> {
  if (!candidates.length) return [];
  const db = getDb();
  const cached = await db.select().from(walkRoutes).where(inArray(walkRoutes.key, candidates.map((c) => keyOf(origin, c))));
  const known = new Map<string, Walk>(cached.map((r) => [r.key, { distanceM: r.distanceM, durationS: r.durationS }]));
  const missing = candidates.filter((c) => !known.has(keyOf(origin, c)));
  if (missing.length && session && session.failures < MAX_FAILURES) {
    const walks = await requestTable(origin, missing);
    session.failures = walks ? 0 : session.failures + 1;
    const rows = new Map<string, typeof walkRoutes.$inferInsert>();
    walks?.forEach((w, i) => {
      if (w) rows.set(keyOf(origin, missing[i]), { key: keyOf(origin, missing[i]), ...w });
    });
    for (const [k, r] of rows) known.set(k, r);
    if (rows.size) await db.insert(walkRoutes).values([...rows.values()]).onConflictDoUpdate({ target: walkRoutes.key, set: { distanceM: sql`excluded.distance_m`, durationS: sql`excluded.duration_s`, createdAt: new Date() } });
  }
  return candidates.map((c) => known.get(keyOf(origin, c)) ?? null);
}
