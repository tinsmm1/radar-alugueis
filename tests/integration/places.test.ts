import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { areas, geolocations, layers, places, properties, settings, sources, urbanFeatures } from "@/db/schema";
import { filterSchema, type Filter } from "@/domain/filters";
import { EMPTY_LISTING, withImpliedFeatures, type NormalizedListing } from "@/domain/listing";
import type { PlacesSummary } from "@/domain/places";
import { normalizeText } from "@/domain/text";

/** The route service is off (tests never use the network) unless a test answers for it. */
const route = vi.hoisted(() => ({ metres: null as null | number, status: 200, retryAfter: null as null | string, calls: [] as string[] }));
vi.mock("@/server/http", async (original) => ({
  ...(await original<typeof import("@/server/http")>()),
  politeGap: async () => undefined,
  safeFetch: async (url: string) => {
    route.calls.push(url);
    if (route.metres == null && route.status === 200) throw new Error("offline");
    const count = (name: string) => new RegExp(`${name}=([^&]+)`).exec(url)![1].split(";").length;
    const table = (v: number) => Array.from({ length: count("sources") }, () => Array(count("destinations")).fill(v));
    return { url, status: route.status, contentType: "application/json", retryAfter: route.retryAfter, body: Buffer.from(JSON.stringify({ code: "Ok", distances: table(route.metres ?? 0), durations: table(400) })) };
  },
}));

const { ensureSeeded } = await import("@/server/settings");
const { storeListings } = await import("@/server/collect/source-run");
const { refreshOpportunities } = await import("@/server/collect/opportunities");
const { seedPlaces, seedVilas, VILA, VILA_IGNORED } = await import("@/server/places/seed");
const { analysePoint, refreshPlaces, refreshRoutes } = await import("@/server/places/refresh");
const { retryAfterMs, routesPausedFor } = await import("@/server/places/walk");
const { geocodePending } = await import("@/server/geo/geocode");
const { vilaAreas } = await import("@/server/places/around");
const { searchProperties } = await import("@/server/search");

const later = () => Date.now() + 600_000;
/** Clears the pace and any pause of the route service (tests do not wait 10 s between requests). */
const openRoutes = async () => {
  route.calls.length = 0;
  await getDb().delete(layers).where(eq(layers.key, "rotas_a_pe"));
};
const home = (id: string, over: Partial<NormalizedListing>): NormalizedListing => withImpliedFeatures({ ...EMPTY_LISTING, externalId: id, type: "apartamento", purposes: ["compra"], salePriceCents: 60_000_000, areaM2: 95, bedrooms: 3, bathrooms: 2, parking: 1, city: "Belo Horizonte", ...over });
const byStreet = async (street: string) => (await getDb().select().from(properties).where(eq(properties.street, street)))[0];

