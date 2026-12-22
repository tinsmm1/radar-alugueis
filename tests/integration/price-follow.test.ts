import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { listings, notifications, properties, propertyTracking, savedSearches, sources } from "@/db/schema";
import { firstRead } from "@/domain/link-reread";
import { EMPTY_LISTING, type NormalizedListing } from "@/domain/listing";
import type { DropPayload } from "@/domain/price-follow";
import { zapItemSchema } from "@/domain/zap-favorites";

const safeFetch = vi.fn();
vi.mock("@/server/http", async (orig) => ({ ...(await orig<typeof import("@/server/http")>()), safeFetch }));
const { ensureSeeded } = await import("@/server/settings");
const { saveCollectFilters } = await import("@/server/collect-filters");
const { importFavorites, finishFavorites } = await import("@/server/import/favorites");
const { confirmedSchema, saveLink } = await import("@/server/import/link");
const { storeListings } = await import("@/server/collect/source-run");
const { catchUpFollowed } = await import("@/server/follow/notify");
const { favouritesOutsideRobot, followedDrops, priceFollows } = await import("@/server/follow/queries");
const { rememberRead } = await import("@/server/follow/link-state");
const { rereadLinks } = await import("@/server/follow/reread");
const { unreadCount } = await import("@/server/notify/events");
const { notificationViews } = await import("@/server/queries/personal");
const { DEFAULT_COLLECT_FILTERS } = await import("@/domain/collect-filters");

const folder = { id: "pasta-casa", name: "Casa" };
const url = (id: string) => `https://www.zapimoveis.com.br/imovel/imovel-id-${id}/`;
const sync = (id: string, price: string, bairro = "Buritis", bedrooms = "3") =>
  importFavorites({ folder, items: [zapItemSchema.parse({ id, url: url(id), tag: "Comprar", price, area: "100 m²", bedrooms, parking: "2", location: `${bairro}, Belo Horizonte`, street: `Rua ${id}` })] });
const pid = async (ext: string) => (await getDb().select({ p: listings.propertyId }).from(listings).where(eq(listings.externalId, ext)))[0]!.p!;
const notes = async (id: number, kind = "baixa_preco") => (await getDb().select().from(notifications).where(and(eq(notifications.propertyId, id), eq(notifications.kind, kind))).orderBy(notifications.id)).map((n) => n.payload as DropPayload & { reason?: string });
const robotSource = async () => {
  await getDb().insert(sources).values({ key: "robo", adapter: "apify", name: "Robô", status: "ativa" }).onConflictDoNothing();
  return (await getDb().select().from(sources).where(eq(sources.key, "robo")))[0]!;
};
const robot = async (id: string, salePriceCents: number, over: Partial<NormalizedListing> = {}) =>
  storeListings(await robotSource(), [{ ...EMPTY_LISTING, externalId: id, url: url(id), purposes: ["compra"], salePriceCents, areaM2: 100, bedrooms: 3, neighborhood: "Buritis", type: "apartamento", ...over }], {}, { fullSnapshot: false });

