import "server-only";
import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { inPreset, onSale } from "../search";
import { properties, propertyTracking, visits } from "@/db/schema";
import type { BoardItem } from "@/domain/board";
import { TYPE_LABEL, type PropertyType } from "@/domain/listing";
import { placesOf, surroundingsOf } from "@/domain/places-extras";
import { STAGES, isCondition, isStage, parseChecklist, type Checklist, type Condition, type TrackStage, type VisitStatus } from "@/domain/tracking";
import { priceFollows } from "../follow/queries";
import { isOverdue, type PlaceRef } from "@/domain/visits";

const p = properties;

/** "properties"."id" is written qualified on purpose (see cardColumns in ../search). */
export const listingUrl = sql<string | null>`(select l.url from listings l where l.property_id = "properties"."id" and l.url is not null
  order by (l.status = 'ativo') desc, ('compra' = any(l.purposes)) desc, l.sale_price_cents asc nulls last, l.id limit 1)`;
/** True when every listing that knows the street asked not to show it. */
const addressHidden = sql<boolean>`(exists (select 1 from listings l where l.property_id = "properties"."id" and l.address_hidden)
  and not exists (select 1 from listings l where l.property_id = "properties"."id" and l.street is not null and not l.address_hidden))`;

const placeColumns = { street: p.street, number: p.number, neighborhood: p.neighborhood, lat: p.lat, lng: p.lng, geoPrecision: p.geoPrecision, addressHidden };

export const propertyTitle = (r: { title: string | null; type: string | null }): string =>
  r.title?.replace(/^\[DEMONSTRAÇÃO\]\s*/, "") || TYPE_LABEL[r.type as PropertyType] || "Imóvel";

const stageOf = (v: string): TrackStage => (isStage(v) ? v : "analise");
const conditionOf = (v: string | null): Condition | null => (isCondition(v) ? v : null);

/** Every followed property, for the board (filtering and sorting happen on the client). */
export async function boardItems(): Promise<BoardItem[]> {
  const db = getDb();
  const [rows, next, follows] = await Promise.all([
    db
      .select({
        ...placeColumns, id: p.id, title: p.title, type: p.type, photo: p.photo, regional: p.regional, salePriceCents: p.salePriceCents, salePriceM2Cents: p.salePriceM2Cents,
        areaM2: p.areaM2, bedrooms: p.bedrooms, parking: p.parking, status: p.status, isDemo: p.isDemo, gymWalkM: p.gymWalkM, locationScore: p.locationScore, evalScore: p.saleEvalScore, placesSummary: p.placesSummary,
        url: listingUrl, t: propertyTracking,
      })
      .from(propertyTracking)
      .innerJoin(p, eq(p.id, propertyTracking.propertyId)),
    db.select({ id: visits.id, propertyId: visits.propertyId, at: visits.scheduledAt }).from(visits).where(eq(visits.status, "agendada")).orderBy(desc(visits.scheduledAt)),
    priceFollows(),
  ]);
  // Latest first, so the earliest pending visit is the one left in the map.
  const nextOf = new Map(next.map((v) => [v.propertyId, { id: v.id, at: v.at }]));
  return rows.map(({ t, type, placesSummary, ...r }) => {
    const places = placesOf(placesSummary);
    return {
      ...r, title: propertyTitle({ title: r.title, type }), stage: stageOf(t.stage), rating: t.rating, condition: conditionOf(t.condition), note: t.note, discardReason: t.discardReason,
      sentToBrokerAt: t.sentToBrokerAt, updatedAt: t.updatedAt, gymName: places?.nearby.academia?.[0]?.name ?? null, locationLabel: places?.label ?? null,
      approximate: places?.approximate ?? false, surroundingsM: surroundingsOf(placesSummary)?.distanceM ?? null, nextVisit: nextOf.get(r.id) ?? null, follow: follows.get(r.id) ?? null,
    };
  });
}

/** Favourites that are not in the funnel yet (saved before it existed). */
export async function untrackedFavorites(): Promise<number> {
  const { rows } = await getDb().execute<{ n: number }>(sql`select count(distinct f.property_id)::int as n from favorites f where not exists (select 1 from property_tracking t where t.property_id = f.property_id)`);
  return rows[0]?.n ?? 0;
}

export type VisitView = { id: number; propertyId: number; at: Date; status: VisitStatus; brokerName: string | null; brokerPhone: string | null; comment: string | null; rating: number | null; checklist: Checklist | null };
const toVisit = (v: typeof visits.$inferSelect): VisitView => ({
  id: v.id, propertyId: v.propertyId, at: v.scheduledAt, status: v.status as VisitStatus, brokerName: v.brokerName, brokerPhone: v.brokerPhone, comment: v.comment, rating: v.rating, checklist: parseChecklist(v.checklist),
});

export type TrackingView = { stage: TrackStage; rating: number | null; condition: Condition | null; floor: number | null; note: string | null; discardReason: string | null; sentToBrokerAt: Date | null };
export type PropertyTrackingView = { tracking: TrackingView | null; visits: VisitView[]; now: Date };

