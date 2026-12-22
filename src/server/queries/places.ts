import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { places } from "@/db/schema";
import type { PlaceKind } from "@/domain/places";
import { escapeLike, normalizeText } from "@/domain/text";

export { vilaAreas } from "../places/around";

const LIMIT = 300;
const columns = { id: places.id, name: places.name, brand: places.brand, address: places.address, neighborhood: places.neighborhood, lat: places.lat, lng: places.lng, source: places.source, ref: places.ref, hidden: places.hidden };

/** Places of one kind for the admin page (hidden last), with the visible count of every kind. */
export async function listPlaces(kind: PlaceKind, q: string) {
  const db = getDb();
  const term = normalizeText(q);
  const text = sql`regexp_replace(lower(unaccent(concat_ws(' ', ${places.name}, ${places.brand}, ${places.neighborhood}, ${places.address}))), '[^a-z0-9]+', ' ', 'g')`;
  const [rows, counts] = await Promise.all([
    db.select(columns).from(places).where(and(eq(places.kind, kind), term ? sql`${text} like ${`%${escapeLike(term)}%`}` : undefined)).orderBy(asc(places.hidden), asc(places.name), asc(places.id)).limit(LIMIT + 1),
    db.select({ kind: places.kind, n: sql<number>`count(*) filter (where not ${places.hidden})::int` }).from(places).groupBy(places.kind),
  ]);
  return { rows: rows.slice(0, LIMIT), counts: Object.fromEntries(counts.map((c) => [c.kind, c.n])) as Record<string, number>, truncated: rows.length > LIMIT };
}
