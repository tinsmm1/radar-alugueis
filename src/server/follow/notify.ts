import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { listings, notifications, properties, sources } from "@/db/schema";
import { isNewDrop, SAME_PRICE_DAYS, type AwayPayload, type DropPayload } from "@/domain/price-follow";
import type { ListingEvent } from "../collect/ingest";
import { regroup } from "../collect/properties";
import { adOf } from "../collect/same-ad";
import { followedSince } from "./ids";
import { startPrices } from "./queries";

type Before = Map<number, { cents: number | null; ads: Set<string> }>;
type Regrouped = { ids: number[]; merged: Array<[from: number, to: number]> };
type NewNotice = typeof notifications.$inferInsert;
const day = () => new Date().toISOString().slice(0, 10);

/** Asking price and ads of every followed home, taken before a collection changes them. */
export async function followedPrices(): Promise<Before> {
  const ids = [...(await followedSince()).keys()];
  if (!ids.length) return new Map();
  const db = getDb();
  const [props, ads] = await Promise.all([
    db.select({ id: properties.id, cents: properties.salePriceCents }).from(properties).where(and(inArray(properties.id, ids), eq(properties.isDemo, false))),
    db.select({ id: listings.id, url: listings.url, pid: listings.propertyId }).from(listings).where(inArray(listings.propertyId, ids)),
  ]);
  const byProperty = Map.groupBy(ads, (a) => a.pid!);
  return new Map(props.map((p) => [p.id, { cents: p.cents, ads: new Set((byProperty.get(p.id) ?? []).map(adOf)) }]));
}

const lowest = (xs: Array<number | null>) => xs.reduce<number | null>((a, b) => (a == null ? b : b == null ? a : Math.min(a, b)), null);

/**
 * Notices of followed homes after a collection: one per real price drop, whatever the preset
 * filters say, and ads that left or returned. Compares the home's price before and after, so a
 * lower price seen first by another source counts and two sources reading it count once.
 */
export async function notifyFollowed(before: Before, { ids, merged }: Regrouped, events: ListingEvent[]): Promise<number> {
  if (!before.size || !ids.length) return 0;
  const target = new Map(merged);
  const home = (id: number) => {
    let at = id;
    for (let hops = 0; target.has(at) && hops < 20; hops++) at = target.get(at)!;
    return at;
  };
  const was: Before = new Map();
  for (const [id, b] of before) {
    const to = home(id);
    const cur = was.get(to);
    was.set(to, cur ? { cents: lowest([cur.cents, b.cents]), ads: new Set([...cur.ads, ...b.ads]) } : b);
  }
  const touched = ids.filter((id) => was.has(id));
  if (!touched.length) return 0;
  const db = getDb();
  const [props, ads, past, since] = await Promise.all([
    db.select({ id: properties.id, cents: properties.salePriceCents, m2: properties.salePriceM2Cents, status: properties.status }).from(properties).where(inArray(properties.id, touched)),
    db.select({ id: listings.id, url: listings.url, pid: listings.propertyId, status: listings.status, cents: listings.salePriceCents }).from(listings).where(inArray(listings.propertyId, touched)),
    db.select({ pid: notifications.propertyId, cents: sql<string>`${notifications.payload}->>'priceCents'` }).from(notifications)
      .where(and(eq(notifications.kind, "baixa_preco"), inArray(notifications.propertyId, touched), sql`${notifications.payload}->>'mode' = 'compra'`, sql`${notifications.payload} ? 'oldCents'`, sql`${notifications.createdAt} > now() - make_interval(days => ${SAME_PRICE_DAYS})`)),
    followedSince(),
  ]);
  const returned = new Set(events.filter((e) => e.kind === "voltou").map((e) => e.listingId));
  const cheaper = new Set(events.filter((e) => e.kind === "baixa_preco").map((e) => e.listingId));
  const dropped = props.filter((p) => {
    const offers = ads.filter((a) => a.pid === p.id && a.status !== "indisponivel" && a.cents === p.cents);
    // An ad that only came back at its old price is a return, not a drop.
    const onlyBack = offers.length > 0 && offers.every((a) => returned.has(a.id) && !cheaper.has(a.id));
    return p.status !== "indisponivel" && !onlyBack && isNewDrop(was.get(p.id)!.cents, p.cents, past.filter((n) => n.pid === p.id).map((n) => Number(n.cents)));
  });
  const start = await startPrices(new Map(dropped.filter((p) => since.has(p.id)).map((p) => [p.id, since.get(p.id)!])));
  const values: NewNotice[] = dropped.map((p) => {
    const old = was.get(p.id)!;
    const known = ads.some((a) => a.pid === p.id && a.cents === p.cents && old.ads.has(adOf(a)));
    const payload: DropPayload = { favorite: true, mode: "compra", oldCents: old.cents!, priceCents: p.cents!, dropBp: Math.round(((old.cents! - p.cents!) / old.cents!) * 10_000), priceM2Cents: p.m2, startCents: start.get(p.id) ?? null, ...(known ? {} : { otherAd: true }) };
    return { kind: "baixa_preco", propertyId: p.id, dedupKey: `baixa_preco:compra:${p.id}:fav:${p.cents}:${day()}`, payload };
  });
  for (const e of events) {
    if (e.kind !== "indisponivel" && e.kind !== "voltou") continue;
    const ad = ads.find((a) => a.id === e.listingId);
    if (!ad) continue;
    const online = ads.filter((a) => a.pid === ad.pid && a.id !== ad.id && a.status === "ativo");
    // Another source still shows this very ad: it never left.
    if (online.some((a) => adOf(a) === adOf(ad))) continue;
    values.push(away(e.kind, ad.pid!, { others: new Set(online.map(adOf)).size }));
  }
  return insert(values);
}

