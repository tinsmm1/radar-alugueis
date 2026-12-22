import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { listings, sources } from "@/db/schema";
import { draftToListing, purchaseVerdict } from "@/domain/extract-listing";
import type { NormalizedListing } from "@/domain/listing";
import { scrubContacts } from "@/domain/text";
import { applySync, extractZapItem, MAX_FAVORITES, readSyncState, stageForFolder, SYNC_BATCH, zapFolderSchema, zapItemSchema, type Excluded, type SyncState, type ZapItem } from "@/domain/zap-favorites";
import { favouritesMoved } from "../follow/notify";
import { importSource, startTracking, storeImported } from "./store";

export const batchSchema = z.object({ folder: zapFolderSchema, items: z.array(zapItemSchema).min(1).max(SYNC_BATCH) });
const ids = z.array(z.string().regex(/^\d{4,20}$/)).max(MAX_FAVORITES);
export const finishSchema = z.object({
  folder: zapFolderSchema, seen: ids, accepted: ids, complete: z.boolean(),
  excluded: z.array(z.object({ id: z.string().max(20), title: z.string().max(300), url: z.string().max(2_000), reason: z.string().max(200) })).max(MAX_FAVORITES),
  created: z.int().min(0).max(MAX_FAVORITES), updated: z.int().min(0).max(MAX_FAVORITES), details: z.int().min(0).max(MAX_FAVORITES),
});
export type BatchResult = { accepted: string[]; excluded: Excluded[]; created: number; updated: number; tracked: number };

/** Values already known survive a sync that could only read the card (page refused by the portal). */
function keepKnown(next: NormalizedListing, prev: typeof listings.$inferSelect | undefined): NormalizedListing {
  if (!prev) return next;
  const out: Record<string, unknown> = { ...next };
  for (const k of ["condoCents", "iptuCents", "iptuPeriod", "areaM2", "bedrooms", "suites", "bathrooms", "parking", "floor", "street", "number", "neighborhood", "city", "description"] as const) out[k] ??= prev[k];
  if (prev.title) out.title = prev.title;
  if (prev.type) out.type = prev.type;
  if (next.lat == null && prev.lat != null) Object.assign(out, { lat: prev.lat, lng: prev.lng, addressHidden: prev.addressHidden });
  if (prev.photos.length > next.photos.length) out.photos = prev.photos;
  if (prev.features.length > next.features.length) out.features = prev.features;
  return out as NormalizedListing;
}

const cardOf = ({ page, ...card }: ZapItem) => ({ ...Object.fromEntries(Object.entries(card).map(([k, v]) => [k, k === "url" || k === "photo" || k === "id" ? v : scrubContacts(v)])), lido: page != null });

/** Stores one batch of a favourites folder. Limits of price, size and region do not apply here. */
export async function importFavorites({ folder, items }: z.output<typeof batchSchema>): Promise<BatchResult> {
  const source = await importSource("zap-favoritos");
  const known = new Map((await getDb().select().from(listings).where(and(eq(listings.sourceId, source.id), inArray(listings.externalId, items.map((i) => i.id))))).map((r) => [r.externalId, r]));
  const accepted: NormalizedListing[] = [];
  const excluded: Excluded[] = [];
  const raws: Record<string, unknown> = {};
  for (const item of new Map(items.map((i) => [i.id, i])).values()) {
    const draft = extractZapItem(item);
    const verdict = purchaseVerdict(draft);
    const listing = verdict.ok ? draftToListing(draft, item.id, verdict.type) : null;
    if (!listing) {
      excluded.push({ id: item.id, url: item.url, title: draft.title ?? ([draft.street, draft.neighborhood].filter(Boolean).join(", ") || `Anúncio ${item.id}`), reason: verdict.ok ? "dados do anúncio fora do esperado" : verdict.reason });
      continue;
    }
    accepted.push(item.page ? listing : keepKnown(listing, known.get(item.id)));
    raws[item.id] = { pasta: folder.name, cartao: cardOf(item), andar: draft.floor };
  }
  const stored = await storeImported(source, accepted, raws, excluded.length);
  const stage = stageForFolder(folder.name);
  const tracked = await startTracking([...stored.propertyOf.values()].map((propertyId) => ({ propertyId, stage, folder: folder.name })));
  return { accepted: accepted.map((l) => l.externalId), excluded, created: stored.created, updated: stored.updated, tracked };
}

const goneIds = (s: SyncState) => new Set(Object.values(s.folders).flatMap((f) => f.removed.map((r) => r.id)));

/** Closes the sync of a folder: counts, exclusions and what left the favourites since the last one. */
export async function finishFavorites(input: z.output<typeof finishSchema>): Promise<{ removed: number }> {
  const done = await getDb().transaction(async (tx) => {
    const [row] = await tx.select({ id: sources.id, state: sources.assessment }).from(sources).where(eq(sources.key, "zap-favoritos")).for("update");
    if (!row) throw new Error("Import source missing: zap-favoritos");
    const prev = readSyncState(row.state);
    const next = applySync(prev, { ...input, at: new Date().toISOString() });
    await tx.update(sources).set({ assessment: next }).where(eq(sources.id, row.id));
    const was = goneIds(prev);
    const now = goneIds(next);
    return { removed: next.folders[input.folder.id].removed.length, left: [...now].filter((id) => !was.has(id)), back: [...was].filter((id) => !now.has(id) && input.seen.includes(id)) };
  });
  await favouritesMoved(done.left, done.back);
  return { removed: done.removed };
}
