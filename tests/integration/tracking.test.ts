import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { favorites, listings, properties, propertyTracking, sources, visits } from "@/db/schema";

const session = vi.hoisted(() => ({ ok: true }));
// after() needs a request; the recompute itself is covered by places.test.ts.
vi.mock("@/server/places/recompute", () => ({ recomputeLater: () => undefined }));
vi.mock("@/auth/session", () => ({ isAuthenticated: async () => session.ok }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const actions = await import("@/server/actions/tracking");
const { toggleFavorite } = await import("@/server/actions/favorites");
const { mergeTracking } = await import("@/server/tracking/merge");
const { applyRetention } = await import("@/server/collect/retention");
const { compareItems } = await import("@/server/queries/compare");
const { agenda, agendaVisit, boardItems, huntOverview, trackingFor, untrackedFavorites } = await import("@/server/tracking/queries");
const { localInputValue } = await import("@/domain/visits");

const HOUR = 3_600_000;
const inHours = (h: number) => localInputValue(new Date(Date.now() + h * HOUR));
const form = (at: string) => ({ at, brokerName: "Ana", brokerPhone: "(31) 99999-1234" });
let sourceId = 0;
let n = 0;

async function home(over: Partial<typeof properties.$inferInsert> = {}, withListing = true): Promise<number> {
  const db = getDb();
  const [p] = await db.insert(properties).values({ title: `Apto ${++n}`, type: "apartamento", neighborhood: "Sion", street: "Rua A", number: "10", salePriceCents: 60_000_000, areaM2: 95, bedrooms: 3, parking: 2, forSale: true, listingCount: 1, ...over }).returning({ id: properties.id });
  if (withListing) await db.insert(listings).values({ sourceId, externalId: `t${n}`, propertyId: p.id, purposes: ["compra"], salePriceCents: 60_000_000, url: `https://ex.com/${n}`, street: "Rua A" });
  return p.id;
}
const stage = async (id: number) => (await trackingFor(id)).tracking?.stage ?? null;
async function ok<T>(r: Promise<{ ok: true; data: T } | { ok: false; error: string }>): Promise<T> {
  const x = await r;
  if (!x.ok) throw new Error(x.error);
  return x.data;
}

describe("purchase funnel", () => {
  beforeAll(async () => {
    const [s] = await getDb().insert(sources).values({ key: "t-funil", adapter: "planilha", name: "t" }).returning({ id: sources.id });
    sourceId = s.id;
  });
  beforeEach(() => {
    session.ok = true;
  });

  it("schedule → reschedule → cancel moves the stage and keeps the exact time", async () => {
    const id = await home();
    const { id: v } = await ok(actions.scheduleVisit(id, form("2026-12-28T22:30")));
    expect(await stage(id)).toBe("agendado");
    expect((await agendaVisit(v))!.at.toISOString()).toBe("2026-12-29T01:30:00.000Z");
    await ok(actions.rescheduleVisit(v, form("2026-12-29T09:00")));
    const [row] = await getDb().select().from(visits).where(eq(visits.id, v));
    expect(localInputValue(row.scheduledAt)).toBe("2026-12-29T09:00");
    expect(await ok(actions.cancelVisit(v))).toEqual({ stage: "quero_visitar" });
    expect(await actions.cancelVisit(v)).toEqual({ ok: false, error: "Esta visita já foi concluída ou cancelada." });
  });

  it("a finished visit stores the report, moves to visitado and rates the property", async () => {
    const id = await home();
    const { id: v } = await ok(actions.scheduleVisit(id, form(inHours(-3))));
    await ok(actions.completeVisit(v, { comment: " Gostei ", rating: 4, checklist: { items: { carregador: { status: "bom" }, sol: { note: "" } }, renovationCents: 1_500_000 } }));
    const t = await trackingFor(id);
    expect(t.tracking).toMatchObject({ stage: "visitado", rating: 4 });
    expect(t.visits[0]).toMatchObject({ status: "realizada", comment: "Gostei", checklist: { items: { carregador: { status: "bom" } }, renovationCents: 1_500_000 } });
    expect((await actions.completeVisit(v, { comment: "", rating: null, checklist: { items: {} } })).ok).toBe(false);
    expect((await compareItems([id]))[0]).toMatchObject({ ev: "viavel", stage: "visitado", rating: 4, lastVisit: { comment: "Gostei" } });
    // A second visit that is cancelled goes back to "visitado", not to "quero visitar".
    const { id: again } = await ok(actions.scheduleVisit(id, form(inHours(30))));
    expect(await ok(actions.cancelVisit(again))).toEqual({ stage: "visitado" });
  });

  it("validates stages, input and session", async () => {
    const id = await home();
    expect(await actions.setStage(id, "agendado")).toEqual({ ok: false, error: "Agende uma visita para usar esta etapa." });
    expect(await stage(id)).toBeNull(); // the failed move left nothing behind
    expect((await actions.setRating(id, 6)).ok).toBe(false);
    expect((await actions.scheduleVisit(id, form("2026-02-30T10:00"))).ok).toBe(false);
    expect((await actions.scheduleVisit(id, { ...form(inHours(5)), brokerPhone: "123" })).ok).toBe(false);
    expect(await actions.setNote(999_999, "x")).toEqual({ ok: false, error: "Imóvel não encontrado." });
    session.ok = false;
    expect((await actions.setStage(id, "proposta")).ok).toBe(false);
  });

  it("discarding keeps the reason and cancels pending visits", async () => {
    const id = await home();
    await ok(actions.scheduleVisit(id, form(inHours(48))));
    expect(await ok(actions.setStage(id, "descartado", "Barulho"))).toEqual({ cancelledVisits: 1 });
    expect((await trackingFor(id)).tracking).toMatchObject({ stage: "descartado", discardReason: "Barulho" });
    await ok(actions.setStage(id, "analise"));
    expect((await trackingFor(id)).tracking?.discardReason).toBeNull();
  });

  it("favouriting starts tracking; removing only undoes an untouched one", async () => {
    const id = await home();
    expect(await ok(toggleFavorite(id))).toEqual({ favorite: true });
    expect(await stage(id)).toBe("analise");
    await ok(toggleFavorite(id));
    expect(await stage(id)).toBeNull();
    await ok(toggleFavorite(id));
    await ok(actions.setNote(id, "Ligar para o corretor"));
    await ok(toggleFavorite(id));
    expect(await stage(id)).toBe("analise");
  });

  it("old favourites can be brought into the funnel", async () => {
    const id = await home();
    const { rows } = await getDb().execute<{ id: number }>("select id from favorite_lists order by id limit 1");
    await getDb().insert(favorites).values({ listId: rows[0].id, propertyId: id });
    expect(await untrackedFavorites()).toBe(1);
    expect(await ok(actions.trackFavorites())).toBe(1);
    expect(await untrackedFavorites()).toBe(0);
  });

  it("board, broker mark and overview read the stored places defensively", async () => {
    const summary = { nearby: { academia: [{ id: 1, name: "Smart Fit", brand: null, address: null, lat: 0, lng: 0, walkM: 300, walkMin: 4, method: "rota" }], supermercado: [], drogaria: [], shopping: [] }, score: 80, label: "excelente", approximate: false, surroundings: { distanceM: 700, name: "Vila X", score: 75 } };
    const id = await home({ placesSummary: summary, gymWalkM: 300, locationScore: 80, neighborhood: "Lourdes" });
    await ok(actions.setCondition(id, "reformado"));
    await ok(actions.scheduleVisit(id, form(inHours(26))));
    await ok(actions.scheduleVisit(id, form(inHours(2))));
    expect((await boardItems()).find((i) => i.id === id)).toMatchObject({ nearest: { academia: { name: "Smart Fit", walkM: 300, walkMin: 4, about: false }, supermercado: null, drogaria: null }, locationLabel: "excelente", surroundingsM: 700, condition: "reformado", sentToBrokerAt: null, addressHidden: false, url: `https://ex.com/${n}` });
    const next = (await boardItems()).find((i) => i.id === id)!.nextVisit!;
    expect(Math.abs(next.at.getTime() - Date.now() - 2 * HOUR)).toBeLessThan(61_000); // the earliest one
    expect(await ok(actions.confirmSentToBroker([id]))).toBe(1);
    expect((await boardItems()).find((i) => i.id === id)!.sentToBrokerAt).toBeInstanceOf(Date);
    const o = await huntOverview(new Date(Date.now() - HOUR));
    expect(o.stages.agendado).toBeGreaterThanOrEqual(1);
    expect(o.next[0].propertyId).toBe(id);
    expect(o.newCount).toBe(n);
    expect((await huntOverview(new Date(Date.now() + HOUR))).newCount).toBe(0);
    expect((await agenda()).past.length).toBeGreaterThan(0);
  });

  it("merging properties and the retention job never lose the follow-up", async () => {
    const db = getDb();
    const old = await home({}, false);
    const target = await home();
    await ok(actions.setRating(target, 3));
    await ok(actions.setNote(target, "Nota nova"));
    const { id: seen } = await ok(actions.scheduleVisit(old, form(inHours(-50))));
    await ok(actions.completeVisit(seen, { comment: "Vista", rating: null, checklist: { items: {} } }));
    await ok(actions.scheduleVisit(old, form(inHours(50))));
    await ok(actions.setCondition(old, "novo"));
    await ok(actions.setNote(old, "Nota antiga"));
    await mergeTracking(old, target);
    const t = await trackingFor(target);
    expect(t.tracking).toMatchObject({ stage: "agendado", rating: 3, condition: "novo", note: "Nota nova\n\nNota antiga" });
    expect(t.visits.map((v) => v.status)).toEqual(["agendada", "realizada"]);
    expect(await db.select().from(propertyTracking).where(eq(propertyTracking.propertyId, old))).toHaveLength(0);
    // A property that still has its own listing is another home: copied, but not emptied.
    const other = await home();
    await ok(actions.scheduleVisit(other, form(inHours(60))));
    const untracked = await home();
    await mergeTracking(other, untracked);
    expect(await stage(untracked)).toBe("agendado");
    expect((await trackingFor(other)).visits).toHaveLength(1);
    const lonely = await home({}, false);
    await ok(actions.startTracking(lonely));
    await applyRetention();
    expect(await db.select().from(properties).where(eq(properties.id, lonely))).toHaveLength(1);
    expect(await db.select().from(properties).where(eq(properties.id, old))).toHaveLength(0);
  });
});
