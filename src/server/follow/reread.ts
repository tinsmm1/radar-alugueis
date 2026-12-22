import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { listings, listingsRaw, sources } from "@/db/schema";
import { extractListing } from "@/domain/extract-listing";
import { applyReading, isDue, refusesServers, type LinkOutcome } from "@/domain/link-reread";
import { htmlToSnapshot, refusalReason } from "@/domain/page-snapshot";
import { dayKey } from "@/domain/visits";
import { logger } from "@/lib/logger";
import { settle, storeListings } from "../collect/source-run";
import { decodeText, safeFetch } from "../http";
import { followedSince } from "./ids";
import { linkReads, rememberRead } from "./link-state";
import { toNormalized } from "./listing-row";

const TIMEOUT_MS = 15_000;

/** One identified request for the ad he added. A refusal is accepted, never worked around. */
async function read(url: string): Promise<LinkOutcome> {
  try {
    const res = await safeFetch(url, { maxBytes: 6 * 1024 * 1024, timeoutMs: TIMEOUT_MS, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", allowRedirectTo: (to) => !refusesServers(to.toString()) });
    if (res.status === 404 || res.status === 410) return { kind: "sumiu" };
    const snap = htmlToSnapshot(decodeText(res.body, res.contentType), res.url);
    const cents = refusalReason(res.status, snap) ? null : extractListing(snap).salePriceCents;
    return cents == null ? { kind: "falha" } : { kind: "preco", cents };
  } catch {
    return { kind: "falha" };
  }
}

/**
 * Reads the followed links again, each at most once a day, waiting longer after every failure.
 * Portals that refuse servers are never asked. Failures stay quiet: the card shows how old the
 * last check is.
 */
export async function rereadLinks(deadline: number, now = new Date()): Promise<{ read: number; remaining: number }> {
  const db = getDb();
  const day = dayKey(now);
  const [source] = await db.select().from(sources).where(eq(sources.key, "link"));
  const followed = [...(await followedSince()).keys()];
  if (!source || !followed.length) return { read: 0, remaining: 0 };
  const [rows, reads] = await Promise.all([db.select().from(listings).where(and(eq(listings.sourceId, source.id), inArray(listings.propertyId, followed))), linkReads()]);
  const due = rows.filter((l) => l.url && !refusesServers(l.url) && isDue(reads[l.externalId], day));
  let done = 0;
  for (const l of due) {
    if (Date.now() > deadline - TIMEOUT_MS - 5_000) break;
    done++;
    const outcome = await read(l.url!);
    const r = applyReading(reads[l.externalId], outcome, l.salePriceCents, day);
    // Before storing: a failure below must not ask the site again today.
    await rememberRead(l.externalId, r.read);
    try {
      if (r.confirmed) {
        const [raw] = l.rawId == null ? [] : await db.select({ payload: listingsRaw.payload }).from(listingsRaw).where(eq(listingsRaw.id, l.rawId));
        await storeListings(source, [{ ...toNormalized(l), salePriceCents: r.price ?? l.salePriceCents }], raw ? { [l.externalId]: raw.payload } : {}, { fullSnapshot: false, now });
      } else if (r.gone && l.status !== "indisponivel") {
        await db.update(listings).set({ status: "indisponivel", lastCheckedAt: now }).where(eq(listings.id, l.id));
        await settle([l.id], [{ listingId: l.id, kind: "indisponivel" }]);
      }
    } catch (err) {
      logger.warn({ listing: l.id, msg: (err as Error).message }, "link re-read not stored");
    }
  }
  return { read: done, remaining: due.length - done };
}
