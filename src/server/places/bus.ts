import "server-only";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import stopsJson from "@/data/pontos-onibus.json";
import { getDb } from "@/db";
import { layers, urbanFeatures } from "@/db/schema";
import { BUS_DETOUR, BUS_FULL_M, type BusNear } from "@/domain/bus";
import { BH_BBOX } from "@/domain/geo";
import { BUS_STOP_KIND } from "@/domain/layers";

/**
 * Seed file: PBH open data, [lat, lng, lines served], clipped to a rectangle around the region of
 * interest. The `layers` row keeps its content hash and that rectangle (in `cursor`).
 */
const LAYER_KEY = "pontos_onibus";
/** Nearest stop farther than this (straight line): the place is outside the data's coverage. */
const COVERAGE_M = 3_000;

const stopsSchema = z.array(z.tuple([z.number(), z.number(), z.string().nullable()]));
type Stop = z.infer<typeof stopsSchema>[number];
type Seeded = { hash: string; west: number; south: number; east: number; north: number };

function boundsOf(stops: Stop[]): Omit<Seeded, "hash"> {
  const lats = stops.map((s) => s[0]);
  const lngs = stops.map((s) => s[1]);
  return { west: Math.min(...lngs), south: Math.min(...lats), east: Math.max(...lngs), north: Math.max(...lats) };
}

/** Valid stops inside BH, one per position (~1 m): the same pole can be listed once per line. */
export function parseStops(data: unknown): Stop[] {
  const all = stopsSchema.parse(data);
  const seen = new Map<string, Stop>();
  for (const s of all) {
    const [lat, lng] = s;
    if (lat < BH_BBOX.south || lat > BH_BBOX.north || lng < BH_BBOX.west || lng > BH_BBOX.east) continue;
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (!seen.has(key)) seen.set(key, s);
  }
  if (all.length > 0 && seen.size === 0) throw new Error("Pontos de ônibus fora de Belo Horizonte: confira a ordem latitude, longitude.");
  return [...seen.values()];
}

/**
 * Loads the bus stops when the file changed (or the rows are gone); otherwise two cheap reads.
 * An empty file never erases stops already loaded.
 */
export async function seedBusStops(data: unknown = stopsJson): Promise<{ changed: boolean; count: number }> {
  const stops = parseStops(data);
  const hash = createHash("sha256").update(JSON.stringify(stops)).digest("hex");
  return getDb().transaction(async (tx) => {
    // One seed at a time; released at commit.
    await tx.execute(sql`select pg_advisory_xact_lock(7400002)`);
    const [state] = await tx.select({ cursor: layers.cursor }).from(layers).where(eq(layers.key, LAYER_KEY));
    const [current] = await tx.select({ n: sql<number>`count(*)::int` }).from(urbanFeatures).where(eq(urbanFeatures.kind, BUS_STOP_KIND));
    const count = current?.n ?? 0;
    if (!stops.length) return { changed: false, count };
    if ((state?.cursor as Partial<Seeded> | null)?.hash === hash && count === stops.length) return { changed: false, count };
    await tx.delete(urbanFeatures).where(eq(urbanFeatures.kind, BUS_STOP_KIND));
    await tx.execute(sql`
      insert into urban_features (kind, name, geom)
      select ${BUS_STOP_KIND}, nullif(trim(s->>2), ''), ST_SetSRID(ST_MakePoint((s->>1)::float8, (s->>0)::float8), 4326)
      from jsonb_array_elements(${JSON.stringify(stops)}::jsonb) as s`);
    const values = { featureCount: stops.length, status: "ok", error: null, cursor: { hash, ...boundsOf(stops) }, refreshedAt: new Date() };
    await tx
      .insert(layers)
      .values({ key: LAYER_KEY, title: "Pontos de ônibus", category: "infraestrutura", source: "Prefeitura de Belo Horizonte (dados abertos)", sourceUrl: "https://dados.pbh.gov.br/", ...values })
      .onConflictDoUpdate({ target: layers.key, set: values });
    return { changed: true, count: stops.length };
  });
}

/**
 * Nearest stop and how many are within 600 m, both as street estimates (straight line × 1.3).
 * Null when no stops are loaded or the place is outside the rectangle they cover: there, a far
 * "nearest stop" would only be the edge of the file. `name` lists the lines of that stop.
 */
export async function busNear(lat: number, lng: number): Promise<BusNear | null> {
  const p = sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)`;
  // Index-ordered candidates are in degrees; the metric minimum is taken among the first few.
  const { rows } = await getDb().execute<{ name: string | null; d: number; n: number }>(sql`
    with nearest as (
      select u.name, ST_Distance(u.geom::geography, ${p}::geography) as d
      from (select name, geom from urban_features where kind = ${BUS_STOP_KIND} order by geom <-> ${p} limit 12) u
      order by d limit 1
    ), covered as (
      select 1 from layers where key = ${LAYER_KEY}
        and ${lng}::float8 between (cursor->>'west')::float8 and (cursor->>'east')::float8
        and ${lat}::float8 between (cursor->>'south')::float8 and (cursor->>'north')::float8
    )
    select name, d, (
      select count(*)::int from urban_features u
      where u.kind = ${BUS_STOP_KIND} and u.geom && ST_Expand(${p}, 0.006)
        and round(ST_Distance(u.geom::geography, ${p}::geography) * ${BUS_DETOUR}::float8) <= ${BUS_FULL_M}::int
    ) as n
    from nearest where exists (select 1 from covered)`);
  const r = rows[0];
  if (!r || Number(r.d) > COVERAGE_M) return null;
  return { distanceM: Math.round(Number(r.d) * BUS_DETOUR), count600: Number(r.n), name: r.name };
}