/** Follow-up of one property for its page: `tracking` is null while it is not followed. */
export async function trackingFor(propertyId: number): Promise<PropertyTrackingView> {
  const db = getDb();
  const [[t], vs] = await Promise.all([
    db.select().from(propertyTracking).where(eq(propertyTracking.propertyId, propertyId)),
    db.select().from(visits).where(eq(visits.propertyId, propertyId)).orderBy(desc(visits.scheduledAt)),
  ]);
  return {
    tracking: t ? { stage: stageOf(t.stage), rating: t.rating, condition: conditionOf(t.condition), floor: t.floor, note: t.note, discardReason: t.discardReason, sentToBrokerAt: t.sentToBrokerAt } : null,
    visits: vs.map(toVisit),
    now: new Date(),
  };
}

/** Follow-up of several properties at once (comparison): latest finished visit first. */
export async function trackingOf(ids: number[]): Promise<Map<number, { tracking: TrackingView | null; done: VisitView[] }>> {
  const db = getDb();
  const [ts, vs] = await Promise.all([
    db.select().from(propertyTracking).where(inArray(propertyTracking.propertyId, ids)),
    db.select().from(visits).where(inArray(visits.propertyId, ids)).orderBy(desc(visits.scheduledAt)),
  ]);
  const byId = new Map(ts.map((t) => [t.propertyId, t]));
  return new Map(ids.map((id) => {
    const t = byId.get(id);
    return [id, {
      tracking: t ? { stage: stageOf(t.stage), rating: t.rating, condition: conditionOf(t.condition), floor: t.floor, note: t.note, discardReason: t.discardReason, sentToBrokerAt: t.sentToBrokerAt } : null,
      done: vs.filter((v) => v.propertyId === id && v.status === "realizada").map(toVisit),
    }];
  }));
}

export type AgendaVisit = VisitView & { title: string; photo: string | null; salePriceCents: number | null; url: string | null; isDemo: boolean; place: PlaceRef };

const agendaColumns = { v: visits, ...placeColumns, title: p.title, type: p.type, photo: p.photo, salePriceCents: p.salePriceCents, url: listingUrl, isDemo: p.isDemo };
type AgendaRow = PlaceRef & { v: typeof visits.$inferSelect; title: string | null; type: string | null; photo: string | null; salePriceCents: number | null; url: string | null; isDemo: boolean };
const toAgenda = (r: AgendaRow): AgendaVisit => ({
  ...toVisit(r.v), title: propertyTitle(r), photo: r.photo, salePriceCents: r.salePriceCents, url: r.url, isDemo: r.isDemo,
  place: { street: r.street, number: r.number, neighborhood: r.neighborhood, lat: r.lat, lng: r.lng, geoPrecision: r.geoPrecision, addressHidden: r.addressHidden },
});

/** Pending visits in time order, then the last finished ones. */
export async function agenda(pastLimit = 60): Promise<{ pending: AgendaVisit[]; past: AgendaVisit[]; now: Date }> {
  const db = getDb();
  const [pending, past] = await Promise.all([
    db.select(agendaColumns).from(visits).innerJoin(p, eq(p.id, visits.propertyId)).where(eq(visits.status, "agendada")).orderBy(asc(visits.scheduledAt), asc(visits.id)),
    db.select(agendaColumns).from(visits).innerJoin(p, eq(p.id, visits.propertyId)).where(eq(visits.status, "realizada")).orderBy(desc(visits.scheduledAt)).limit(pastLimit),
  ]);
  return { pending: pending.map(toAgenda), past: past.map(toAgenda), now: new Date() };
}

export async function agendaVisit(id: number): Promise<AgendaVisit | null> {
  const [r] = await getDb().select(agendaColumns).from(visits).innerJoin(p, eq(p.id, visits.propertyId)).where(eq(visits.id, id));
  return r ? toAgenda(r) : null;
}

export type HuntOverview = { stages: Record<TrackStage, number>; total: number; next: AgendaVisit[]; overdue: number; newCount: number; since: Date | null; now: Date };

/** Home page overview. Without a previous access, "new" means the last 24 hours. */
export async function huntOverview(since: Date | null): Promise<HuntOverview> {
  const from = since ?? new Date(Date.now() - 86_400_000);
  const [counts, { pending, now }, fresh] = await Promise.all([
    getDb().select({ stage: propertyTracking.stage, n: sql<number>`count(*)::int` }).from(propertyTracking).groupBy(propertyTracking.stage),
    agenda(1),
    getDb().select({ n: sql<number>`count(*)::int` }).from(p).where(sql`${onSale} and ${inPreset} and ${p.listingCount} > 0 and ${p.status} = 'ativo' and not ${p.isDemo} and ${p.inRegion} is distinct from false and ${p.firstSeenAt} > ${from}`),
  ]);
  const stages = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<TrackStage, number>;
  for (const c of counts) stages[stageOf(c.stage)] += c.n;
  const overdue = pending.filter((v) => isOverdue(v.at, now));
  return { stages, total: Object.values(stages).reduce((a, b) => a + b, 0), next: pending.filter((v) => !isOverdue(v.at, now)).slice(0, 3), overdue: overdue.length, newCount: fresh[0]?.n ?? 0, since, now };
}
