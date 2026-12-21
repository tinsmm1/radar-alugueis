import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { places, properties } from "@/db/schema";
import { detectFloor } from "@/domain/floor";
import { NO_AROUND, summarisePlaces, trustworthyPosition } from "@/domain/location-score";
import type { NoiseInput } from "@/domain/noise";
import type { BusStops, PlaceKind, PlacesSummary } from "@/domain/places";
import { inRegion, regionBairro } from "@/domain/region";
import { groupNearby, selectCandidates, toNearby, type PlacePoint } from "@/domain/walk";
import { loadProfile } from "../profile";
import { noiseAt, surroundingsAt, vilaAreas, type VilaArea } from "./around";
import { isEstimatedRef, seedPlaces, seedVilas } from "./seed";
import { WALK_BUDGET_MS, walksFrom, type WalkSession } from "./walk";

/** Estimates (route service down) are tried again after this long. */
const RETRY_HOURS = 20;

async function visiblePlaces(): Promise<PlacePoint[]> {
  const { gymTiers } = await loadProfile();
  const rows = await getDb().select({ id: places.id, kind: places.kind, name: places.name, brand: places.brand, address: places.address, lat: places.lat, lng: places.lng, ref: places.ref }).from(places).where(eq(places.hidden, false));
  return rows.map(({ ref, ...r }) => ({ ...r, kind: r.kind as PlaceKind, estimated: isEstimatedRef(ref), tier: gymTiers[ref] }));
}

/** Single call site for the bus stops: the integrator replaces it with busNear(lat, lng) of ./bus. Null is neutral in the score. */
function busAt(): Promise<BusStops | null> {
  return Promise.resolve(null);
}

/** What every point of a batch is measured against, read once. */
type Base = { places: PlacePoint[]; vilas: VilaArea[] };
const loadBase = async (): Promise<Base> => ({ places: await visiblePlaces(), vilas: await vilaAreas() });

type Home = { street?: string | null; floor?: number | null; band?: NoiseInput["band"]; approximate?: boolean };

async function analyse(lat: number, lng: number, home: Home, base: Base, session: WalkSession | null): Promise<PlacesSummary> {
  const approximate = home.approximate ?? false;
  const candidates = selectCandidates({ lat, lng }, base.places);
  // A bairro centre is not an address: no request is spent on it.
  const walks = await walksFrom({ lat, lng }, candidates, approximate ? null : session);
  const nearby = groupNearby(candidates.map((c, i) => ({ kind: c.kind, place: toNearby(c, walks[i]) })));
  if (approximate) return summarisePlaces(nearby, NO_AROUND, true);
  const [surroundings, noise, bus] = await Promise.all([
    surroundingsAt(lat, lng, base.vilas),
    noiseAt(lat, lng, { street: home.street ?? null, floor: home.floor ?? null, band: home.band ?? null }),
    busAt(),
  ]);
  return summarisePlaces(nearby, { surroundings, noise, bus }, false);
}

/** Full walking analysis of any point (the admin's "Testar localização" and manual checks). */
export async function analysePoint(lat: number, lng: number, home: Home = {}): Promise<PlacesSummary> {
  await seedPlaces();
  await seedVilas();
  return analyse(lat, lng, home, await loadBase(), { failures: 0 });
}

/** Region flag of every property (cheap, no geometry), and the regional when the polygons gave none. */
async function refreshRegion(): Promise<void> {
  const db = getDb();
  const rows = await db.select({ id: properties.id, neighborhood: properties.neighborhood, lat: properties.lat, lng: properties.lng, inRegion: properties.inRegion, regional: properties.regional }).from(properties);
  const changed = rows.flatMap((r) => {
    const now = { inRegion: inRegion(r), regional: r.regional ?? regionBairro(r.neighborhood)?.regional ?? null };
    return now.inRegion !== r.inRegion || now.regional !== r.regional ? [{ id: r.id, ...now }] : [];
  });
  for (let i = 0; i < changed.length; i += 500) {
    const values = sql.join(changed.slice(i, i + 500).map((c) => sql`(${c.id}::int, ${c.inRegion}::boolean, ${c.regional}::text)`), sql`, `);
    await db.execute(sql`update properties p set in_region = v.r, regional = v.g from (values ${values}) as v(id, r, g) where p.id = v.id`);
  }
}

type Pending = { id: number; lat: number; lng: number; precision: string | null; street: string | null; floor: number | null; text: string | null; is_demo: boolean };

/** Located properties never analysed, moved, or older than something they depend on; the owner's region first. */
async function pending(max: number): Promise<Pending[]> {
  const { rows } = await getDb().execute<Pending>(sql`
    select p.id, p.lat, p.lng, p.geo_precision as precision, p.street, coalesce(t.floor, p.floor) as floor, p.is_demo,
      (select string_agg(concat_ws('. ', l.title, l.description), ' . ') from listings l where l.property_id = p.id and l.status <> 'indisponivel') as text
    from properties p left join property_tracking t on t.property_id = p.id
    where p.geom is not null and p.status <> 'indisponivel' and (
      p.places_at is null
      or p.places_at < t.updated_at
      or p.places_at < (select refreshed_at from layers where key = 'osm' and status = 'ok')
      or exists (select 1 from places pl where pl.updated_at > p.places_at and pl.geom && ST_Expand(p.geom, 0.03))
      or (not p.is_demo and p.places_at < now() - make_interval(hours => ${RETRY_HOURS}) and p.places_summary->>'approximate' = 'false'
          and p.places_summary @? '$.nearby.*[*] ? (@.method == "estimativa")')
    )
    order by p.in_region desc nulls last, p.for_sale desc, p.places_at asc nulls first, p.id
    limit ${max + 1}`);
  return rows;
}

/**
 * Stage "locais": seeds the shipped files, updates the region flag and measures what is on foot
 * around each pending property until the deadline; the next step resumes where it stopped.
 */
export async function refreshPlaces(deadline: number, max = 400): Promise<{ updated: number; remaining: boolean }> {
  await seedPlaces();
  await seedVilas();
  await refreshRegion();
  const todo = await pending(max);
  if (!todo.length) return { updated: 0, remaining: false };
  // Taken before reading the places: an edit made meanwhile is newer and triggers another pass.
  const startedAt = new Date();
  const base = await loadBase();
  const session: WalkSession = { failures: 0 };
  let updated = 0;
  for (const p of todo.slice(0, max)) {
    if (Date.now() > deadline - WALK_BUDGET_MS) return { updated, remaining: true };
    const floor = p.floor == null ? null : Number(p.floor);
    const summary = await analyse(p.lat, p.lng, { street: p.street, floor, band: floor == null ? detectFloor(p.text).band : null, approximate: !trustworthyPosition(p.precision) }, base, p.is_demo ? null : session);
    await getDb()
      .update(properties)
      .set({ placesSummary: summary, locationScore: summary.score, gymWalkM: summary.approximate ? null : (summary.nearby.academia[0]?.walkM ?? null), placesAt: startedAt })
      .where(eq(properties.id, p.id));
    updated++;
  }
  return { updated, remaining: todo.length > max };
}