describe("owner's reference points on the shipped data (straight line × 1,3, no route service)", () => {
  beforeAll(async () => {
    await ensureSeeded();
    // A paused service: every point uses the estimate and nothing is requested.
    await getDb().insert(layers).values({ key: "rotas_a_pe", title: "teste", category: "infraestrutura", source: "teste", cursor: { lastAt: 0, failures: 0, resumeAt: Date.now() + 3_600_000 } });
  });
  const at = async (lat: number, lng: number) => (await analysePoint(lat, lng)).score!;
  it("the shipped files load", async () => {
    expect((await analysePoint(-19.94118, -43.94194)).surroundings).not.toBeNull();
    expect((await getDb().select().from(places)).length).toBeGreaterThan(400);
    expect((await vilaAreas()).length).toBe(113);
  });
  it.each([
    ["Rua Verdum", -19.94141, -43.96444, 35, 60],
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
    await openRoutes();
    route.metres = 550;
    await refreshPlaces(later());
    route.metres = null;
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

  it("one request measures several homes; a refusal gives estimates now and real routes later", async () => {
    const db = getDb();
    const [src] = await db.select().from(sources).where(eq(sources.key, "local-src"));
    await storeListings(src, [1, 2, 3].map((i) => home(`near-${i}`, { neighborhood: "Sion", street: `Rua Lote ${i}`, number: "9", areaM2: 60 + i * 20, lat: O.lat + i * 0.00031, lng: O.lng })), {}, { fullSnapshot: false });
    await db.execute(sql`delete from walk_routes`);
    await openRoutes();
    Object.assign(route, { status: 429, retryAfter: "120" });
    expect(await refreshPlaces(later())).toMatchObject({ updated: 4, remaining: false });
    expect(route.calls).toHaveLength(1);
    const before = await byStreet("Rua Lote 1");
    expect(before.placesSummary).toMatchObject({ routesPending: true, approximate: false });
    expect(before.locationScore).not.toBeNull();
    // Paused: nothing is asked, nothing is measured again.
    expect((await routesPausedFor()) / 1000).toBeGreaterThan(100);
    expect(await refreshPlaces(later())).toEqual({ updated: 0, remaining: false });
    expect(route.calls).toHaveLength(1);

    Object.assign(route, { status: 200, retryAfter: null, metres: 1400 });
    await openRoutes();
    expect(await refreshRoutes(later())).toMatchObject({ updated: 4, done: true });
    expect(route.calls).toHaveLength(1);
    const after = await byStreet("Rua Lote 1");
    expect(after.placesSummary).toMatchObject({ routesPending: false });
    expect((after.placesSummary as PlacesSummary).nearby.academia.every((g) => g.method === "rota")).toBe(true);
    expect(after.locationScore).toBeLessThan(before.locationScore!);
    route.metres = null;
  });

  it("an unanswered service is retried once and then paused; too little time asks nothing", async () => {
    const db = getDb();
    await db.execute(sql`delete from walk_routes`);
    await db.update(properties).set({ placesAt: null }).where(eq(properties.street, "Rua Lote 1"));
    await openRoutes();
    expect(await refreshPlaces(Date.now() + 9_000)).toEqual({ updated: 0, remaining: true });
    expect(route.calls).toHaveLength(0);
    expect(await refreshPlaces(later())).toEqual({ updated: 0, remaining: true });
    await db.execute(sql`update layers set cursor = jsonb_set(cursor, '{lastAt}', '0') where key = 'rotas_a_pe'`);
    expect(await refreshPlaces(later())).toEqual({ updated: 1, remaining: false });
    expect(route.calls).toHaveLength(2);
    expect(await refreshRoutes(later())).toMatchObject({ done: true, note: expect.stringContaining("próxima coleta") });
    expect([retryAfterMs(null), retryAfterMs("5"), retryAfterMs("600"), retryAfterMs("lixo")]).toEqual([300_000, 60_000, 600_000, 300_000]);
  });

  it("rounded coordinates: scored by the street, refined when the geocoder agrees, stable afterwards", async () => {
    const db = getDb();
    const [src] = await db.select().from(sources).where(eq(sources.key, "local-src"));
    const at = { lat: -19.953, lng: -43.934 };
    const rounded = (price: number) => [
      home("round-street", { neighborhood: "Sion", street: "Rua Arredondada", bedrooms: 5, salePriceCents: price, ...at }),
      home("round-far", { neighborhood: "Sion", street: "Rua Longe", bedrooms: 6, ...at }),
      home("round-none", { neighborhood: "Carmo", bedrooms: 7, ...at }),
    ];
    await storeListings(src, rounded(60_000_000), {}, { fullSnapshot: false });
    expect(await byStreet("Rua Arredondada")).toMatchObject({ geoPrecision: "rua", geoSource: "fonte" });
    for (const [street, lat] of [["Rua Arredondada", at.lat + 0.0005], ["Rua Longe", at.lat + 0.01]] as const) await db.insert(geolocations).values({ addressKey: normalizeText(`${street}  | Sion`), query: street, lat, lng: at.lng, precision: "rua" });
    // No network: only the homes whose street is in the cache are looked up.
    await db.execute(sql`update properties set geo_tried_at = now() where geom is null`);
    await geocodePending(later());
    const refined = await byStreet("Rua Arredondada");
    expect(refined).toMatchObject({ geoPrecision: "rua", geoSource: "fonte_rua" });
    expect(refined.lat).toBeCloseTo(at.lat + 0.0005, 6);
    // The street's middle is 1 km away: the rounded point is the better one.
    expect(await byStreet("Rua Longe")).toMatchObject({ geoPrecision: "rua", geoSource: "fonte", lat: at.lat });
    await refreshPlaces(later());
    expect((await byStreet("Rua Arredondada")).placesSummary).toMatchObject({ byStreet: true, approximate: false });
    const none = (await db.select().from(properties).where(eq(properties.neighborhood, "Carmo")))[0];
    expect(none).toMatchObject({ geoPrecision: "aproximada", locationScore: null });
    // A price change re-reads the listing: the refined point and its analysis stay.
    await storeListings(src, rounded(59_000_000), {}, { fullSnapshot: false });
    const again = await byStreet("Rua Arredondada");
    expect(again).toMatchObject({ salePriceCents: 59_000_000, geoSource: "fonte_rua", lat: refined.lat });
    expect(again.placesAt).not.toBeNull();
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
    expect(await streets({ naRegiao: true })).toHaveLength(9);
    expect(await streets({ academiaMax: 5000 })).toContain("Avenida Teste");
    expect(await streets({ academiaMax: 5000 })).not.toContain("Rua Oculta");
    // Only chains: the same homes when a chain is near, none when its gym is independent.
    const tier = (t: string) => getDb().execute(sql`update properties set places_summary = jsonb_set(places_summary, '{nearby,academia}', (select jsonb_agg(g || jsonb_build_object('tier', ${t}::text)) from jsonb_array_elements(places_summary#>'{nearby,academia}') g)) where street = 'Avenida Teste'`);
    await tier("rede");
    expect(await streets({ academiaTipo: "rede", academiaMax: 5000 })).toContain("Avenida Teste");
    await tier("independente");
    expect(await streets({ academiaTipo: "rede", academiaMax: 5000 })).not.toContain("Avenida Teste");
    expect(await streets({ academiaTipo: "todas", academiaMax: 5000 })).toContain("Avenida Teste");
    expect(await streets({ semBarulho: true })).toEqual(expect.arrayContaining(["Rua Oculta", "Rua Sem Ponto"]));
    expect(await streets({ semBarulho: true })).not.toContain("Avenida Teste");
    expect(await streets({ vilaMin: 50 })).not.toContain("Rua Oculta");
    for (const ordem of ["melhor_localizacao", "academia_perto"] as const) expect((await searchProperties(filterSchema.parse({ modo: "compra", fontes: ["local-src"], ordem }))).items.find((i) => i.street === "Avenida Teste")).toMatchObject({ locationLabel: (p.placesSummary as PlacesSummary).label });
  });
});
