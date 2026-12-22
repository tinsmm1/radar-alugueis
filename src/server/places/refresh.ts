import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { places, properties } from "@/db/schema";
import { detectFloor } from "@/domain/floor";
import { NO_AROUND, summarisePlaces, trustworthyPosition } from "@/domain/location-score";
import type { NoiseInput } from "@/domain/noise";
import type { PlaceKind, PlacesSummary } from "@/domain/places";
import { inRegion, regionBairro } from "@/domain/region";
import { byNeighbourhood, groupNearby, planTables, selectCandidates, toNearby, type Candidate, type PlacePoint } from "@/domain/walk";
import { loadProfile } from "../profile";
import { noiseAt, surroundingsAt, vilaAreas, type VilaArea } from "./around";
import { busNear, seedBusStops } from "./bus";
import { isEstimatedRef, seedPlaces, seedVilas } from "./seed";
import { cachedWalks, coordOf, requestTable, routesPausedFor, walkOf } from "./walk";

async function visiblePlaces(): Promise<PlacePoint[]> {
  const { gymTiers } = await loadProfile();
  const rows = await getDb().select({ id: places.id, kind: places.kind, name: places.name, brand: places.brand, address: places.address, lat: places.lat, lng: places.lng, ref: places.ref }).from(places).where(eq(places.hidden, false));
  return rows.map(({ ref, ...r }) => ({ ...r, kind: r.kind as PlaceKind, estimated: isEstimatedRef(ref), tier: gymTiers[ref] }));
}

/** What every point of a batch is measured against, read once. */
type Base = { places: PlacePoint[]; vilas: VilaArea[] };
const loadBase = async (): Promise<Base> => ({ places: await visiblePlaces(), vilas: await vilaAreas() });

type Home = { street?: string | null; floor?: number | null; band?: NoiseInput["band"]; approximate?: boolean; byStreet?: boolean };
/** One point to measure: its candidates and the ones whose walk is still unknown. */
type Job<T> = { of: T; lat: number; lng: number; home: Home; candidates: Candidate[]; origin: string; missing: string[] };

const jobOf = <T>(of: T, at: { lat: number; lng: number }, home: Home, base: Base): Job<T> => ({ of, lat: at.lat, lng: at.lng, home, candidates: selectCandidates(at, base.places), origin: coordOf(at), missing: [] });

/** Reads the cache for every job and fills in what is missing. A bairro centre is not an address: nothing is asked for it. */
async function loadKnown(jobs: Job<unknown>[], measured: (j: Job<unknown>) => boolean) {
  const asked = jobs.filter((j) => !j.home.approximate && measured(j));
  const known = await cachedWalks(asked.flatMap((j) => j.candidates.map((c) => ({ origin: j.origin, target: coordOf(c) }))));
  for (const j of asked) j.missing = [...new Set(j.candidates.map(coordOf))].filter((t) => walkOf(known, j.origin, t) === undefined);
  return known;
}

async function summaryOf(j: Job<unknown>, known: Awaited<ReturnType<typeof loadKnown>>, base: Base): Promise<PlacesSummary> {
  const { lat, lng, home } = j;
  const nearby = groupNearby(j.candidates.map((c) => ({ kind: c.kind, place: toNearby(c, walkOf(known, j.origin, coordOf(c)) ?? null) })));
  if (home.approximate) return summarisePlaces(nearby, NO_AROUND, true);
  const [surroundings, noise, bus] = await Promise.all([
    surroundingsAt(lat, lng, base.vilas),
    noiseAt(lat, lng, { street: home.street ?? null, floor: home.floor ?? null, band: home.band ?? null }),
    busNear(lat, lng),
  ]);
  const routesPending = j.missing.some((t) => walkOf(known, j.origin, t) === undefined);
  return { ...summarisePlaces(nearby, { surroundings, noise, bus }, false), byStreet: home.byStreet ?? false, routesPending };
}

