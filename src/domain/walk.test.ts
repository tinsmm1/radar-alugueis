import { describe, expect, it } from "vitest";
import type { PlaceKind } from "./places";
import { byNeighbourhood, groupNearby, MAX_CANDIDATES, parseOsrmTable, planTables, selectCandidates, toNearby, type PlacePoint } from "./walk";

const origin = { lat: -19.94, lng: -43.94 };
/** A place about `m` metres north of the origin. */
const north = (id: number, kind: PlaceKind, m: number, name = `${kind} ${id}`): PlacePoint => ({ id, kind, name, brand: null, address: null, lat: origin.lat + m / 111_195, lng: origin.lng });

describe("walking candidates", () => {
  it("caps the list but keeps the nearest of every kind", () => {
    const many = Array.from({ length: 40 }, (_, i) => north(i, "drogaria", 100 + i * 10));
    const c = selectCandidates(origin, [...many, north(100, "academia", 800), north(101, "shopping", 850)]);
    expect(c).toHaveLength(MAX_CANDIDATES);
    expect(c.map((x) => x.id)).toEqual(expect.arrayContaining([100, 101, 0]));
  });
  it("finds the nearest gyms beyond 900 m, up to 3 km", () => {
    const c = selectCandidates(origin, [north(1, "academia", 1800), north(2, "academia", 2900), north(3, "academia", 3500)]);
    expect(c.map((x) => x.id)).toEqual([1, 2]);
  });
  it("counts a place listed twice once, but not two neighbours", () => {
    const c = selectCandidates(origin, [north(1, "academia", 300, "Smart Fit"), north(2, "academia", 330, "SMART FIT"), north(3, "academia", 320, "Outra")]);
    expect(c.map((x) => x.id)).toEqual([1, 3]);
  });
});

describe("walk results", () => {
  const [c] = selectCandidates(origin, [north(1, "academia", 400)]);
  it("uses the route, never shorter than the straight line", () => {
    expect(toNearby(c, { distanceM: 520, durationS: 400 })).toMatchObject({ walkM: 520, walkMin: 7, method: "rota" });
    expect(toNearby(c, { distanceM: 100, durationS: 60 })).toMatchObject({ walkM: 400, walkMin: 5 });
  });
  it("falls back to the straight line × 1,3 and says so", () => {
    expect(toNearby(c, null)).toMatchObject({ walkM: 520, method: "estimativa" });
  });
  it("keeps the five nearest per kind", () => {
    const g = groupNearby(Array.from({ length: 8 }, (_, i) => ({ kind: "academia" as const, place: toNearby({ ...c, id: i }, { distanceM: 2000 - i * 100, durationS: 1 }) })));
    expect(g.academia.map((p) => p.id)).toEqual([7, 6, 5, 4, 3]);
    expect(g.shopping).toEqual([]);
  });
  it("a chain gym farther than five independents stays in the list", () => {
    const items = [...Array.from({ length: 6 }, (_, i) => ({ ...c, id: i, name: `Studio ${i}` })), { ...c, id: 99, name: "Smart Fit" }].map((x, i) => ({ kind: "academia" as const, place: toNearby(x, { distanceM: 400 + i * 20, durationS: 300 }) }));
    expect(groupNearby(items).academia.map((p) => p.id)).toEqual([0, 1, 2, 3, 99]);
  });
  it("reads the OSRM table and rejects malformed answers", () => {
    expect(parseOsrmTable({ code: "Ok", distances: [[420.4, null], [10, 20]], durations: [[300, null], [8, 15]] }, 2, 2)).toEqual([[{ distanceM: 420, durationS: 300 }, null], [{ distanceM: 10, durationS: 8 }, { distanceM: 20, durationS: 15 }]]);
    expect(parseOsrmTable({ code: "Ok", distances: [[1]], durations: [[1]] }, 1, 2)).toBeNull();
    expect(parseOsrmTable({ code: "InvalidQuery" }, 1, 1)).toBeNull();
    expect(parseOsrmTable(null, 1, 1)).toBeNull();
  });
});

describe("batched requests", () => {
  const home = (origin: string, ...missing: string[]) => ({ origin, missing });
  it("shares places among neighbours and never passes the limit", () => {
    const plans = planTables([home("a", "1", "2"), home("b", "2", "3"), home("b", "3"), home("c", "8", "9")], 6);
    expect(plans.map((p) => [p.origins, p.targets])).toEqual([[["a", "b"], ["1", "2", "3"]], [["c"], ["8", "9"]]]);
    expect(plans.flatMap((p) => p.homes)).toHaveLength(4);
    expect(planTables([])).toEqual([]);
  });
  it("orders homes by neighbourhood", () => {
    const list = [{ lat: -19.94, lng: -43.94 }, { lat: -19.98, lng: -43.97 }, { lat: -19.9401, lng: -43.9401 }];
    expect([...list].sort(byNeighbourhood).map((p) => p.lat)).toEqual([-19.98, -19.94, -19.9401]);
  });
});