describe("price of followed homes", () => {
  beforeAll(async () => {
    await ensureSeeded();
    await saveCollectFilters({ ...DEFAULT_COLLECT_FILTERS, vendaMin: 450_000, vendaMax: 700_000 });
    // A saved search matching everything must not add a second notice for a followed home.
    await getDb().insert(savedSearches).values({ name: "Tudo", query: "modo=compra" });
  });

  it("one notice per drop, none for the same price, another if it falls further, even below the minimum", async () => {
    await sync("7000000001", "R$ 700.000 Cond. R$ 800");
    const id = await pid("7000000001");
    expect(await notes(id)).toEqual([]);
    await sync("7000000001", "R$ 680.000 Cond. R$ 800");
    expect(await notes(id)).toMatchObject([{ oldCents: 70_000_000, priceCents: 68_000_000, startCents: 70_000_000, priceM2Cents: 680_000, dropBp: 286 }]);
    await sync("7000000001", "R$ 680.000 Cond. R$ 900");
    await sync("7000000001", "R$ 700.000 Cond. R$ 900");
    await sync("7000000001", "R$ 680.000 Cond. R$ 900");
    expect(await notes(id)).toHaveLength(1);
    await sync("7000000001", "R$ 430.000 Cond. R$ 900");
    expect((await notes(id)).map((n) => n.priceCents)).toEqual([68_000_000, 43_000_000]);
    expect((await priceFollows([id])).get(id)).toMatchObject({ startCents: 70_000_000, currentCents: 43_000_000, startCondoCents: 80_000, condoCents: 90_000, unseenDropCents: 27_000_000 });
    expect((await favouritesOutsideRobot()).find((f) => f.propertyId === id)).toMatchObject({ filtered: true, stale: false, days: 0 });
  });

  it("first import at a lower price than the robot's is not a drop; discarded homes stay quiet", async () => {
    await robot("7000000002", 60_000_000, { street: "Rua 7000000002" });
    await sync("7000000002", "R$ 590.000");
    const id = await pid("7000000002");
    expect(await notes(id)).toEqual([]);
    expect((await priceFollows([id])).get(id)).toMatchObject({ startCents: 59_000_000, currentCents: 59_000_000 });
    await getDb().update(propertyTracking).set({ stage: "descartado" }).where(eq(propertyTracking.propertyId, id));
    await sync("7000000002", "R$ 500.000");
    // Only the saved search speaks of it, as for any home.
    expect((await notes(id)).filter((n) => n.favorite)).toEqual([]);
  });

  it("robot and favourites reading the same ad: one home and one notice, whoever sees it first", async () => {
    await sync("7000000003", "R$ 650.000", "Sion");
    const id = await pid("7000000003");
    // The robot meets the ad for the first time, already cheaper and with another bairro and bedrooms.
    await robot("7000000003", 62_000_000, { neighborhood: "Carmo", bedrooms: 4 });
    const rows = await getDb().select({ p: listings.propertyId }).from(listings).where(eq(listings.externalId, "7000000003"));
    expect(rows.map((r) => r.p)).toEqual([id, id]);
    expect(await notes(id)).toMatchObject([{ oldCents: 65_000_000, priceCents: 62_000_000 }]);
    expect((await notes(id))[0]).not.toHaveProperty("otherAd");
    await sync("7000000003", "R$ 620.000", "Sion");
    expect(await notes(id)).toHaveLength(1);
    // The ad gets dearer in the button's reading: the robot's older price no longer counts.
    await sync("7000000003", "R$ 640.000", "Sion");
    const [p] = await getDb().select().from(properties).where(eq(properties.id, id));
    expect(p.salePriceCents).toBe(64_000_000);
    await robot("7000000003", 61_000_000, { neighborhood: "Carmo", bedrooms: 4 });
    // An unchanged live reading settles a difference with the robot.
    await sync("7000000003", "R$ 640.000", "Sion");
    expect((await getDb().select().from(properties).where(eq(properties.id, id)))[0].salePriceCents).toBe(64_000_000);
    expect((await notes(id)).map((n) => n.priceCents)).toEqual([62_000_000, 61_000_000]);
  });

  it("a collection cut short before refreshing the home is caught up", async () => {
    await sync("7000000004", "R$ 600.000", "Prado");
    const id = await pid("7000000004");
    await getDb().update(listings).set({ salePriceCents: 58_000_000, updatedAt: new Date(Date.now() + 1000) }).where(eq(listings.propertyId, id));
    expect(await catchUpFollowed()).toBe(1);
    expect(await notes(id)).toMatchObject([{ priceCents: 58_000_000 }]);
  });

  it("leaving and returning to the favourites is told without calling it a sale", async () => {
    await sync("7000000005", "R$ 600.000", "Gutierrez");
    const id = await pid("7000000005");
    const finish = (seen: string[]) => finishFavorites({ folder, seen, accepted: seen, excluded: [], created: 0, updated: 0, details: 0, complete: true });
    await finish(["7000000005"]);
    await finish(["7000000001"]);
    expect(await notes(id, "indisponivel")).toMatchObject([{ reason: "favoritos" }]);
    await finish(["7000000001"]);
    expect(await notes(id, "indisponivel")).toHaveLength(1);
    await finish(["7000000001", "7000000005"]);
    expect(await notes(id, "voltou")).toMatchObject([{ reason: "favoritos" }]);
  });

  it("asks for the button after three days, and seen drops leave the bell", async () => {
    const id = await pid("7000000004");
    await getDb().update(listings).set({ lastSeenAt: sql`now() - interval '4 days'` }).where(eq(listings.propertyId, id));
    expect((await favouritesOutsideRobot()).find((f) => f.propertyId === id)).toMatchObject({ stale: true, filtered: false, days: 4 });
    const drops = await followedDrops();
    expect(drops.every((d) => d.unseen)).toBe(true);
    expect((await notificationViews(100, true)).every((n) => n.kind === "baixa_preco" && n.unread)).toBe(true);
    expect((await notificationViews(100)).some((n) => n.payload?.favorite && n.kind === "baixa_preco")).toBe(false);
    const before = await unreadCount();
    await getDb().update(notifications).set({ payload: sql`${notifications.payload} || '{"seen": true}'::jsonb` }).where(eq(notifications.id, drops[0].id));
    expect(await unreadCount()).toBe(before - 1);
    expect((await followedDrops()).filter((d) => !d.unseen)).toHaveLength(1);
  });

  it("re-reads added links once a day, quietly, and tells when the page is gone", async () => {
    const base = { url: "https://imobiliaria.com.br/imovel/1", title: "Apto", description: null, type: "apartamento" as const, salePriceCents: 60_000_000, condoCents: null, iptuCents: null, iptuPeriod: null, areaM2: 90, bedrooms: 3, suites: null, bathrooms: null, parking: 2, floor: 4, features: [], photos: [], street: "Rua Link", number: "9", neighborhood: "Estoril", city: "Belo Horizonte", lat: null, lng: null, approximate: false, readPriceCents: 60_000_000 };
    const { propertyId } = await saveLink(confirmedSchema.parse(base));
    const id = propertyId!;
    await saveLink(confirmedSchema.parse({ ...base, url: "https://www.vivareal.com.br/imovel/1", street: "Rua Outra", neighborhood: "Lourdes" }));
    const page = (price: number) => ({ url: base.url, status: 200, contentType: "text/html", body: Buffer.from(`<title>Apto</title><script type="application/ld+json">${JSON.stringify({ "@type": "Apartment", name: "Apto", offers: { "@type": "Offer", price, priceCurrency: "BRL" } })}</script><p>${"Apartamento à venda. ".repeat(20)}</p>`) });
    const day = (n: number) => new Date(Date.now() + n * 86_400_000);
    const run = (n: number) => rereadLinks(Date.now() + 60_000, day(n));
    expect(await run(0)).toEqual({ read: 0, remaining: 0 });
    safeFetch.mockResolvedValueOnce(page(570_000));
    expect(await run(1)).toEqual({ read: 1, remaining: 0 });
    expect(await run(1)).toEqual({ read: 0, remaining: 0 });
    expect(safeFetch).toHaveBeenCalledTimes(1);
    expect(await notes(id)).toMatchObject([{ oldCents: 60_000_000, priceCents: 57_000_000 }]);
    safeFetch.mockRejectedValueOnce(new Error("refused"));
    await run(2);
    expect(await run(3)).toEqual({ read: 0, remaining: 0 });
    const ext = (await getDb().select().from(listings).where(eq(listings.propertyId, id)))[0].externalId;
    await rememberRead(ext, firstRead("2020-01-01", 57_000_000));
    safeFetch.mockResolvedValue({ url: base.url, status: 404, contentType: "text/html", body: Buffer.from("") });
    await run(5);
    expect(await notes(id, "indisponivel")).toHaveLength(0);
    await run(6);
    expect(await notes(id, "indisponivel")).toHaveLength(1);
    expect((await getDb().select().from(properties).where(eq(properties.id, id)))[0].status).toBe("indisponivel");
  });
});
