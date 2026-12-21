import "server-only";
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { favorites, listings, priceWatches, propertyTracking } from "@/db/schema";
import { mayMarkMissing, type CollectState, type Sweep } from "@/domain/collect-state";
import { reconcileMissing, type ListingStatus } from "@/domain/lifecycle";
import { regionBairro } from "@/domain/region";
import { notificationsFor } from "../notify/events";
import { writeState } from "./collect-store";
import type { ListingEvent } from "./ingest";
import { refreshProperties } from "./properties";

type Row = { neighborhood: string | null; salePriceCents: number | null; areaM2: number | null; bedrooms: number | null; parking: number | null };

/**
 * Whether the sweep would have returned the listing: the robot leaves out what does not state the
 * area, bedrooms or parking spaces, so those absences prove nothing.
 */
export function inSweep(l: Row, f: Sweep["filters"]): boolean {
  const atLeast = (v: number | null, min: number | null) => !min || (v != null && v >= min);
  const bairro = regionBairro(l.neighborhood)?.name;
  if (!bairro || !f.bairros.includes(bairro) || l.salePriceCents == null) return false;
  if ((f.vendaMin && l.salePriceCents < f.vendaMin * 100) || (f.vendaMax && l.salePriceCents > f.vendaMax * 100)) return false;
  return atLeast(l.areaM2, f.areaMin) && atLeast(l.bedrooms, f.quartosMin) && atLeast(l.parking, f.vagasMin);
}

/** Homes the owner follows: favourites, price watches and the ones in the visits board. */
async function followedProperties(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const db = getDb();
  const rows = await Promise.all([favorites, priceWatches, propertyTracking].map((t) => db.selectDistinct({ id: t.propertyId }).from(t).where(inArray(t.propertyId, ids))));
  return new Set(rows.flat().map((r) => r.id));
}

/**
 * After a complete sweep, what it did not return is a miss. A listing also vanishes from the search
 * when its price leaves the owner's range, so a followed home is never called unavailable here: it
 * stays "fora da faixa ou removido, conferir" and the owner is told once.
 */
export async function markMissing(sourceId: number, state: CollectState, now = new Date()): Promise<{ state: CollectState; missing: number; partial: boolean }> {
  const sweep = state.sweep;
  if (!mayMarkMissing(sweep)) return { state, missing: 0, partial: false };
  const next: CollectState = { ...state, sweep: { ...sweep, marked: true } };
  const since = new Date(sweep.startedAt);
  const db = getDb();
  const rows = (
    await db
      .select({ id: listings.id, propertyId: listings.propertyId, status: listings.status, missingCount: listings.missingCount, lastSeenAt: listings.lastSeenAt, neighborhood: listings.neighborhood, salePriceCents: listings.salePriceCents, areaM2: listings.areaM2, bedrooms: listings.bedrooms, parking: listings.parking })
      .from(listings)
      .where(and(eq(listings.sourceId, sourceId), ne(listings.status, "indisponivel"), isNotNull(listings.salePriceCents)))
  ).filter((l) => inSweep(l, sweep.filters));
  const seen = new Set(rows.filter((l) => l.lastSeenAt >= since).map((l) => String(l.id)));
  const { transitions, partial } = reconcileMissing(rows.map((l) => ({ externalId: String(l.id), status: l.status as ListingStatus, missingCount: l.missingCount, lastSeenAt: l.lastSeenAt })), seen, now, true);
  const byId = new Map(rows.map((l) => [String(l.id), l]));
  const properties = [...new Set(transitions.map((t) => byId.get(t.externalId)!.propertyId).filter((p): p is number => p != null))];
  const followed = await followedProperties(properties);
  const events: ListingEvent[] = [];
  const byStatus = new Map<ListingStatus, number[]>();
  for (const t of transitions) {
    const l = byId.get(t.externalId)!;
    const keep = l.propertyId != null && followed.has(l.propertyId);
    const status = keep ? "possivelmente_indisponivel" : t.status;
    byStatus.set(status, [...(byStatus.get(status) ?? []), l.id]);
    if (keep && t.event && l.status === "ativo") events.push({ listingId: l.id, kind: "conferir" });
  }
  // Marked once per sweep: the misses and the flag are saved together.
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(7400000, ${sourceId})`);
    for (const [status, ids] of byStatus) await tx.update(listings).set({ status, missingCount: sql`${listings.missingCount} + 1`, lastCheckedAt: now }).where(inArray(listings.id, ids));
    await writeState(sourceId, next, tx);
  });
  await refreshProperties(properties);
  await notificationsFor(events);
  return { state: next, missing: transitions.length, partial };
}