/** Full walking analysis of any point (the admin's "Testar localização" and manual checks). */
export async function analysePoint(lat: number, lng: number, home: Home = {}): Promise<PlacesSummary> {
  await seedPlaces();
  await seedVilas();
  await seedBusStops();
  const base = await loadBase();
  const job = jobOf(null, { lat, lng }, home, base);
  const known = await loadKnown([job], () => true);
  // Paused, slow or down: the estimates are shown and say so.
  if (job.missing.length) await requestTable(planTables([job])[0], known, Date.now() + 40_000);
  return summaryOf(job, known, base);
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

type Pending = { id: number; lat: number; lng: number; precision: string | null; street: string | null; floor: number | null; text: string | null; is_demo: boolean; in_region: boolean | null };

/** Measured with estimates while the route service did not answer (rows without the flag come from older versions). */
const WAITING_ROUTES = sql`(not p.is_demo and p.places_summary->>'approximate' = 'false' and (p.places_summary->>'routesPending' = 'true'
  or (p.places_summary->>'routesPending' is null and p.places_summary @? '$.nearby.*[*] ? (@.method == "estimativa")')))`;

/** Located properties never analysed, moved, or older than something they depend on; with the service open, also those waiting for routes. */
async function pending(max: number, routesOpen: boolean): Promise<Pending[]> {
  const { rows } = await getDb().execute<Pending>(sql`
    select p.id, p.lat, p.lng, p.geo_precision as precision, p.street, coalesce(t.floor, p.floor) as floor, p.is_demo, p.in_region,
      case when coalesce(t.floor, p.floor) is null then (select string_agg(concat_ws('. ', l.title, l.description), ' . ') from listings l where l.property_id = p.id and l.status <> 'indisponivel') end as text
    from properties p left join property_tracking t on t.property_id = p.id
    where p.geom is not null and p.status <> 'indisponivel' and (
      p.places_at is null
      or p.places_at < t.updated_at
      or p.places_at < (select max(refreshed_at) from layers where key in ('osm', 'pontos_onibus') and status = 'ok')
      or exists (select 1 from places pl where pl.updated_at > p.places_at and pl.geom && ST_Expand(p.geom, 0.03))
      or (${routesOpen} and ${WAITING_ROUTES})
    )
    order by p.in_region desc nulls last, p.for_sale desc, p.places_at asc nulls first, p.id
    limit ${max + 1}`);
  return rows;
}

const jobFor = (p: Pending, base: Base): Job<Pending> => {
  const floor = p.floor == null ? null : Number(p.floor);
  return jobOf(p, { lat: p.lat, lng: p.lng }, { street: p.street, floor, band: floor == null ? detectFloor(p.text).band : null, approximate: !trustworthyPosition(p.precision), byStreet: p.precision === "rua" }, base);
};

/** Database work runs a few homes at a time (the pool has 5 connections). */
const PARALLEL = 4;

/**
 * Stage "locais": seeds the shipped files, updates the region flag and measures what is on foot
 * around each pending property until the deadline; the next step resumes where it stopped. One
 * request measures a whole neighbourhood of homes. When the route service refuses, the rest gets
 * estimates now and the real routes later (stage "rotas").
 */
export async function refreshPlaces(deadline: number, max = 1200): Promise<{ updated: number; remaining: boolean }> {
  await seedPlaces();
  await seedVilas();
  await seedBusStops();
  await refreshRegion();
  const todo = await pending(max, (await routesPausedFor()) === 0);
  if (!todo.length) return { updated: 0, remaining: false };
  // Taken before reading the places: an edit made meanwhile is newer and triggers another pass.
  const startedAt = new Date();
  const base = await loadBase();
  const jobs = todo.slice(0, max).sort((a, b) => Number(b.in_region) - Number(a.in_region) || byNeighbourhood(a, b)).map((p) => jobFor(p, base));
  const known = await loadKnown(jobs, (j) => !(j.of as Pending).is_demo);
  let updated = 0;
  const save = async (list: Job<Pending>[]): Promise<boolean> => {
    for (let i = 0; i < list.length; i += PARALLEL) {
      if (Date.now() > deadline - 2_000) return false;
      await Promise.all(list.slice(i, i + PARALLEL).map(async (j) => {
        const summary = await summaryOf(j, known, base);
        await getDb()
          .update(properties)
          .set({ placesSummary: summary, locationScore: summary.score, gymWalkM: summary.approximate ? null : (summary.nearby.academia[0]?.walkM ?? null), placesAt: startedAt })
          .where(eq(properties.id, j.of.id));
        updated++;
      }));
    }
    return true;
  };
  if (!(await save(jobs.filter((j) => !j.missing.length)))) return { updated, remaining: true };
  const plans = planTables(jobs.filter((j) => j.missing.length));
  for (let i = 0; i < plans.length; i++) {
    const outcome = await requestTable(plans[i], known, deadline);
    if (outcome === "sem_tempo" || outcome === "falhou") return { updated, remaining: true };
    // Refused: everything left is shown with estimates, marked to be measured later.
    const homes = outcome === "ok" ? plans[i].homes : plans.slice(i).flatMap((p) => p.homes);
    if (!(await save(homes))) return { updated, remaining: true };
    if (outcome === "pausado") break;
  }
  return { updated, remaining: todo.length > max };
}

/** A short pause is waited for inside the run; a longer one is left to the next run. */
const WORTH_WAITING_MS = 10 * 60_000;

/** Stage "rotas": replaces the estimates left by a refusal with real routes, waiting for short pauses. */
export async function refreshRoutes(deadline: number): Promise<{ updated: number; done: boolean; note: string }> {
  const r = await refreshPlaces(deadline);
  if (r.remaining) return { updated: r.updated, done: false, note: "medindo rotas a pé" };
  const { rows } = await getDb().execute<{ n: number }>(sql`select count(*)::int as n from properties p where p.geom is not null and p.status <> 'indisponivel' and ${WAITING_ROUTES}`);
  const left = Number(rows[0]?.n ?? 0);
  const pause = await routesPausedFor();
  if (!left || pause > WORTH_WAITING_MS) return { updated: r.updated, done: true, note: left ? `${left} com distância estimada, medidos na próxima coleta` : "rotas a pé completas" };
  const rest = Math.min(pause, deadline - 2_000 - Date.now());
  if (rest > 0) await new Promise((resolve) => setTimeout(resolve, rest));
  return { updated: r.updated, done: false, note: `aguardando o serviço de rotas, ${left} restantes` };
}
