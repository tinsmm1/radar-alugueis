import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { listings, notifications, priceHistory, properties, sources } from "@/db/schema";
import { keepListing } from "@/domain/collect-filters";
import { adKeyOf } from "@/domain/dedup";
import { daysSince, placeName, priceAt, STALE_CHECK_DAYS, type DropPayload, type PriceFollow, type PriceObservation } from "@/domain/price-follow";
import { adOf } from "../collect/same-ad";
import { bairroRegionals, getCollectFilters } from "../collect-filters";
import { followedSince } from "./ids";
import { toNormalized } from "./listing-row";

type Observations = { sale: PriceObservation[]; condo: PriceObservation[] };

/** Every price reading of the listings of these properties. */
async function observations(ids: number[]): Promise<Map<number, Observations>> {
  const out = new Map<number, Observations>();
  if (!ids.length) return out;
  const rows = await getDb().select({ pid: listings.propertyId, id: listings.id, url: listings.url, at: priceHistory.observedAt, sale: priceHistory.salePriceCents, condo: priceHistory.condoCents })
    .from(priceHistory).innerJoin(listings, eq(listings.id, priceHistory.listingId)).where(inArray(listings.propertyId, ids));
  for (const r of rows) {
    const o = out.get(r.pid!) ?? { sale: [], condo: [] };
    o.sale.push({ ad: adOf(r), at: r.at, cents: r.sale });
    o.condo.push({ ad: adOf(r), at: r.at, cents: r.condo });
    out.set(r.pid!, o);
  }
  return out;
}

/** Asking price of each property when he started following it. */
export async function startPrices(since: Map<number, Date>): Promise<Map<number, number | null>> {
  const seen = await observations([...since.keys()]);
  return new Map([...since].map(([id, at]) => [id, priceAt(seen.get(id)?.sale ?? [], at)]));
}

const isUnseen = sql<boolean>`(${notifications.createdAt} > coalesce((select s.notifications_seen_at from settings s where s.id = 1), 'epoch') and coalesce(${notifications.payload}->>'seen', '') <> 'true')`;
export const isFollowedDrop = and(eq(notifications.kind, "baixa_preco"), sql`${notifications.payload}->>'favorite' = 'true'`, sql`${notifications.payload}->>'mode' = 'compra'`, sql`${notifications.payload} ? 'oldCents'`);

/** Price line of the followed properties among `ids` (all of them when omitted). */
export async function priceFollows(ids?: number[]): Promise<Map<number, PriceFollow>> {
  const all = await followedSince();
  const since = ids ? new Map(ids.filter((i) => all.has(i)).map((i) => [i, all.get(i)!])) : all;
  const wanted = [...since.keys()];
  if (!wanted.length) return new Map();
  const db = getDb();
  const [seen, props, drops] = await Promise.all([
    observations(wanted),
    db.select({ id: properties.id, sale: properties.salePriceCents, condo: properties.condoCents, checkedAt: properties.lastSeenAt }).from(properties).where(inArray(properties.id, wanted)),
    db.select({ pid: notifications.propertyId, payload: notifications.payload, at: notifications.createdAt, unseen: isUnseen }).from(notifications).where(and(isFollowedDrop, inArray(notifications.propertyId, wanted))).orderBy(desc(notifications.createdAt)),
  ]);
  return new Map(props.map((p) => {
    const o = seen.get(p.id) ?? { sale: [], condo: [] };
    const mine = drops.filter((d) => d.pid === p.id).map((d) => ({ ...d, payload: d.payload as DropPayload }));
    const unseen = mine.filter((d) => d.unseen);
    return [p.id, {
      since: since.get(p.id)!, startCents: priceAt(o.sale, since.get(p.id)!), currentCents: p.sale, startCondoCents: priceAt(o.condo, since.get(p.id)!), condoCents: p.condo,
      lastDrop: mine[0] ? { cents: mine[0].payload.oldCents - mine[0].payload.priceCents, at: mine[0].at } : null,
      unseenDropCents: unseen.length ? unseen.reduce((sum, d) => sum + d.payload.oldCents - d.payload.priceCents, 0) : null, checkedAt: p.checkedAt,
    }];
  }));
}

export type FollowedDrop = { id: number; propertyId: number; at: Date; unseen: boolean; payload: DropPayload; title: string | null; street: string | null; neighborhood: string | null; photo: string | null; areaM2: number | null; bedrooms: number | null };

/** Latest drop notices of homes still followed, newest first (one per home). */
export async function followedDrops(limit = 30, days = 60): Promise<FollowedDrop[]> {
  const followed = [...(await followedSince()).keys()];
  if (!followed.length) return [];
  const rows = await getDb().select({ id: notifications.id, propertyId: properties.id, at: notifications.createdAt, unseen: isUnseen, payload: notifications.payload, title: properties.title, street: properties.street, neighborhood: properties.neighborhood, photo: properties.photo, areaM2: properties.areaM2, bedrooms: properties.bedrooms })
    .from(notifications).innerJoin(properties, eq(properties.id, notifications.propertyId))
    .where(and(isFollowedDrop, inArray(properties.id, followed), sql`${notifications.createdAt} > now() - make_interval(days => ${days})`)).orderBy(desc(notifications.createdAt), desc(notifications.id));
  const latest = new Map<number, FollowedDrop>();
  for (const r of rows) if (!latest.has(r.propertyId)) latest.set(r.propertyId, { ...r, payload: r.payload as DropPayload });
  return [...latest.values()].slice(0, limit);
}

export type OutsideRobot = { propertyId: number; title: string; url: string; checkedAt: Date; days: number; /** Outside the limits of the robot, so it never brings this ad. */ filtered: boolean; stale: boolean };

/** Followed ZAP ads whose price only the favourites button can check: out of the robot's filters or unseen for days. */
export async function favouritesOutsideRobot(now = new Date()): Promise<OutsideRobot[]> {
  const ids = [...(await followedSince()).keys()];
  if (!ids.length) return [];
  const [rows, filters, regionalOf] = await Promise.all([
    getDb().select({ l: listings, title: properties.title, street: properties.street, neighborhood: properties.neighborhood }).from(listings).innerJoin(properties, eq(properties.id, listings.propertyId)).innerJoin(sources, eq(sources.id, listings.sourceId))
      .where(and(inArray(listings.propertyId, ids), sql`${listings.status} <> 'indisponivel'`, sql`not ${listings.isDemo}`)),
    getCollectFilters(), bairroRegionals(),
  ]);
  const zap = Map.groupBy(rows.filter((r) => adKeyOf(r.l.url)), (r) => adOf(r.l));
  return [...zap.values()].flatMap((twins) => {
    const last = twins.reduce((a, b) => (b.l.lastSeenAt > a.l.lastSeenAt ? b : a));
    const days = daysSince(last.l.lastSeenAt, now);
    const filtered = !keepListing(toNormalized(last.l), filters, regionalOf);
    const stale = days >= STALE_CHECK_DAYS;
    return filtered || stale ? [{ propertyId: last.l.propertyId!, title: placeName(last), url: last.l.url!, checkedAt: last.l.lastSeenAt, days, filtered, stale }] : [];
  }).sort((a, b) => b.days - a.days || a.propertyId - b.propertyId);
}
