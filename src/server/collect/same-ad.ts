import "server-only";
import { and, desc, eq, ilike, inArray, isNotNull, notInArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { listings, priceHistory } from "@/db/schema";
import { adKeyOf } from "@/domain/dedup";

/**
 * The same ZAP ad can be stored twice: brought by the favourites button and by the robot. Both
 * rows belong to one property and only the latest price reading of the ad counts.
 */
type Row = typeof listings.$inferSelect;
type Ad = Pick<Row, "id" | "url">;
const RANK: Record<string, number> = { ativo: 0, possivelmente_indisponivel: 1, indisponivel: 2 };
const ZAP_ID = sql<string>`substring(${listings.url} from '([0-9]{6,})/?(?:[?#].*)?$')`;
const isZap = ilike(listings.url, "%zapimoveis.com.br/imovel/%");
const numberOf = (url: string | null) => adKeyOf(url)?.slice("zap:".length) ?? null;

export const adOf = (l: Ad): string => adKeyOf(l.url) ?? `l${l.id}`;

/** Rows of other blocks (another bairro or bedrooms) that are the same ad as one of these. */
export async function adTwins(rows: Row[]): Promise<Row[]> {
  const numbers = rows.map((r) => numberOf(r.url)).filter((x): x is string => x != null);
  if (!numbers.length) return [];
  const found = await getDb().select().from(listings).where(and(isZap, inArray(ZAP_ID, numbers), notInArray(listings.id, rows.map((r) => r.id))));
  const ads = new Set(numbers);
  return found.filter((r) => ads.has(numberOf(r.url) ?? ""));
}

async function lastReadings(ids: number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map();
  const rows = await getDb().selectDistinctOn([priceHistory.listingId], { id: priceHistory.listingId, at: priceHistory.observedAt }).from(priceHistory)
    .where(and(inArray(priceHistory.listingId, ids), isNotNull(priceHistory.salePriceCents))).orderBy(priceHistory.listingId, desc(priceHistory.observedAt));
  return new Map(rows.map((r) => [r.id, r.at.getTime()]));
}

/** One listing per ad: the best status, then the latest price reading. */
export async function latestOfEachAd(ls: Row[]): Promise<{ current: Row[]; adOf: (l: Ad) => string }> {
  const byAd = Map.groupBy(ls, adOf);
  const twins = [...byAd.values()].filter((g) => g.length > 1).flat();
  if (!twins.length) return { current: ls, adOf };
  const at = await lastReadings(twins.map((l) => l.id));
  const newest = (a: Row, b: Row) => (RANK[a.status] ?? 2) - (RANK[b.status] ?? 2) || (at.get(b.id) ?? 0) - (at.get(a.id) ?? 0) || b.id - a.id;
  return { current: [...byAd.values()].map((g) => [...g].sort(newest)[0]!), adOf };
}

/**
 * Listings just read live by `sourceId` whose own price did not change, while another source had
 * recorded a different one since: the reading goes into the history and becomes the current price.
 * Returns the listings whose property must be refreshed.
 */
export async function confirmTwins(sourceId: number, externalIds: string[], now: Date): Promise<number[]> {
  if (!externalIds.length) return [];
  const db = getDb();
  const mine = (await db.select().from(listings).where(and(eq(listings.sourceId, sourceId), inArray(listings.externalId, externalIds), isZap, isNotNull(listings.salePriceCents)))).filter((l) => numberOf(l.url));
  if (!mine.length) return [];
  const twins = await db.select({ id: listings.id, url: listings.url, cents: listings.salePriceCents }).from(listings).where(and(isZap, inArray(ZAP_ID, mine.map((l) => numberOf(l.url)!)), sql`${listings.sourceId} <> ${sourceId}`, isNotNull(listings.salePriceCents)));
  if (!twins.length) return [];
  const at = await lastReadings([...mine, ...twins].map((l) => l.id));
  const stale = mine.filter((l) => twins.some((t) => adOf(t) === adOf(l) && t.cents !== l.salePriceCents && (at.get(t.id) ?? 0) > (at.get(l.id) ?? 0)));
  if (stale.length) await db.insert(priceHistory).values(stale.map((l) => ({ listingId: l.id, rentCents: l.rentCents, condoCents: l.condoCents, iptuCents: l.iptuCents, salePriceCents: l.salePriceCents, observedAt: now })));
  return stale.map((l) => l.id);
}
