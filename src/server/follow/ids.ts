import "server-only";
import { inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { listings } from "@/db/schema";
import { adKeyOf } from "@/domain/dedup";

/**
 * Homes the owner follows and since when: everything in the funnel (ZAP favourites, added links)
 * not discarded, hearts and price targets. A discarded home only counts with its own price target.
 */
export async function followedSince(): Promise<Map<number, Date>> {
  const { rows } = await getDb().execute<{ id: number; since: string | Date }>(sql`
    select id, min(since) as since from (
      select property_id as id, created_at as since from property_tracking where stage <> 'descartado'
      union all
      select f.property_id, f.created_at from favorites f where not exists (select 1 from property_tracking t where t.property_id = f.property_id and t.stage = 'descartado')
      union all
      select property_id, created_at from price_watches
    ) x group by id`);
  return new Map(rows.map((r) => [r.id, new Date(r.since)]));
}

/** Portal ids of the followed ads ("zap:123"), which no collection filter may drop. */
export async function followedAds(): Promise<Set<string>> {
  const ids = [...(await followedSince()).keys()];
  if (!ids.length) return new Set();
  const rows = await getDb().select({ url: listings.url }).from(listings).where(inArray(listings.propertyId, ids));
  return new Set(rows.map((r) => adKeyOf(r.url)).filter((x): x is string => x != null));
}
