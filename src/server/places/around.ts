import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { decisiveArea, sizeOfArea } from "@/domain/location-score";
import { isOnRoad, ROAD_CLASSES, worstNoise, type NoiseInput, type RoadClass } from "@/domain/noise";
import type { AreaSize, Noise, Surroundings } from "@/domain/places";
import { VILA, VILA_IGNORED } from "./seed";

const point = (lat: number, lng: number) => sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)`;

export type VilaArea = { id: number; name: string; group: string | null; areaM2: number; size: AreaSize; ignored: boolean };

/** Every outline with its size class; the areas of an aglomerado count together, even an ignored one. */
export async function vilaAreas(): Promise<VilaArea[]> {
  const { rows } = await getDb().execute<{ id: number; name: string; grp: string | null; m2: number; ignored: boolean }>(sql`
    select a.id, a.name, a.regional as grp, a.kind = ${VILA_IGNORED} as ignored,
      case when a.regional is null then ST_Area(a.geom::geography) else sum(ST_Area(a.geom::geography)) over (partition by a.regional) end as m2
    from areas a where a.kind in (${VILA}, ${VILA_IGNORED}) order by a.name`);
  return rows.map((r) => {
    const areaM2 = Math.round(Number(r.m2));
    return { id: r.id, name: r.name, group: r.grp, areaM2, size: sizeOfArea(areaM2, r.grp != null), ignored: r.ignored };
  });
}

/** The outline that weighs most from a point, by distance and size; null without the layer. */
export async function surroundingsAt(lat: number, lng: number, vilas: readonly VilaArea[]): Promise<Surroundings | null> {
  if (!vilas.length) return null;
  const p = point(lat, lng);
  // Far more than the outlines within 700 m, where a score can fall below 100.
  const { rows } = await getDb().execute<{ id: number; d: number }>(sql`
    select n.id, ST_Distance(n.geom::geography, ${p}::geography) as d
    from (select a.id, a.geom from areas a where a.kind = ${VILA} order by a.geom <-> ${p} limit 30) n`);
  const byId = new Map(vilas.map((v) => [v.id, v]));
  return decisiveArea(rows.flatMap((r) => {
    const v = byId.get(r.id);
    return v ? [{ distanceM: Math.round(Number(r.d)), name: v.group ? `${v.name}, ${v.group}` : v.name, size: v.size }] : [];
  }));
}

/** Noise estimate from the named roads within about 2 km; null without road data. */
export async function noiseAt(lat: number, lng: number, home: { street: string | null; floor: number | null; band: NoiseInput["band"] }): Promise<Noise | null> {
  const p = point(lat, lng);
  const { rows } = await getDb().execute<{ name: string | null; cls: string; d: number }>(sql`
    select u.name, split_part(split_part(u.osm_class, ':', 2), '/', 1) as cls, min(ST_Distance(u.geom::geography, ${p}::geography)) as d
    from urban_features u
    where u.kind = 'via_nomeada' and u.geom && ST_Expand(${p}, 0.02)
    group by 1, 2`);
  const roads: NoiseInput[] = rows
    .filter((r) => (ROAD_CLASSES as readonly string[]).includes(r.cls))
    .map((r) => {
      const distanceM = Math.round(Number(r.d));
      return { road: r.name, roadClass: r.cls as RoadClass, distanceM, onIt: isOnRoad(home.street, r.name, distanceM), floor: home.floor, band: home.band };
    });
  return worstNoise(roads);
}

/** The loaded OSM layer predates the named roads used by the noise estimate. */
export async function missingNamedRoads(): Promise<boolean> {
  const { rows } = await getDb().execute<{ missing: boolean }>(sql`select not exists (select 1 from urban_features where kind = 'via_nomeada') as missing`);
  return rows[0]?.missing ?? false;
}
