import { describe, expect, it } from "vitest";
import { bestValue, compareSummary, fixedMonthly, type CompareItem } from "./compare";

const home = (id: number, over: Partial<CompareItem> = {}): CompareItem => ({
  id, title: `Apto ${id}`, photo: null, url: null, isDemo: false, status: "ativo", neighborhood: null, regional: null, salePriceCents: 60_000_000, salePriceM2Cents: 600_000, condoCents: null, iptuMonthlyCents: null,
  areaM2: 100, bedrooms: 3, suites: 1, bathrooms: 2, parking: 1, placesKnown: false, approximate: false, gym: null, market: null, drugstore: null, mall: null, locationScore: null, surroundings: null, noise: null,
  commuteMinutes: null, ev: null, grade: null, stage: null, condition: null, floor: null, rating: null, note: null, lastVisit: null, ...over,
});

describe("comparison", () => {
  it("highlights only when known values differ", () => {
    expect(bestValue([1, null, 3], "min")).toBe(1);
    expect(bestValue([1, null], "min")).toBeNull();
    expect(bestValue([2, 2], "max")).toBeNull();
  });
  it("a partial fixed cost says so and an unknown one is not zero", () => {
    expect(fixedMonthly({ condoCents: 50_000, iptuMonthlyCents: null })).toEqual({ cents: 50_000, partial: true });
    expect(fixedMonthly({ condoCents: null, iptuMonthlyCents: null }).cents).toBeNull();
  });
  it("location and size outweigh price and commute", () => {
    const [a, b] = compareSummary([
      home(1, { locationScore: 85, salePriceCents: 66_000_000, commuteMinutes: 40 }),
      home(2, { locationScore: 55, commuteMinutes: 10 }),
    ]);
    expect(a.strength).toBe("Localização melhor que o outro (nota 85)");
    expect(a.weakness).toBe("Preço 10% maior que o outro (R$ 660.000)");
    expect(b.weakness).toContain("Localização mais fraca");
    expect(compareSummary([home(1, { areaM2: 130 }), home(2), home(3)])[0].strength).toBe("30 m² maior que a média dos outros (130 m²)");
  });
  it("does not turn missing data or tiny differences into an argument", () => {
    expect(compareSummary([home(1, { ev: "carregador" }), home(2)])).toEqual([{ id: 1, strength: null, weakness: null }, { id: 2, strength: null, weakness: null }]);
    expect(compareSummary([home(1, { areaM2: 101 }), home(2)])[0].strength).toBeNull();
    expect(compareSummary([home(1)])[0]).toEqual({ id: 1, strength: null, weakness: null });
  });
});
