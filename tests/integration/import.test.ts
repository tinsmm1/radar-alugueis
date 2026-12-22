import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { collectionRuns, listings, properties, propertyTracking, sources } from "@/db/schema";
import { EMPTY_LISTING } from "@/domain/listing";
import { htmlToSnapshot } from "@/domain/page-snapshot";
import { zapItemSchema } from "@/domain/zap-favorites";

const safeFetch = vi.fn();
vi.mock("@/server/http", async (orig) => ({ ...(await orig<typeof import("@/server/http")>()), safeFetch }));
const { ensureSeeded } = await import("@/server/settings");
const { importFavorites, finishFavorites, setFolderStage } = await import("@/server/import/favorites");
const { previewUrl, saveLink, confirmedSchema } = await import("@/server/import/link");
const { importStatus } = await import("@/server/queries/import-status");
const { completeNumbers, pendingNumbers } = await import("@/server/import/numbers");
const { storeListings } = await import("@/server/collect/source-run");
const { runProcessing } = await import("@/server/collect/run");

const html = readFileSync(new URL("../../src/domain/__fixtures__/zap-listing.html", import.meta.url), "utf8");
const agency = readFileSync(new URL("../../src/domain/__fixtures__/agency-jsonld.html", import.meta.url), "utf8");
const zapUrl = (id: string) => `https://www.zapimoveis.com.br/imovel/imovel-id-${id}/`;
const item = (id: string, over: Record<string, unknown> = {}) =>
  zapItemSchema.parse({ id, url: zapUrl(id), tag: "Comprar", price: "R$ 690.000 Cond. R$ 804 • IPTU R$ 175", area: "91 m²", bedrooms: "4", parking: "2", location: "Buritis, Belo Horizonte", street: "Rua Vitório Magnavacca", ...over });
const visitar = { id: "pasta-visitar", name: "Visitar" };
const casa = { id: "pasta-casa", name: "Casa" };
const finish = (folder: typeof visitar, seen: string[], accepted = seen) => finishFavorites({ folder, seen, accepted, excluded: [], created: 0, updated: 0, details: 0, complete: true });

const property = async (ext: string) => {
  const db = getDb();
  const [l] = await db.select().from(listings).where(eq(listings.externalId, ext));
  const [p] = await db.select().from(properties).where(eq(properties.id, l.propertyId!));
  const [t] = await db.select().from(propertyTracking).where(eq(propertyTracking.propertyId, p.id));
  return { l, p, t };
};

