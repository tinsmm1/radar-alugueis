import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { propertyTracking, visits } from "@/db/schema";
import { mergeFollowUp } from "@/domain/tracking-merge";

/**
 * Two properties turned out to be the same home: the funnel follows the listings. Rules in
 * mergeFollowUp (both notes kept, more advanced stage, the survivor's own answers first). While
 * the old property still has listings of its own it is another home and keeps its row and visits.
 */
export async function mergeTracking(old: number, target: number): Promise<void> {
  if (old === target) return;
  await getDb().transaction(async (tx) => {
    const rows = await tx.select().from(propertyTracking).where(inArray(propertyTracking.propertyId, [old, target])).orderBy(propertyTracking.propertyId).for("update");
    const theirs = rows.find((r) => r.propertyId === old);
    const mine = rows.find((r) => r.propertyId === target);
    if (theirs) {
      const merged = {
        ...(mine ? mergeFollowUp(mine, theirs) : mergeFollowUp(theirs, theirs)),
        // INTEGRATION (floor): once property_tracking.floor exists, uncomment the next line.
        // floor: mine?.floor ?? theirs.floor,
      };
      await tx.insert(propertyTracking).values({ ...merged, propertyId: target }).onConflictDoUpdate({ target: propertyTracking.propertyId, set: merged });
    }
    const { rows: left } = await tx.execute(sql`select 1 from listings where property_id = ${old} limit 1`);
    if (left.length) return;
    await tx.update(visits).set({ propertyId: target }).where(eq(visits.propertyId, old));
    await tx.delete(propertyTracking).where(eq(propertyTracking.propertyId, old));
  });
}
