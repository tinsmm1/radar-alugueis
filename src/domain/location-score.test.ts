import { describe, expect, it } from "vitest";
import { gymBrand, gymTier } from "./gyms";
import { decisiveArea, NO_AROUND, POINTS, servicesPoints, sizeOfArea, summarisePlaces, surroundingsScore, surroundingsText } from "./location-score";
import { noiseReading } from "./noise";
import type { NearbyPlace, PlaceKind, PlacesSummary } from "./places";

let id = 0;
const at = (walkM: number, name = "Smart Fit", brand: string | null = null): NearbyPlace => ({ id: ++id, name, brand, address: null, lat: -19.94, lng: -43.94, walkM, walkMin: Math.round(walkM / 80), method: "rota" });
const near = (m: Partial<Record<PlaceKind, number[]>>): PlacesSummary["nearby"] => ({ academia: (m.academia ?? []).map((d) => at(d)), supermercado: (m.supermercado ?? []).map((d) => at(d)), drogaria: (m.drogaria ?? []).map((d) => at(d)), shopping: (m.shopping ?? []).map((d) => at(d)) });
const surroundingsOf = (distanceM: number, name: string) => decisiveArea([{ distanceM, name, size: "grande" }]);
const far = surroundingsOf(900, "Vila A");
const busy = (floor: number | null) => noiseReading({ road: "Av. A", roadClass: "primary", distanceM: 10, onIt: true, floor });