describe("bringing properties in", () => {
  beforeAll(async () => {
    await ensureSeeded();
  });

  it("saves the folder as wants-to-visit, with approximate coordinates, and says what stayed out", async () => {
    const r = await importFavorites({ folder: visitar, items: [item("2928330430", { page: htmlToSnapshot(html, zapUrl("2928330430")) }), item("5000000001", { tag: "Alugar", price: "R$ 3.000" }), item("5000000003", { price: "Sob consulta" })] });
    expect(r).toMatchObject({ accepted: ["2928330430"], created: 1, tracked: 1, excluded: [{ id: "5000000001", reason: "é anúncio de aluguel" }, { id: "5000000003", reason: "sem preço de venda no anúncio" }] });
    const { p, t } = await property("2928330430");
    expect(p).toMatchObject({ forSale: true, forRent: false, salePriceCents: 69_000_000, geoPrecision: "rua", geoSource: "fonte", lat: -19.97 });
    expect(t).toMatchObject({ stage: "quero_visitar", folder: "Visitar" });
  });

  it("a second sync never touches the owner's stage, rating or note, nor loses details when only the card is read", async () => {
    const db = getDb();
    const { p } = await property("2928330430");
    await db.update(propertyTracking).set({ stage: "visitado", rating: 4, note: "gostei" }).where(eq(propertyTracking.propertyId, p.id));
    const r = await importFavorites({ folder: casa, items: [item("2928330430", { price: "R$ 650.000 Cond. R$ 804" })] });
    expect(r).toMatchObject({ created: 0, updated: 1, tracked: 0 });
    const after = await property("2928330430");
    expect(after.p).toMatchObject({ id: p.id, salePriceCents: 65_000_000, lat: -19.97, iptuMonthlyCents: 17_500 });
    expect(after.l.photos.length).toBeGreaterThan(1);
    expect(after.l.description).toContain("reformado");
    expect(after.t).toMatchObject({ stage: "visitado", rating: 4, note: "gostei", folder: "Visitar" });
  });

  it("the same ad collected by another source is the same property", async () => {
    const db = getDb();
    const [robot] = await db.insert(sources).values({ key: "robo", adapter: "apify", name: "robo", status: "ativa" }).returning();
    await storeListings(robot, [{ ...EMPTY_LISTING, externalId: "2928330430", url: `${zapUrl("2928330430")}?x=1`, title: "Outro texto", purposes: ["compra"], salePriceCents: 80_000_000, areaM2: 120, bedrooms: 4, neighborhood: "Buritis" }], {}, { fullSnapshot: false });
    const rows = await db.select().from(listings).where(eq(listings.externalId, "2928330430"));
    expect(new Set(rows.map((r) => r.propertyId)).size).toBe(1);
  });

  it("reports properties that left the favourites and keeps them", async () => {
    await importFavorites({ folder: visitar, items: [item("6000000002", { location: "Sion, Belo Horizonte", street: "Rua Grão Mogol" })] });
    await finish(visitar, ["2928330430", "6000000002"]);
    expect(await finish(visitar, ["2928330430"])).toEqual({ removed: 1, stage: "quero_visitar" });
    const status = await importStatus();
    expect(status.folders[0]).toMatchObject({ name: "Visitar", total: 1, removed: [{ id: "6000000002" }] });
    expect(status.folders[0].removed[0].propertyId).toBe((await property("6000000002")).p.id);
  });

  it("the owner says what a folder means: its homes follow, except what already moved on", async () => {
    const nameless = { id: "pasta-sem-nome", name: "Meu Zap" };
    await importFavorites({ folder: nameless, items: [item("7000000001", { location: "Sion, Belo Horizonte", street: "Rua Pium-i" })] });
    await finish(nameless, ["7000000001", "2928330430"]);
    expect((await property("7000000001")).t.stage).toBe("analise");
    expect(await setFolderStage({ id: nameless.id, stage: "quero_visitar" })).toBe(1);
    expect((await property("7000000001")).t.stage).toBe("quero_visitar");
    expect((await property("2928330430")).t.stage).toBe("visitado");
    // The next syncs keep the choice, whatever the name read on the page.
    await importFavorites({ folder: nameless, items: [item("7000000002", { location: "Serra, Belo Horizonte", street: "Rua do Ouro" })] });
    expect((await property("7000000002")).t.stage).toBe("quero_visitar");
    await finish(nameless, ["7000000001", "7000000002"]);
    expect((await importStatus()).folders.find((x) => x.id === nameless.id)?.stage).toBe("quero_visitar");
  });

  it("street numbers read on the search pages complete the robot's ads and survive its next reading", async () => {
    const db = getDb();
    const [robot] = await db.select().from(sources).where(eq(sources.key, "robo"));
    const ad = { ...EMPTY_LISTING, externalId: "8000000001", url: zapUrl("8000000001"), title: "Apartamento", purposes: ["compra" as const], salePriceCents: 60_000_000, areaM2: 90, bedrooms: 3, neighborhood: "Buritis", street: "Rua Iracy Manata" };
    await storeListings(robot, [ad], {}, { fullSnapshot: false });
    expect(await completeNumbers({ items: [{ id: "8000000001", number: "133", street: "Rua Iracy Manata" }, { id: "8999999999", number: "1", street: "" }], seen: [] })).toBe(1);
    expect((await property("8000000001")).p.number).toBe("133");
    await storeListings(robot, [{ ...ad, salePriceCents: 59_000_000 }], {}, { fullSnapshot: false });
    expect((await property("8000000001")).p).toMatchObject({ number: "133", salePriceCents: 59_000_000 });
    // Known already: nothing to fill, nothing replaced.
    expect(await completeNumbers({ items: [{ id: "8000000001", number: "999", street: "" }], seen: [] })).toBe(0);
    // An ad that states no number is opened once.
    await storeListings(robot, [{ ...ad, externalId: "8000000002", url: zapUrl("8000000002"), areaM2: 140, street: "Rua Tito Guimarães" }], {}, { fullSnapshot: false });
    expect(await pendingNumbers()).toContain("8000000002");
    expect(await completeNumbers({ items: [], seen: ["8000000002"] })).toBe(0);
    expect(await pendingNumbers()).not.toContain("8000000002");
  });

  it("previews a link, reports a refusal and saves what the owner confirmed", async () => {
    safeFetch.mockResolvedValueOnce({ url: "https://exemplo.com.br/imovel/77", status: 200, contentType: "text/html; charset=utf-8", body: Buffer.from(agency) });
    const res = await previewUrl("https://exemplo.com.br/imovel/77?utm_source=x");
    if (res.status !== "lido") throw new Error("expected a draft");
    const confirmed = confirmedSchema.parse({ ...res.draft, floor: 3 });
    const saved = await saveLink(confirmed);
    expect(saved.created).toBe(true);
    // The same address again (without tracking) updates the same listing.
    expect(await saveLink({ ...confirmed, url: "https://exemplo.com.br/imovel/77/", salePriceCents: 60_000_000 })).toEqual({ propertyId: saved.propertyId, created: false });
    const [t] = await getDb().select().from(propertyTracking).where(eq(propertyTracking.propertyId, saved.propertyId!));
    expect(t.stage).toBe("analise");
    safeFetch.mockResolvedValueOnce({ url: "https://portal.com.br/1", status: 403, contentType: "text/html", body: Buffer.from("") });
    expect(await previewUrl("https://portal.com.br/1")).toMatchObject({ status: "recusado", reason: expect.stringContaining("403") });
    expect(confirmedSchema.safeParse({ ...confirmed, type: "casa" }).success).toBe(false);
  });

  it("processing starts at the locating stage and never collects the sources", async () => {
    await runProcessing(1);
    const db = getDb();
    expect(await db.select().from(collectionRuns)).toMatchObject([{ trigger: "importacao", stage: "geocodificar", status: "running" }]);
    await db.update(collectionRuns).set({ stage: "notificar" });
    await runProcessing(1);
    expect(await db.select().from(collectionRuns)).toMatchObject([{ stage: "geocodificar" }]);
  });
});
