import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { listings, sources } from "@/db/schema";
import type { TrackStage } from "@/domain/tracking";
import { folderStage, readSyncState, type Excluded } from "@/domain/zap-favorites";

export type FolderStatus = {
  id: string; name: string; stage: TrackStage; at: Date; total: number; saved: number; created: number; updated: number; complete: boolean; details: number;
  excluded: Excluded[]; removed: Array<{ id: string; at: Date; title: string; url: string | null; propertyId: number | null }>;
};
export type ImportStatus = { lastSyncAt: Date | null; folders: FolderStatus[] };

/** Last favourites syncs, newest first, with what was left out and what left the favourites. */
export async function importStatus(): Promise<ImportStatus> {
  const db = getDb();
  const [row] = await db.select({ id: sources.id, state: sources.assessment }).from(sources).where(eq(sources.key, "zap-favoritos")).limit(1);
  const state = readSyncState(row?.state);
  const gone = Object.values(state.folders).flatMap((f) => f.removed.map((r) => r.id));
  const rows = row && gone.length ? await db.select({ ext: listings.externalId, title: listings.title, url: listings.url, propertyId: listings.propertyId }).from(listings).where(and(eq(listings.sourceId, row.id), inArray(listings.externalId, gone))) : [];
  const byId = new Map(rows.map((r) => [r.ext, r]));
  const folders = Object.entries(state.folders)
    .map(([id, f]) => ({
      id, name: f.name, stage: folderStage(state, { id, name: f.name }), at: new Date(f.at), total: f.total, saved: f.ids.length, created: f.created, updated: f.updated, complete: f.complete, details: f.details, excluded: f.excluded,
      removed: f.removed.map((r) => ({ id: r.id, at: new Date(r.at), title: byId.get(r.id)?.title ?? `Anúncio ${r.id}`, url: byId.get(r.id)?.url ?? null, propertyId: byId.get(r.id)?.propertyId ?? null })),
    }))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  return { lastSyncAt: folders[0]?.at ?? null, folders };
}
