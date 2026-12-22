import { describe, expect, it } from "vitest";
import { comparableReliability, drivers, evaluate, gradeOf, placeScore, type EvalInput, type Evaluation } from "./evaluation";
import type { LocationFacts } from "./risk";

const facts: LocationFacts = {
  precision: "exata",
  coverage: { sgb: true, osm: true, terrain: true, imported: false },
  flood: { insideClass: null, insideLevel: 0, nearHighM: null },
  landslide: { insideClass: null, insideLevel: 0, nearHighM: null },
  flashFlood: { inside: false },
  mapped: [],
  slopePct: 4,
  nearest: { metro: { distanceM: 400, name: "Central" }, supermercado: { distanceM: 200, name: null }, farmacia: { distanceM: 150, name: null }, parque: { distanceM: 300, name: null }, hospital: { distanceM: 900, name: null } },
  analyzedAt: "2026-11-13T00:00:00Z",
};

const good: EvalInput = {
  priceVsMedianPct: 20, comparables: 12, comparableScope: "bairro", recentDropBp: 500, costComplete: true, facts,
  risk: { score: 0, level: "baixo", confidence: "normal", reasons: [] }, parking: 2, bedrooms: 3, featureCount: 6, areaM2: 130, exactLocation: true, sources: 2,
};

const pricePoints = (e: Evaluation) => e.parts.find((p) => p.key === "preco")!.points;

describe("offer evaluation", () => {
  it("cheap, large, with the walking analysis unknown → B with reasons", () => {
    const e = evaluate(good);
    expect(e.grade).toBe("B");
    expect(e.confidence).toBe("baixa");
    expect(e.pros.join(" ")).toMatch(/20% abaixo da mediana de 12 imóveis parecidos no mesmo bairro/);
    expect(e.pros.join(" ")).toMatch(/Preço reduzido em 5%/);
  });
  it("geographic risk is a separate note and never changes the grade", () => {
    const risky = evaluate({ ...good, risk: { score: 90, level: "alto", confidence: "normal", reasons: ["inundação: suscetibilidade alta"] } });
    expect(risky.score).toBe(evaluate(good).score);
    expect(risky.parts.map((p) => p.key)).not.toContain("risco");
    expect(risky.riskNote).toMatch(/Risco geográfico alto: inundação/);
    expect(risky.parts.reduce((s, p) => s + p.max, 0)).toBe(100);
  });
  it("expensive → low grade with points of attention", () => {
    const e = evaluate({ ...good, priceVsMedianPct: -25, recentDropBp: null, costComplete: false, risk: { score: 70, level: "alto", confidence: "normal", reasons: ["inundação: suscetibilidade alta"] }, parking: 0 });
    expect(e.score).toBeLessThan(evaluate(good).score);
    expect(["C", "D", "E"]).toContain(e.grade);
    expect(e.cons.join(" ")).toMatch(/25% acima/);
    expect(e.cons.join(" ")).not.toMatch(/inundação/);
    expect(e.cons.join(" ")).toMatch(/Sem vaga de garagem/);
  });
  it("unknowns are neutral and lower the confidence, never good news", () => {
    const e = evaluate({ ...good, priceVsMedianPct: null, comparables: 0, comparableScope: null, recentDropBp: null, facts: null, risk: null, exactLocation: false, sources: 1 });
    expect(e.confidence).toBe("baixa");
    const price = e.parts.find((p) => p.key === "preco")!;
    expect(price.points).toBe(Math.round(price.max / 2));
    expect(e.riskNote).toBeNull();
    expect(e.pros.some((p) => /risco/i.test(p))).toBe(false);
  });
  it("grades by thresholds", () => {
    expect([80, 79, 65, 50, 35, 34].map(gradeOf)).toEqual(["A", "B", "B", "C", "D", "E"]);
  });
});

describe("place score", () => {
  it("no data at all → no grade", () => {
    expect(placeScore({ avgRisk: null, floodPct: null, nearestTransitM: null, transitStations: 0, supermarkets: 0, pharmacies: 0, hospitals: 0, parks: 0 }).grade).toBeNull();
  });
  it("well served beats far, regardless of geographic risk", () => {
    const a = placeScore({ avgRisk: 5, floodPct: 0, nearestTransitM: 300, transitStations: 3, supermarkets: 5, pharmacies: 6, hospitals: 2, parks: 3 });
    const b = placeScore({ avgRisk: 50, floodPct: 60, nearestTransitM: 4000, transitStations: 0, supermarkets: 0, pharmacies: 1, hospitals: 0, parks: 0 });
    expect(a.score!).toBeGreaterThan(b.score!);
    expect(a.grade).toBe("A");
    expect(b.cons.join(" ")).not.toMatch(/inundação/);
    const sameServicesRisky = placeScore({ avgRisk: 90, floodPct: 90, nearestTransitM: 300, transitStations: 3, supermarkets: 5, pharmacies: 6, hospitals: 2, parks: 3 });
    expect(sameServicesRisky.score).toBe(a.score);
  });
});

describe("evaluation with the owner's profile", () => {
  const commute = (m: number) => ({ avgOneWayMin: m, worstOneWayMin: m, worstName: "Trabalho", monthlyHours: (m * 2 * 22) / 60, monthlyCostCents: 0, monthlyTimeCostCents: 0, method: "modelo" as const, workplaces: [], computedAt: "" });
  it("adds a commute part, keeps 100 points and prefers the closer home", () => {
    const near = evaluate({ ...good, commute: commute(12), maxCommuteMin: 45 });
    const far = evaluate({ ...good, commute: commute(80), maxCommuteMin: 45 });
    expect(near.parts.map((p) => p.key)).toContain("deslocamento");
    expect(near.parts.reduce((s, p) => s + p.max, 0)).toBe(100);
    expect(near.score).toBeGreaterThan(far.score);
    expect(near.commute?.avgOneWayMin).toBe(12);
  });
});

describe("score robustness (audit 2026-11)", () => {
  it("few comparables shrink the price effect and say so", () => {
    expect(comparableReliability(5, "bairro")).toBe(0.75);
    expect(comparableReliability(12, "bairro")).toBe(1);
    expect(comparableReliability(12, "regional")).toBe(0.85);
    const few = evaluate({ ...good, comparables: 5, recentDropBp: null });
    const many = evaluate({ ...good, comparables: 12, recentDropBp: null });
    expect(pricePoints(few)).toBeLessThan(pricePoints(many));
    expect(few.cons.join(" ")).toMatch(/poucos imóveis \(5\)/);
  });
  it("a price far below the comparables is flagged, capped and lowers confidence", () => {
    const e = evaluate({ ...good, priceVsMedianPct: 45, recentDropBp: null });
    expect(pricePoints(e)).toBeLessThan(e.parts.find((p) => p.key === "preco")!.max);
    expect(e.cons.join(" ")).toMatch(/golpe/);
    expect(e.confidence).not.toBe("alta");
  });
  it("workplaces but no commute for this home: neutral part, lower confidence", () => {
    const e = evaluate({ ...good, expectCommute: true, commute: null });
    const part = e.parts.find((p) => p.key === "deslocamento")!;
    expect(part.points).toBe(Math.round(part.max / 2));
    expect(e.confidence).not.toBe("alta");
  });
  it("drivers name the parts that pulled the grade up and down", () => {
    const e = evaluate({ ...good, priceVsMedianPct: -25, recentDropBp: null });
    expect(drivers(e).down.map((p) => p.key)).toContain("preco");
    expect(drivers(evaluate(good)).up.map((p) => p.key)).toContain("preco");
  });
});
