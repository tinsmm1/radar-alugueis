import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { layers, urbanFeatures } from "@/db/schema";

// One empty tile: enough to run a whole OSM reload without network.
vi.mock("@/server/http", () => ({
  safeFetch: async (url: string) =>
    url.endsWith("/planet") ? { status: 200, body: Buffer.from(JSON.stringify({ tiles: ["https://tiles.test/{z}/{x}/{y}"] })) } : { status: 204, body: Buffer.alloc(0) },
}));

const { busNear, parseStops, seedBusStops } = await import("@/server/places/bus");
const { loadOsmStep } = await import("@/server/geo/osm");
const { measure } = await import("@/server/geo/analyze");

const HOME = { lat: -19.95, lng: -43.955 };
/** A stop `m` metres north of HOME (1 degree of latitude is about 110.7 km here). */
const north = (m: number, name: string | null): [number, number, string | null] => [HOME.lat + m / 110_700, HOME.lng, name];
const STOPS = [north(100, "Rua A"), north(300, "Rua B"), north(440, "Rua C"), north(500, "Rua D"), north(3_000, null), [HOME.lat - 0.01, HOME.lng - 0.01, "SW"], [HOME.lat - 0.01, HOME.lng + 0.01, "SE"]];

const ids = async () => (await getDb().select({ id: urbanFeatures.id }).from(urbanFeatures).where(eq(urbanFeatures.kind, "ponto_onibus")).orderBy(urbanFeatures.id)).map((r) => r.id);

describe("bus stops", () => {
  beforeAll(async () => {
    expect(await busNear(HOME.lat, HOME.lng)).toBeNull();
    expect(await seedBusStops(STOPS)).toEqual({ changed: true, count: 7 });
  });

  it("measures the nearest stop and counts by the street estimate", async () => {
    const near = await busNear(HOME.lat, HOME.lng);
    expect(near).toMatchObject({ name: "Rua A", count600: 3 });
    expect(Math.abs(near!.distanceM - 130)).toBeLessThanOrEqual(1);
    // Just outside the rectangle of the data: unknown, not "far from a stop".
    expect(await busNear(HOME.lat, HOME.lng + 0.012)).toBeNull();
    expect(await busNear(-19.8, -43.955)).toBeNull();
  });

  it("is idempotent, repairs lost rows, follows content changes and ignores an empty file", async () => {
    const before = await ids();
    expect((await seedBusStops(STOPS)).changed).toBe(false);
    expect((await seedBusStops([])).changed).toBe(false);
    expect(await ids()).toEqual(before);
    await getDb().delete(urbanFeatures).where(eq(urbanFeatures.id, before[0]));
    expect(await seedBusStops(STOPS)).toEqual({ changed: true, count: 7 });
    expect(await seedBusStops([...STOPS, north(50, "Nova")])).toEqual({ changed: true, count: 8 });
    expect((await busNear(HOME.lat, HOME.lng))?.name).toBe("Nova");
    const [row] = await getDb().select().from(layers).where(eq(layers.key, "pontos_onibus"));
    expect(row).toMatchObject({ status: "ok", featureCount: 8 });
  });

  it("loads the shipped file and covers the region of interest", async () => {
    const { changed, count } = await seedBusStops();
    expect(changed).toBe(true);
    expect(count).toBeGreaterThan(3_000);
    for (const [lat, lng] of [[-19.9333, -43.9433], [-19.9755, -43.9655], [-19.9253, -43.9608]]) {
      const near = await busNear(lat, lng);
      expect(near!.distanceM).toBeLessThan(600);
      expect(near!.count600).toBeGreaterThan(0);
    }
  });

  it("merges repeated poles and rejects swapped coordinates", () => {
    expect(parseStops([STOPS[0], STOPS[0], STOPS[1]])).toHaveLength(2);
    expect(() => parseStops([[HOME.lng, HOME.lat, "x"]])).toThrow(/latitude, longitude/);
  });

  it("survives an OSM reload and stays out of the location analysis", async () => {
    const db = getDb();
    await db.insert(urbanFeatures).values({ kind: "metro", name: "Antiga", geom: sql`ST_SetSRID(ST_MakePoint(-43.955, -19.95), 4326)` } as never);
    const before = await ids();
    expect((await loadOsmStep(Date.now() + 60_000)).done).toBe(true);
    expect(await ids()).toEqual(before);
    expect(await db.select().from(urbanFeatures).where(eq(urbanFeatures.kind, "metro"))).toHaveLength(0);
    const [osm] = await db.select().from(layers).where(eq(layers.key, "osm"));
    expect(osm).toMatchObject({ status: "ok", featureCount: 0 });
    expect((await measure(HOME.lat, HOME.lng, "exata")).nearest).toEqual({});
  });
});
