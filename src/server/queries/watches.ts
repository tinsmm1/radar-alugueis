import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { priceWatches, properties } from "@/db/schema";
import { cardColumns, type PropertyCard } from "../search";

export type Watch = { targetCents: number | null; startPriceCents: number | null; notifiedAt: Date | null; createdAt: Date };
export type WatchItem = Watch & { card: PropertyCard; currentCents: number | null };

const toWatch = (w: typeof priceWatches.$inferSelect): Watch => ({ targetCents: w.targetCents, startPriceCents: w.startPriceCents, notifiedAt: w.notifiedAt, createdAt: w.createdAt });

/** Follow-up of the asking price of one property (old rent follow-ups are ignored). */
export async function watchFor(propertyId: number): Promise<Watch | null> {
  const [row] = await getDb().select().from(priceWatches).where(and(eq(priceWatches.propertyId, propertyId), eq(priceWatches.mode, "compra"))).limit(1);
  return row ? toWatch(row) : null;
}

/** Every followed asking price with its property. */
export async function allWatches(): Promise<WatchItem[]> {
  const rows = await getDb().select({ w: priceWatches, card: cardColumns }).from(priceWatches).innerJoin(properties, eq(properties.id, priceWatches.propertyId)).where(eq(priceWatches.mode, "compra")).orderBy(desc(priceWatches.createdAt));
  return rows.map((r) => ({ ...toWatch(r.w), card: r.card as PropertyCard, currentCents: (r.card as PropertyCard).salePriceCents }));
}