describe("services on foot", () => {
  it("the agreed points add up to 100", () => {
    expect(Object.values(POINTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it("the gym dominates and decays from 600 m to 1.500 m", () => {
    expect(servicesPoints(near({ academia: [600] }))).toBe(35);
    expect(servicesPoints(near({ academia: [1050] }))).toBe(17.5);
    expect(servicesPoints(near({ academia: [1500] }))).toBe(0);
    expect(servicesPoints(near({ academia: [500] }))).toBeGreaterThan(servicesPoints(near({ supermercado: [100], drogaria: [100], shopping: [100] })));
  });
  it("mall or second gym give the extra once", () => {
    expect(servicesPoints(near({ academia: [300, 500], shopping: [500] }))).toBe(41);
    expect(servicesPoints(near({ academia: [300] }))).toBe(35);
  });
  it("chains count above independents, and the best tier × distance decides", () => {
    const pts = (...gyms: NearbyPlace[]) => servicesPoints({ ...near({}), academia: gyms });
    expect([pts(at(300, "Bluefit Prado")), pts(at(300, "Fox Fit")), pts(at(300, "Studio X"))]).toEqual([35, 26.25, 21]);
    expect(pts(at(300, "Studio X"), at(700, "Contorno do Corpo Sion"))).toBeGreaterThan(pts(at(300, "Studio X")));
    expect(pts({ ...at(300, "Studio X"), tier: "rede" })).toBe(35);
    expect(gymTier({ name: "Unidade Savassi", brand: "Smart Fit" })).toBe("rede");
    expect(gymTier({ name: "Harmonia do Corpo", brand: null })).toBe("independente");
    expect(gymBrand({ name: "Academia Body Energy Sion", brand: null })).toBe("Body Energy");
  });
});

describe("entorno", () => {
  it("only large areas weigh in full, medium ones lightly, small ones never", () => {
    expect([0, 100, 300, 500, 2000].map((d) => surroundingsScore(d, "grande"))).toEqual([0, 0, 50, 100, 100]);
    expect([0, 100, 200, 300].map((d) => surroundingsScore(d, "média"))).toEqual([75, 75, 88, 100]);
    expect([0, 50, 250].map((d) => surroundingsScore(d, "pequena"))).toEqual([100, 100, 100]);
  });
  it("classes by area, and an aglomerado is always large", () => {
    expect([sizeOfArea(8_500, false), sizeOfArea(34_000, false), sizeOfArea(213_000, false), sizeOfArea(2_400, true)]).toEqual(["pequena", "média", "grande", "grande"]);
  });
  it("the area that weighs most decides, and a small enclave is not mentioned beside another", () => {
    const small = { distanceM: 40, name: "Enclave", size: "pequena" as const };
    const large = { distanceM: 300, name: "Aglomerado", size: "grande" as const };
    expect(decisiveArea([small, large])).toMatchObject({ name: "Aglomerado", score: 50 });
    expect(decisiveArea([{ ...large, distanceM: 1500 }, small])).toMatchObject({ name: "Aglomerado", score: 100 });
    expect(decisiveArea([small])).toMatchObject({ name: "Enclave", score: 100 });
    expect(decisiveArea([])).toBeNull();
  });
  it("states a distance and a size, in neutral words", () => {
    expect(surroundingsText({ distanceM: 320, name: "Barragem Santa Lúcia", size: "grande" })).toBe("320 m de Barragem Santa Lúcia (área grande)");
    expect(surroundingsText({ distanceM: 1240, name: "Vila A", size: "média" })).toMatch(/^1,2 km de/);
    expect(surroundingsText({ distanceM: 0, name: "Vila A", size: "pequena" })).toBe("Dentro do contorno de Vila A (área pequena)");
  });
});

describe("location summary", () => {
  const essentials = near({ academia: [350], supermercado: [500], drogaria: [200] });
  const label = (n: PlacesSummary["nearby"], s = far) => summarisePlaces(n, { ...NO_AROUND, surroundings: s }, false).label;
  it("excelente needs gym, supermarket and drugstore on foot and a good entorno", () => {
    expect(label(essentials)).toBe("excelente");
    expect(label(near({ academia: [350], supermercado: [500] }))).toBe("boa");
    expect(label(near({ academia: [601], supermercado: [500], drogaria: [200] }))).toBe("boa");
    expect(label(essentials, surroundingsOf(300, "Vila A"))).toBe("boa");
    expect(label(essentials, surroundingsOf(120, "Vila A"))).toBe("regular");
  });
  it("excelente needs a large chain on foot", () => {
    expect(label({ ...essentials, academia: [at(200, "Fox Fit")] })).toBe("boa");
    expect(label({ ...essentials, academia: [at(200, "Fox Fit"), at(590, "Bodytech")] })).toBe("excelente");
  });
  it("same services, farther entorno scores higher", () => {
    const s = (d: number) => summarisePlaces(essentials, { ...NO_AROUND, surroundings: surroundingsOf(d, "Vila A") }, false).score!;
    expect(s(600)).toBeGreaterThan(s(350));
    expect(s(350)).toBeGreaterThan(s(120));
  });
  it("noise moves the score by at most 3 points, unknown in the middle", () => {
    const s = (n: ReturnType<typeof busy> | null) => summarisePlaces(essentials, { surroundings: far, noise: n, bus: null }, false).score!;
    expect(s(busy(10))).toBeGreaterThan(s(busy(2)));
    expect(s({ ...busy(10), score: 100 }) - s(busy(2))).toBeLessThanOrEqual(3);
    expect(s(null)).toBeGreaterThanOrEqual(s(busy(2)));
  });
  it("a bus stop within 600 m is a small plus", () => {
    const s = (distanceM: number) => summarisePlaces(essentials, { ...NO_AROUND, bus: { distanceM, name: null, count600: 1 } }, false).score!;
    expect(s(600)).toBe(s(100));
    expect(s(100) - s(1500)).toBe(3);
  });
  it("owner's reference streets, same services: Alfredo de Albuquerque > Carlos Gomes > Zoroastro Torres > Copérnico", () => {
    // Metres measured against the PBH outlines; the last two both sit under the zero threshold.
    const s = [731, 420, 84, 6].map((d) => summarisePlaces(essentials, { ...NO_AROUND, surroundings: surroundingsOf(d, "Vila A") }, false).score!);
    expect(s[0]).toBeGreaterThan(s[1]);
    expect(s[1]).toBeGreaterThan(s[2]);
    expect(s[2]).toBeGreaterThanOrEqual(s[3]);
  });
  it("missing layer is neutral, never excelente", () => {
    const e = summarisePlaces(essentials, NO_AROUND, false);
    expect(e).toMatchObject({ label: "boa", surroundings: null, noise: null });
    expect(e.score!).toBeLessThan(summarisePlaces(essentials, { ...NO_AROUND, surroundings: far }, false).score!);
  });
  it("approximate position: no score, label, entorno or noise", () => {
    expect(summarisePlaces(essentials, { surroundings: far, noise: busy(2), bus: { distanceM: 90, name: null, count600: 4 } }, true)).toMatchObject({ score: null, label: null, approximate: true, surroundings: null, noise: null, bus: null });
  });
  it("no place of any kind nearby is a gap in the base, not a bad location", () => {
    expect(summarisePlaces(near({}), { ...NO_AROUND, surroundings: far }, false)).toMatchObject({ score: null, label: null, approximate: false });
  });
});
