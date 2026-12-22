import { haversine } from "./geo";
import { gymTier } from "./gyms";
import { gymValue } from "./location-score";
import { PLACE_KINDS, type NearbyPlace, type PlaceKind } from "./places";
import { normalizeText } from "./text";

/** Choosing which places to measure on foot and reading the route service's answer (pure). */
export type PlacePoint = { id: number; kind: PlaceKind; name: string; brand: string | null; address: string | null; lat: number; lng: number; estimated?: boolean; tier?: NearbyPlace["tier"] };
export type Candidate = PlacePoint & { straightM: number };
export type Walk = { distanceM: number; durationS: number };

/** Straight-line radius of "around here". */
const RADIUS_M = 900;
export const MAX_CANDIDATES = 25;
/** The nearest few are kept up to this far, so the owner sees how far they are. */
const FAR_M = 3000;
const ALWAYS: Record<PlaceKind, number> = { academia: 4, supermercado: 2, drogaria: 2, shopping: 1 };
/** Streets are longer than the straight line by about this much when no route is available. */
export const DETOUR = 1.3;
const WALK_M_PER_MIN = 80;
const PER_KIND = 5;

const samePlace = (a: Candidate, b: Candidate) => haversine(a.lat, a.lng, b.lat, b.lng) <= 60 && normalizeText(a.brand ?? a.name) === normalizeText(b.brand ?? b.name);

/** Up to 25 candidates, nearest of each kind first; the same place listed twice counts once. */
export function selectCandidates(origin: { lat: number; lng: number }, places: readonly PlacePoint[]): Candidate[] {
  const byKind = PLACE_KINDS.map((kind) => {
    const near = places
      .filter((p) => p.kind === kind)
      .map((p) => ({ ...p, straightM: haversine(origin.lat, origin.lng, p.lat, p.lng) }))
      .filter((p) => p.straightM <= FAR_M)
      .sort((a, b) => a.straightM - b.straightM);
    const unique: Candidate[] = [];
    for (const p of near) if (!unique.some((u) => samePlace(u, p))) unique.push(p);
    return unique.filter((p, i) => p.straightM <= RADIUS_M || i < ALWAYS[kind]);
  });
  const out: Candidate[] = [];
  for (let rank = 0; out.length < MAX_CANDIDATES && byKind.some((l) => rank < l.length); rank++) {
    for (const list of byKind) if (rank < list.length && out.length < MAX_CANDIDATES) out.push(list[rank]);
  }
  return out;
}

/** A measured walk (never shorter than the straight line) or the straight line × detour. */
export function toNearby(c: Candidate, walk: Walk | null): NearbyPlace {
  const walkM = walk ? Math.max(walk.distanceM, c.straightM) : Math.round(c.straightM * DETOUR);
  const walkMin = Math.max(1, Math.round(walk ? Math.max(walk.durationS / 60, c.straightM / WALK_M_PER_MIN) : walkM / WALK_M_PER_MIN));
  return { id: c.id, name: c.name, brand: c.brand, address: c.address, lat: c.lat, lng: c.lng, walkM, walkMin, method: walk ? "rota" : "estimativa", ...(c.estimated ? { estimated: true } : {}), ...(c.kind === "academia" ? { tier: gymTier(c) } : {}) };
}

/** The nearest five of each kind by walking distance; the gym worth most in the score is never cut off. */
export function groupNearby(items: ReadonlyArray<{ kind: PlaceKind; place: NearbyPlace }>): Record<PlaceKind, NearbyPlace[]> {
  const of = (kind: PlaceKind) => items.filter((i) => i.kind === kind).map((i) => i.place).sort((a, b) => a.walkM - b.walkM);
  const top = (kind: PlaceKind) => of(kind).slice(0, PER_KIND);
  const gyms = of("academia");
  const best = gyms.reduce((b, g, i) => (gymValue(g) > gymValue(gyms[b]) ? i : b), 0);
  return { academia: best >= PER_KIND ? [...gyms.slice(0, PER_KIND - 1), gyms[best]] : gyms.slice(0, PER_KIND), supermercado: top("supermercado"), drogaria: top("drogaria"), shopping: top("shopping") };
}

/** OSRM table answer (one source) → one walk per destination; null where there is no route. */
export function parseOsrmTable(raw: unknown, destinations: number): Array<Walk | null> | null {
  const t = raw as { code?: string; distances?: unknown[][]; durations?: unknown[][] } | null;
  const ds = t?.distances?.[0];
  const ts = t?.durations?.[0];
  // The first column is the source itself.
  if (t?.code !== "Ok" || !Array.isArray(ds) || !Array.isArray(ts) || ds.length !== destinations + 1 || ts.length !== destinations + 1) return null;
  return ds.slice(1).map((d, i) => {
    const s = ts[i + 1];
    return typeof d === "number" && typeof s === "number" && d >= 0 && s >= 0 ? { distanceM: Math.round(d), durationS: Math.round(s) } : null;
  });
}
