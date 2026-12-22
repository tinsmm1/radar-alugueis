import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { listings, properties, propertyTracking, sourceRuns, sources } from "@/db/schema";
import { normalizeText } from "@/domain/text";
import type { NormalizedListing } from "@/domain/listing";
import { STAGES, type TrackStage } from "@/domain/tracking";
import { storeListings } from "../collect/source-run";
import type { SourceRow } from "../sources/registry";

export type ImportSource = "zap-favoritos" | "link";

export async function importSource(key: ImportSource): Promise<SourceRow> {
  const [s] = await getDb().select().from(sources).where(eq(sources.key, key)).limit(1);
  if (!s) throw new Error(`Import source missing: ${key}`);
  return s;
}

/** Stores imported listings (partial snapshot: nothing is marked as missing), and says which property each became. */
export async function storeImported(source: SourceRow, items: NormalizedListing[], raws: Record<string, unknown>, skipped = 0): Promise<{ created: number; updated: number; propertyOf: Map<string, number> }> {
  const started = Date.now();
  if (!items.length) return { created: 0, updated: 0, propertyOf: new Map() };
  const s = await storeListings(source, items, raws, { fullSnapshot: false });
  const db = getDb();
  await db.insert(sourceRuns).values({ runId: null, sourceId: source.id, status: "ok", fetched: s.fetched, created: s.created, updated: s.updated, priceChanges: s.priceChanges, duplicates: s.duplicates, skipped, durationMs: Date.now() - started });
  const rows = await db.select({ ext: listings.externalId, propertyId: listings.propertyId, city: listings.city }).from(listings).where(and(eq(listings.sourceId, source.id), inArray(listings.externalId, items.map((i) => i.externalId))));
  // The geocoder only knows Belo Horizonte: a home of another city without coordinates stays
  // without location instead of landing on a street of the same name.
  const abroad = rows.filter((r) => r.propertyId != null && r.city && normalizeText(r.city) !== "belo horizonte").map((r) => r.propertyId!);
  if (abroad.length) await db.update(properties).set({ geoTriedAt: new Date("2100-01-01T00:00:00Z") }).where(and(inArray(properties.id, abroad), isNull(properties.geom)));
  return { created: s.created, updated: s.updated, propertyOf: new Map(rows.filter((r) => r.propertyId != null).map((r) => [r.ext, r.propertyId!])) };
}

/** Starts following properties. One already followed keeps its stage, rating, note and folder. */
export async function startTracking(items: Array<{ propertyId: number; stage: TrackStage; folder: string | null }>): Promise<number> {
  // Two ads of the same home in one batch: the more advanced stage counts.
  const best = new Map<number, (typeof items)[number]>();
  for (const i of items) {
    const cur = best.get(i.propertyId);
    if (!cur || STAGES.indexOf(i.stage) > STAGES.indexOf(cur.stage)) best.set(i.propertyId, i);
  }
  if (!best.size) return 0;
  // Same clock as the price history, so the price just stored is the starting one.
  const now = new Date();
  const rows = await getDb().insert(propertyTracking).values([...best.values()].map((i) => ({ ...i, createdAt: now }))).onConflictDoNothing({ target: propertyTracking.propertyId }).returning({ id: propertyTracking.propertyId });
  return rows.length;
}
