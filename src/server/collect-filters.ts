import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { settings } from "@/db/schema";
import { readCollectFilters, type CollectFilters } from "@/domain/collect-filters";
import { ensureSeeded } from "./settings";

/** Owner's collection filters (default: the purchase limits in the region of interest). */
export async function getCollectFilters(): Promise<CollectFilters> {
  await ensureSeeded();
  const [row] = await getDb().select({ f: settings.collectFilters }).from(settings).where(eq(settings.id, 1)).limit(1);
  return readCollectFilters(row?.f);
}

export async function saveCollectFilters(f: CollectFilters | null): Promise<void> {
  await ensureSeeded();
  await getDb().update(settings).set({ collectFilters: f, updatedAt: new Date() }).where(eq(settings.id, 1));
}