const away = (kind: "indisponivel" | "conferir" | "voltou", propertyId: number, extra: Partial<AwayPayload>): NewNotice => ({
  kind, propertyId, dedupKey: `${kind}:${propertyId}:fav:${day()}`, payload: { favorite: true, mode: "compra", ...extra } satisfies AwayPayload,
});

async function insert(values: NewNotice[]): Promise<number> {
  if (!values.length) return 0;
  return (await getDb().insert(notifications).values(values).onConflictDoNothing().returning({ id: notifications.id })).length;
}

/** Homes whose listings were stored but whose price was never refreshed (a call cut short). */
export async function catchUpFollowed(): Promise<number> {
  const before = await followedPrices();
  if (!before.size) return 0;
  const rows = await getDb().select({ id: listings.id }).from(listings).innerJoin(properties, eq(properties.id, listings.propertyId)).where(and(inArray(properties.id, [...before.keys()]), sql`${listings.updatedAt} > ${properties.updatedAt}`));
  return rows.length ? notifyFollowed(before, await regroup(rows.map((r) => r.id)), []) : 0;
}

/**
 * ZAP ads that left the favourites folders, or returned to them. The button cannot tell whether
 * the ad went off the air or he took it out, so the notice says both; an ad another source saw in
 * the last two days is certainly online and raises nothing.
 */
export async function favouritesMoved(left: string[], back: string[]): Promise<number> {
  const all = [...left, ...back];
  if (!all.length) return 0;
  const [rows, followed] = await Promise.all([
    getDb().select({ ext: listings.externalId, pid: listings.propertyId, elsewhere: sql<boolean>`exists (select 1 from listings o where o.property_id = ${listings.propertyId} and o.source_id <> ${listings.sourceId} and o.status = 'ativo' and o.last_seen_at > now() - interval '2 days')` })
      .from(listings).innerJoin(sources, eq(sources.id, listings.sourceId)).where(and(eq(sources.key, "zap-favoritos"), inArray(listings.externalId, all))),
    followedSince(),
  ]);
  return insert(rows.filter((r) => r.pid != null && followed.has(r.pid) && !r.elsewhere).map((r) => away(left.includes(r.ext) ? "indisponivel" : "voltou", r.pid!, { reason: "favoritos" })));
}

/** Followed homes a complete sweep did not return: out of the price range or removed, to be checked. Nothing when another source saw the home in the last two days. */
export async function leftTheSweep(propertyIds: number[], sourceId: number): Promise<number> {
  if (!propertyIds.length) return 0;
  const online = await getDb().selectDistinct({ pid: listings.propertyId }).from(listings)
    .where(and(inArray(listings.propertyId, propertyIds), sql`${listings.sourceId} <> ${sourceId}`, eq(listings.status, "ativo"), sql`${listings.lastSeenAt} > now() - interval '2 days'`));
  const elsewhere = new Set(online.map((r) => r.pid));
  return insert(propertyIds.filter((id) => !elsewhere.has(id)).map((id) => away("conferir", id, {})));
}
