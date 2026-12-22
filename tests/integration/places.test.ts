import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { areas, places, properties, settings, sources, urbanFeatures } from "@/db/schema";
import { filterSchema, type Filter } from "@/domain/filters";
import { EMPTY_LISTING, withImpliedFeatures, type NormalizedListing } from "@/domain/listing";
import type { PlacesSummary } from "@/domain/places";

/** The route service is off (tests never use the network) unless a test answers for it. */
const route = vi.hoisted(() => ({ answer: null as null | ((url: string) => unknown), calls: [] as string[] }));
vi.mock("@/server/http", async (original) => ({
  ...(await original<typeof import("@/server/http")>()),
  politeGap: async () => undefined,
  safeFetch: async (url: string) => {
    route.calls.push(url);
    if (!route.answer) throw new Error("offline");
    return { url, status: 200, contentType: "application/json", body: Buffer.from(JSON.stringify(route.answer(url))) };
  },
}));

const { ensureSeeded } = await import("@/server/settings");
const { storeListings } = await import("@/server/collect/source-run");
const { refreshOpportunities } = await import("@/server/collect/opportunities");
const { seedPlaces, seedVilas, VILA, VILA_IGNORED } = await import("@/server/places/seed");
const { analysePoint, refreshPlaces } = await import("@/server/places/refresh");
const { vilaAreas } = await import("@/server/places/around");
const { searchProperties } = await import("@/server/search");

const later = () => Date.now() + 600_000;
const home = (id: string, over: Partial<NormalizedListing>): NormalizedListing => withImpliedFeatures({ ...EMPTY_LISTING, externalId: id, type: "apartamento", purposes: ["compra"], salePriceCents: 60_000_000, areaM2: 95, bedrooms: 3, bathrooms: 2, parking: 1, city: "Belo Horizonte", ...over });
const byStreet = async (street: string) => (await getDb().select().from(properties).where(eq(properties.street, street)))[0];

describe("owner's reference points on the shipped data (straight line × 1,3, no route service)", () => {
  beforeAll(async () => {
    await ensureSeeded();
  });
  const at = async (lat: number, lng: number) => (await analysePoint(lat, lng)).score!;
  it("the shipped files load", async () => {
    expect((await analysePoint(-19.94118, -43.94194)).surroundings).not.toBeNull();
    expect((await getDb().select().from(places)).length).toBeGreaterThan(400);
    expect((await vilaAreas()).length).toBe(113);
  });
  it.each([
    ["Rua Verdum", -19.94141, -43.96444, 35, 55],
    ["Rua Engenheiro Zoroastro Torres", -19.95005, -43.94533, 35, 60],
    ["Rua Copérnico Pinto Coelho", -19.95088, -43.94397, 35, 60],
    ["Rua Desembargador Alfredo de Albuquerque", -19.94118, -43.94194, 90, 100],
    ["Rua Vitório Magnavaca", -19.96867, -43.96578, 90, 100],
    ["Rua André Cavalcanti", -19.93289, -43.95703, 90, 100],
  ])("%s", async (_name, lat, lng, min, max) => {
    const score = await at(lat, lng);
    expect(score).toBeGreaterThanOrEqual(min);
    expect(score).toBeLessThanOrEqual(max);
  });
  it("Carlos Gomes sits between Zoroastro Torres and Alfredo de Albuquerque", async () => {
    const carlos = await at(-19.94313, -43.94596);
    expect(carlos).toBeGreaterThan(await at(-19.95005, -43.94533));
    expect(carlos).toBeLessThan(await at(-19.94118, -43.94194));
  });
});

