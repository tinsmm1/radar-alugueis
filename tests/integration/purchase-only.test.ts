import { readFileSync } from "node:fs";
import { eq, inArray, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { favoriteLists, favorites, listings, notifications, priceHistory, priceWatches, properties, propertyTracking, savedSearches, settings, sources, visits } from "@/db/schema";
import { filterFromParams, filterSchema } from "@/domain/filters";

vi.mock("@/server/http", async (orig) => ({ ...(await orig<typeof import("@/server/http")>()), safeFetch: vi.fn() }));
const http = await import("@/server/http");
const { ensureSeeded } = await import("@/server/settings");
const { ADAPTERS, SkipSource } = await import("@/server/sources/registry");
const { startDailyApifyRun } = await import("@/server/sources/apify-client");
const { searchProperties } = await import("@/server/search");
const { newInRegion, worthTwoBedrooms } = await import("@/server/queries/home");
const { unreadCount } = await import("@/server/notify/events");

type Row = Partial<typeof listings.$inferInsert> & { prop?: Partial<typeof properties.$inferInsert> };

describe("migration to purchase only", () => {
  const statements = readFileSync(new URL("../../drizzle/0010_somente_compra.sql", import.meta.url), "utf8").split("--> statement-breakpoint");
  const migrate = () =>
    getDb().transaction(async (tx) => {
      for (const s of statements) await tx.execute(sql.raw(s));
    });
  const ids: Record<string, number> = {};
  let sourceId = 0;

  /** A property as the rent-and-buy version stored it. */
  async function old(name: string, ...ls: Row[]) {
    const db = getDb();
    const rent = ls.some((l) => l.purposes?.includes("aluguel"));
    const sale = ls.find((l) => l.salePriceCents != null);
    const [p] = await db
      .insert(properties)
      .values({ title: name, type: ls[0].type, neighborhood: "Sion", neighborhoodKey: "sion", bedrooms: 3, parking: 2, forRent: rent, forSale: Boolean(sale), rentCents: rent ? 300_000 : null, totalCents: rent ? 350_000 : null, salePriceCents: sale?.salePriceCents ?? null, listingCount: ls.length, sourceKeys: ["antiga"], ...ls[0].prop })
      .returning({ id: properties.id });
    ids[name] = p.id;
    for (const [i, row_] of ls.entries()) {
      const { prop, ...l } = row_;
      void prop;
      const [row] = await db.insert(listings).values({ sourceId, externalId: `${name}-${i}`, propertyId: p.id, title: name, rentCents: l.purposes?.includes("aluguel") ? 300_000 : null, ...l }).returning({ id: listings.id });
      await db.insert(priceHistory).values({ listingId: row.id, rentCents: 300_000 });
    }
  }

  beforeAll(async () => {
    const db = getDb();
    await ensureSeeded();
    sourceId = (await db.insert(sources).values({ key: "antiga", adapter: "apify", name: "Antiga", status: "pausada" }).returning())[0].id;
    const S = 50_000_000;
    await old("apto-venda", { type: "apartamento", purposes: ["compra"], salePriceCents: S });
    await old("apto-aluguel", { type: "apartamento", purposes: ["aluguel"] });
    await old("casa-venda", { type: "casa", purposes: ["compra"], salePriceCents: S });
    await old("ambos-um", { type: "apartamento", purposes: ["aluguel", "compra"], salePriceCents: S });
    await old("ambos-dois", { type: "apartamento", purposes: ["aluguel"], title: "Apartamento para alugar", condoCents: 90_000 }, { type: "apartamento", purposes: ["compra"], salePriceCents: S, title: "Apartamento à venda", condoCents: 80_000, status: "possivelmente_indisponivel" });
    await old("duplex", { type: "duplex", purposes: ["compra"], salePriceCents: S, title: "Apartamento duplex" });
    await old("duplex-cobertura", { type: "duplex", purposes: ["compra"], salePriceCents: S, title: "Duplex", description: "Linda cobertura duplex." });
    await old("sem-tipo", { type: null, purposes: ["compra"], salePriceCents: S });
    await old("casa-favorita", { type: "casa", purposes: ["compra"], salePriceCents: S });
    await old("aluguel-favorito", { type: "apartamento", purposes: ["aluguel"] });
    await old("loft-no-funil", { type: "loft", purposes: ["compra"], salePriceCents: S });
    await old("kitnet-visitada", { type: "kitnet", purposes: ["compra"], salePriceCents: S });
    await old("casa-com-alvo", { type: "casa", purposes: ["compra"], salePriceCents: S });
    await old("aluguel-com-alvo", { type: "apartamento", purposes: ["aluguel"] });
    const [list] = await db.select().from(favoriteLists).limit(1);
    await db.insert(favorites).values([{ listId: list.id, propertyId: ids["casa-favorita"], note: "gostei" }, { listId: list.id, propertyId: ids["aluguel-favorito"] }]);
    await db.insert(propertyTracking).values({ propertyId: ids["loft-no-funil"] });
    await db.insert(visits).values({ propertyId: ids["kitnet-visitada"], scheduledAt: new Date() });
    await db.insert(priceWatches).values([{ propertyId: ids["casa-com-alvo"], mode: "compra" }, { propertyId: ids["aluguel-com-alvo"], mode: "aluguel" }]);
    await db.insert(savedSearches).values([{ name: "aluguel", query: "bairros=Sion&aluguelMax=3000" }, { name: "compra", query: "modo=compra&precoMax=700000" }, { name: "sem preço", query: "bairros=Sion" }]);
  });

  it("removes rentals and other types, keeps whatever the owner follows, and can run twice", async () => {
    const db = getDb();
    const snapshot = async () => ({ p: await db.select().from(properties).orderBy(properties.id), l: await db.select().from(listings).orderBy(listings.id), s: await db.select().from(savedSearches).orderBy(savedSearches.id) });
    await migrate();
    const first = await snapshot();
    await migrate();
    expect(await snapshot()).toEqual(first);

    const left = new Set(first.p.map((p) => p.id));
    const kept = Object.entries(ids).filter(([, id]) => left.has(id)).map(([name]) => name);
    expect(kept.sort()).toEqual(["aluguel-favorito", "ambos-dois", "ambos-um", "apto-venda", "casa-com-alvo", "casa-favorita", "duplex", "duplex-cobertura", "kitnet-visitada", "loft-no-funil", "sem-tipo"]);
    expect(await db.select().from(favorites)).toHaveLength(2);
    // Followed properties keep their listings and history too.
    const favourite = first.l.filter((l) => l.propertyId === ids["casa-favorita"] || l.propertyId === ids["aluguel-favorito"]);
    expect(favourite).toHaveLength(2);
    expect(await db.select().from(priceHistory).where(inArray(priceHistory.listingId, favourite.map((l) => l.id)))).toHaveLength(2);

    const by = (name: string) => first.p.find((p) => p.id === ids[name])!;
    expect(by("ambos-um")).toMatchObject({ forRent: false, rentCents: null, totalCents: null, forSale: true, listingCount: 1 });
    expect(by("ambos-dois")).toMatchObject({ title: "Apartamento à venda", condoCents: 80_000, status: "possivelmente_indisponivel", listingCount: 1, forRent: false });
    expect(first.l.find((l) => l.propertyId === ids["ambos-um"])).toMatchObject({ purposes: ["compra"], rentCents: null, salePriceCents: 50_000_000 });
    expect([by("duplex").type, by("duplex-cobertura").type]).toEqual(["apartamento", "cobertura"]);
    expect(first.l.find((l) => l.propertyId === ids["duplex-cobertura"])!.type).toBe("cobertura");
    expect(first.s.map((s) => [s.name, s.notifyNew])).toEqual([["aluguel", false], ["compra", true], ["sem preço", true]]);
  });

  it("the search only shows allowed types for sale, even among followed ones", async () => {
    const { items } = await searchProperties(filterSchema.parse({ bairros: ["Sion"] }));
    expect(items.map((i) => i.id).sort((a, b) => a - b)).toEqual(["apto-venda", "ambos-um", "ambos-dois", "duplex", "duplex-cobertura", "sem-tipo"].map((n) => ids[n]).sort((a, b) => a - b));
  });

  it("old rent alerts are neither counted nor sent", async () => {
    const db = getDb();
    const before = await unreadCount();
    await db.insert(notifications).values([{ kind: "novo", propertyId: ids["ambos-um"], dedupKey: "t:rent", payload: { mode: "aluguel" } }, { kind: "novo", propertyId: ids["ambos-um"], dedupKey: "t:sale", payload: { mode: "compra" } }]);
    expect(await unreadCount()).toBe(before + 1);
  });

  it("home: what is new in the region by grade", async () => {
    const db = getDb();
    const ago = (h: number) => new Date(Date.now() - h * 3_600_000);
    await db.update(properties).set({ firstSeenAt: ago(24 * 20) });
    await db.update(properties).set({ firstSeenAt: ago(1), saleEvalScore: 60 }).where(eq(properties.id, ids["apto-venda"]));
    await db.update(properties).set({ firstSeenAt: ago(1), saleEvalScore: 90 }).where(eq(properties.id, ids["ambos-um"]));
    await db.update(properties).set({ firstSeenAt: ago(1), neighborhood: "Castelo", neighborhoodKey: "castelo" }).where(eq(properties.id, ids["sem-tipo"]));
    await db.update(properties).set({ firstSeenAt: ago(24 * 4) }).where(eq(properties.id, ids.duplex));
    const news = await newInRegion();
    expect(news.fresh.map((p) => p.id)).toEqual([ids["ambos-um"], ids["apto-venda"]]);
    expect(news.week.map((p) => p.id)).toEqual([ids.duplex]);
    expect([news.freshCount, news.weekCount]).toEqual([2, 1]);
    // One space: gone from the home. Not stated: only counted, and reachable in the search.
    await db.update(properties).set({ parking: 1 }).where(eq(properties.id, ids["apto-venda"]));
    await db.update(properties).set({ parking: null }).where(eq(properties.id, ids.duplex));
    const less = await newInRegion();
    expect([less.fresh.map((p) => p.id), less.week.length, less.noParkingCount]).toEqual([[ids["ambos-um"]], 0, 1]);
    const search = await searchProperties(filterFromParams(new URLSearchParams("bairros=Sion")));
    expect(search.items.some((p) => p.id === ids.duplex)).toBe(false);
    expect(search.stats.noParking).toBe(1);
    expect((await searchProperties(filterFromParams(new URLSearchParams("semVaga=1")))).items.map((p) => p.id)).toEqual([ids.duplex]);
    // A favourite above the preset price shows in "Só favoritos"; another bairro stays out before the "locais" stage runs.
    await db.update(properties).set({ salePriceCents: 75_000_000 }).where(eq(properties.id, ids["ambos-um"]));
    const [list] = await db.insert(favoriteLists).values({ name: "Teste preço" }).returning();
    await db.insert(favorites).values({ listId: list.id, propertyId: ids["ambos-um"] }).onConflictDoNothing();
    expect((await searchProperties(filterFromParams(new URLSearchParams("favoritos=1")))).items.map((p) => p.id)).toContain(ids["ambos-um"]);
    await db.update(properties).set({ salePriceCents: 50_000_000 }).where(eq(properties.id, ids["ambos-um"]));
    expect((await searchProperties(filterFromParams(new URLSearchParams()))).items.map((p) => p.id)).not.toContain(ids["sem-tipo"]);
    expect((await searchProperties(filterFromParams(new URLSearchParams("vagasMin=0")))).items.map((p) => p.id)).toEqual(expect.arrayContaining([ids.duplex, ids["apto-venda"]]));
    // 2 bedrooms leave the main list and only come back with a reason.
    await db.update(properties).set({ bedrooms: 2, saleEval: { score: 90, twoBedroom: { worthwhile: false, reasons: [], strength: 0 } } }).where(eq(properties.id, ids["ambos-um"]));
    expect(await worthTwoBedrooms()).toEqual([]);
    await db.update(properties).set({ saleEval: { score: 90, twoBedroom: { worthwhile: true, reasons: ["localização excelente"], strength: 1 } } }).where(eq(properties.id, ids["ambos-um"]));
    expect((await newInRegion()).fresh).toEqual([]);
    expect((await worthTwoBedrooms()).map((t) => [t.card.id, t.reasons])).toEqual([[ids["ambos-um"], ["localização excelente"]]]);
  });
});

describe("Apify robot, sales only", () => {
  const tasks: Record<string, unknown> = {
    venda: { actId: "robo", input: { business: "SALE", location: "Belo Horizonte" } },
    aluguel: { actId: "robo", input: { business: "RENTAL", location: "Belo Horizonte" } },
  };
  const items = [
    { id: "ok", title: "Apartamento 3 quartos", unitTypes: ["APARTMENT"], price: 650000, businessType: "SALE", area: 80, bedrooms: 3, neighborhood: "Buritis", city: "Belo Horizonte" },
    { id: "uma-vaga", title: "Apartamento 3 quartos", price: 650000, businessType: "SALE", area: 80, bedrooms: 3, parkingSpaces: 1, neighborhood: "Buritis" },
    { id: "barato", title: "Apartamento 3 quartos", price: 300000, businessType: "SALE", area: 80, bedrooms: 3, neighborhood: "Buritis" },
    { id: "caro", title: "Apartamento 3 quartos", price: 900000, businessType: "SALE", area: 80, bedrooms: 3, neighborhood: "Buritis" },
    { id: "casa", title: "Casa no Buritis", price: 650000, businessType: "SALE", area: 80, bedrooms: 3, neighborhood: "Buritis" },
    { id: "longe", title: "Apartamento", price: 500000, businessType: "SALE", area: 80, bedrooms: 3, neighborhood: "Castelo" },
  ];
  let posts: Array<{ url: string; body: unknown }> = [];
  let schema: unknown = null;

  beforeEach(() => {
    posts = [];
    process.env.APIFY_TOKEN = "apify_api_testetestetesteteste12";
    vi.mocked(http.safeFetch).mockImplementation(async (raw, opts) => {
      const url = String(raw);
      const reply = (v: unknown, status = 200) => ({ url, status, contentType: "application/json", body: Buffer.from(JSON.stringify(v)) });
      if (opts?.method === "POST") {
        posts.push({ url, body: JSON.parse(String(opts.body)) });
        return reply({ data: { id: "run" } }, 201);
      }
      if (url.includes("/builds/default")) return schema ? reply({ data: schema }) : reply({ error: "x" }, 404);
      if (url.includes("/users/me/limits")) return reply({ data: { current: { monthlyUsageUsd: 0 }, limits: { maxMonthlyUsageUsd: 5 }, monthlyUsageCycle: { endAt: new Date(Date.now() + 10 * 86_400_000 - 60_000).toISOString() } } });
      if (url.includes("/acts/robo")) return reply({ data: { pricingInfos: [{ pricingModel: "PRICE_PER_DATASET_ITEM", pricePerUnitUsd: 0.002 }] } });
      if (url.includes("/runs/last/dataset")) return reply(items);
      if (url.includes("/runs/last")) return reply({ data: { status: "SUCCEEDED", startedAt: "2026-01-01T00:00:00Z" } });
      return reply({ data: tasks[url.split("/").at(-1)!] });
    });
  });

  it("the rent task is paused without starting a run, and the whole credit goes to the sale task", async () => {
    const db = getDb();
    const [sale, rent] = await db.insert(sources).values([{ key: "z-venda", adapter: "apify", name: "ZAP venda", url: "venda", status: "ativa" }, { key: "z-aluguel", adapter: "apify", name: "ZAP aluguel", url: "aluguel", status: "ativa" }]).returning();
    // Still active when the sale task plans its budget: the rent task must not take half of it.
    const res = await ADAPTERS.apify.collect!(sale);
    expect(res.listings.map((l) => l.externalId)).toEqual(["ok"]);
    expect(res.skipped).toEqual({ "tipo não aceito: casa": 1, "fora dos filtros": 4 });
    // US$ 4,50 over 10 runs at US$ 0,002 each result = 225.
    expect(res.note).toMatch(/até 225 anúncios/);
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({ unitTypes: ["APARTMENT"], minPrice: 450_000, maxPrice: 700_000, minBedrooms: 2 });

    await expect(ADAPTERS.apify.collect!(rent)).rejects.toBeInstanceOf(SkipSource);
    expect((await db.select().from(sources).where(eq(sources.id, rent.id)))[0].status).toBe("pausada");
    expect(await startDailyApifyRun("aluguel")).toMatch(/Tarefa de aluguel/);
    expect(posts).toHaveLength(1);
  });

  it("a followed home always passes the filters, even below the minimum price", async () => {
    const db = getDb();
    const url = "https://www.zapimoveis.com.br/imovel/venda-apartamento-buritis-id-2900000001/";
    items.push({ id: "seguido", title: "Apartamento 3 quartos", unitTypes: ["APARTMENT"], price: 430000, businessType: "SALE", area: 80, bedrooms: 3, neighborhood: "Buritis", city: "Belo Horizonte", url } as (typeof items)[number]);
    const [sale] = await db.select().from(sources).where(eq(sources.key, "z-venda"));
    const read = async () => (await ADAPTERS.apify.collect!(sale)).listings.map((l) => l.externalId);
    expect(await read()).toEqual(["ok"]);
    const [p] = await db.insert(properties).values({ title: "Seguido", forSale: true }).returning();
    await db.insert(listings).values({ sourceId: sale.id, externalId: "antigo", propertyId: p.id, url, purposes: ["compra"], salePriceCents: 46_000_000 });
    await db.insert(propertyTracking).values({ propertyId: p.id, stage: "quero_visitar" });
    expect(await read()).toEqual(["ok", "seguido"]);
  });

  it("filters stored by the old version do not hold back the new limits; the schema unlocks more fields", async () => {
    await getDb().update(settings).set({ collectFilters: { tipos: ["casa"], vendaMax: 2_000_000, regionais: ["Pampulha"] } });
    schema = { actorDefinition: { input: { properties: { minArea: { type: "integer" }, sort: { type: "string", enum: ["relevance", "newest"] } } } } };
    const note = await startDailyApifyRun("venda");
    expect(posts[0].body).toEqual({ unitTypes: ["APARTMENT"], minPrice: 450_000, maxPrice: 700_000, minBedrooms: 2, minArea: 70, sort: "newest" });
    expect(note).toMatch(/área, mais recentes primeiro/);
  });
});