describe("walking analysis pipeline", () => {
  const O = { lat: -19.9402, lng: -43.9402 };
  const place = (ref: string, kind: string, dLat: number, name = ref) => ({ kind, name, brand: null, address: null, neighborhood: null, lat: O.lat + dLat, lng: O.lng, source: "osm", ref });
  const square = (lat: number, lng: number, d: number) => ({ type: "Polygon", coordinates: [[[lng - d, lat - d], [lng + d, lat - d], [lng + d, lat + d], [lng - d, lat + d], [lng - d, lat - d]]] });
  const vila = (name: string, lat: number, d: number, cls = "Vila - Favela") => ({ type: "Feature", properties: { name, class: cls, source: "teste", group: null }, geometry: square(lat, O.lng, d) });
  const summary = async (street: string) => (await byStreet(street)).placesSummary as PlacesSummary;

  beforeAll(async () => {
    const db = getDb();
    await db.insert(urbanFeatures).values({ kind: "via_nomeada", name: "Avenida Teste", osmClass: "transportation_name:secondary/", geom: sql`ST_SetSRID(ST_MakeLine(ST_MakePoint(-43.95, -19.9402), ST_MakePoint(-43.93, -19.9402)), 4326)` } as never);
    const [s] = await db.insert(sources).values({ key: "local-src", adapter: "planilha", name: "local", status: "ativa" }).returning();
    await storeListings(s, [
      home("exact", { neighborhood: "Sion", street: "Avenida Teste", number: "1", description: "Apartamento reformado no 2º andar", ...O }),
      home("hidden", { neighborhood: "Nova Suissa", street: "Rua Oculta", bedrooms: 2, addressHidden: true, ...O }),
      home("nowhere", { neighborhood: "Buritis", street: "Rua Sem Ponto", bedrooms: 4 }),
    ], {}, { fullSnapshot: false });
  });

  it("measures by street, stores the columns and reads floor, noise and entorno", async () => {
    route.answer = (url) => {
      const n = url.split("/foot/")[1].split("?")[0].split(";").length;
      return { code: "Ok", distances: [[0, ...Array(n - 1).fill(550)]], durations: [[0, ...Array(n - 1).fill(420)]] };
    };
    await refreshPlaces(later());
    route.answer = null;
    const p = await byStreet("Avenida Teste");
    expect(p).toMatchObject({ floor: 2, inRegion: true, regional: "Centro-Sul" });
    expect(p.placesAt).not.toBeNull();
    const s = p.placesSummary as PlacesSummary;
    expect(s.noise).toMatchObject({ level: "alto", road: "Avenida Teste" });
    expect(s.nearby.academia[0]).toMatchObject({ method: "rota" });
    expect(p.gymWalkM).toBe(s.nearby.academia[0].walkM);
    expect(await getDb().execute(sql`select 1 from walk_routes limit 1`).then((r) => r.rows.length)).toBe(1);
  });

  it("a hidden address gives no score and no gym distance", async () => {
    const p = await byStreet("Rua Oculta");
    expect(p).toMatchObject({ locationScore: null, gymWalkM: null, inRegion: true });
    expect(p.placesSummary).toMatchObject({ approximate: true, label: null, surroundings: null });
    expect(await byStreet("Rua Sem Ponto")).toMatchObject({ placesSummary: null, inRegion: true });
  });

  it("a second pass finds nothing to do; cached walks make no request", async () => {
    expect(await refreshPlaces(later())).toEqual({ updated: 0, remaining: false });
    route.calls.length = 0;
    await getDb().update(properties).set({ placesAt: null }).where(eq(properties.street, "Avenida Teste"));
    expect((await refreshPlaces(later())).updated).toBe(1);
    expect(route.calls).toEqual([]);
    expect((await summary("Avenida Teste")).nearby.academia[0].method).toBe("rota");
  });

  it("without time left it stops and reports what remains", async () => {
    await getDb().update(properties).set({ placesAt: null }).where(eq(properties.street, "Avenida Teste"));
    expect(await refreshPlaces(Date.now() + 1000)).toEqual({ updated: 0, remaining: true });
  });

  it("route service down: estimates now, retried after a day", async () => {
    const db = getDb();
    await db.execute(sql`delete from walk_routes`);
    await refreshPlaces(later());
    expect((await summary("Avenida Teste")).nearby.academia[0].method).toBe("estimativa");
    expect((await refreshPlaces(later())).updated).toBe(0);
    await db.update(places).set({ updatedAt: sql`now() - interval '30 days'` });
    await db.execute(sql`update layers set refreshed_at = now() - interval '30 days'`);
    await db.update(properties).set({ placesAt: sql`now() - interval '21 hours'` });
    // The hidden address is an estimate by nature and is not retried.
    expect((await refreshPlaces(later())).updated).toBe(1);
  });

  it("the owner's edits survive a new file: hidden, manual and tier", async () => {
    const db = getDb();
    const before = await summary("Avenida Teste");
    const [nearest] = before.nearby.academia;
    const [row] = await db.update(places).set({ hidden: true, updatedAt: new Date() }).where(eq(places.id, nearest.id)).returning();
    await db.insert(places).values({ kind: "academia", name: "Minha academia", lat: O.lat, lng: O.lng + 0.001, geom: sql`ST_SetSRID(ST_MakePoint(${O.lng + 0.001}, ${O.lat}), 4326)`, source: "manual", ref: "manual:1", updatedAt: new Date() } as never);
    await db.update(settings).set({ profile: { gymTiers: { "manual:1": "rede" } } }).where(eq(settings.id, 1));
    expect((await refreshPlaces(later())).updated).toBeGreaterThan(0);
    const after = await summary("Avenida Teste");
    expect(after.nearby.academia.map((g) => g.id)).not.toContain(row.id);
    expect(after.nearby.academia[0]).toMatchObject({ name: "Minha academia", tier: "rede" });
    await seedPlaces([{ ...place(row.ref, "academia", 0.003), name: "Voltou" }, place("t:new", "drogaria", 0.0015)]);
    expect(await db.select().from(places).where(sql`${places.source} <> 'manual'`)).toHaveLength(2);
    expect((await db.select().from(places).where(eq(places.id, row.id)))[0].hidden).toBe(true);
    expect(await db.select().from(places).where(eq(places.source, "manual"))).toHaveLength(1);
    expect(await seedPlaces([])).toMatchObject({ changed: false });
  });

  it("an ignored outline leaves the entorno and stays ignored after a new file", async () => {
    const db = getDb();
    const f = (n: number) => ({ features: [vila("Grande", O.lat - 0.006, 0.002), vila(`Longe ${n}`, O.lat - 0.05, 0.002)] });
    await seedVilas(f(1));
    await db.update(areas).set({ kind: VILA_IGNORED }).where(and(eq(areas.kind, VILA), eq(areas.name, "Grande")));
    await seedVilas({ features: [...f(2).features, vila("Conjunto", O.lat, 0.0001, "Loteamento Público de Interesse Social")] });
    expect((await vilaAreas()).map((v) => [v.name, v.ignored])).toEqual([["Grande", true], ["Longe 2", false]]);
  });

  it("filters and sorts run, and the grade uses the location and the stated condition", async () => {
    await refreshOpportunities();
    const p = await byStreet("Avenida Teste");
    const parts = (p.saleEval as { parts: Array<{ key: string }>; pros: string[] }).parts.map((x) => x.key);
    expect(parts.slice(0, 2)).toEqual(["localizacao", "tamanho"]);
    expect((p.saleEval as { pros: string[] }).pros.join(" ")).toMatch(/Reformado, segundo o anúncio/);
    const streets = async (f: Partial<Filter>) => (await searchProperties(filterSchema.parse({ modo: "compra", fontes: ["local-src"], ...f }))).items.map((i) => i.street).sort();
    expect(await streets({ naRegiao: true })).toHaveLength(3);
    expect(await streets({ academiaMax: 5000 })).toEqual(["Avenida Teste"]);
    expect(await streets({ semBarulho: true })).toEqual(["Rua Oculta", "Rua Sem Ponto"]);
    expect(await streets({ vilaMin: 50 })).toEqual(["Avenida Teste"]);
    for (const ordem of ["melhor_localizacao", "academia_perto"] as const) expect((await searchProperties(filterSchema.parse({ modo: "compra", fontes: ["local-src"], ordem }))).items[0]).toMatchObject({ street: "Avenida Teste", locationLabel: (p.placesSummary as PlacesSummary).label });
  });
});
